// Supabase Edge Function: gestion-usuarios
// Permite al Administrador gestionar cuentas de usuario de forma segura con la service_role key en el servidor.
// El navegador NUNCA recibe credenciales administrativas.

// Preserve the pinned URL imports used by the Supabase Edge Function.
// deno-lint-ignore no-import-prefix
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
// deno-lint-ignore no-import-prefix
import { createClient, type SupabaseClient as Cliente } from "https://esm.sh/@supabase/supabase-js@2.39.8";

// Lista blanca explícita de orígenes permitidos (producción en Vercel + desarrollo local + variable ALLOWED_ORIGINS)
const DEFAULT_ALLOWED_ORIGINS = [
  "https://fundacioncrm.vercel.app",
  "http://localhost:5173",
  "http://localhost:3000"
];

// Contar puntos de código como PostgreSQL y evitar el truncamiento de bcrypt.
function passwordValida(valor: unknown): boolean {
  return typeof valor === "string" && valor.length <= 72 &&
    Array.from(valor).length >= 8 && new TextEncoder().encode(valor).length <= 72;
}

function getAllowedOrigins(): Set<string> {
  const extra = (Deno.env.get("ALLOWED_ORIGINS") || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => origin && origin !== "*");
  return new Set([...DEFAULT_ALLOWED_ORIGINS, ...extra]);
}

function getCorsHeaders(req: Request): { corsHeaders: Record<string, string>; originAllowed: boolean } {
  const baseHeaders: Record<string, string> = {
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  };

  const rawOrigin = req.headers.get("Origin");
  if (!rawOrigin) {
    return { corsHeaders: baseHeaders, originAllowed: true };
  }

  const normalizedOrigin = rawOrigin.trim().replace(/\/+$/, "");
  if (getAllowedOrigins().has(normalizedOrigin)) {
    return {
      corsHeaders: {
        ...baseHeaders,
        "Access-Control-Allow-Origin": normalizedOrigin
      },
      originAllowed: true
    };
  }

  return { corsHeaders: baseHeaders, originAllowed: false };
}

const errores = {
  INVALIDA: { status: 400, error: "Solicitud inválida. Revisa los campos enviados." },
  SESION: { status: 401, error: "Inicia sesión de nuevo." },
  DENEGADA: { status: 403, error: "No tienes permiso para modificar esta cuenta." },
  AUSENTE: { status: 404, error: "No se encontró la cuenta solicitada." },
  DUPLICADA: { status: 409, error: "Ya existe una cuenta de autenticación registrada con ese documento o correo." },
  CONFLICTO: { status: 409, error: "La cuenta cambió o está en uso. Actualiza la lista y revisa su estado." },
  TEMPORAL: { status: 503, error: "Servicio temporalmente no disponible. Verifica la cuenta antes de repetir." },
  PARCIAL: { status: 503, error: "Sincronización pendiente. Revisa la cuenta y completa la misma operación." },
  INTERNO: { status: 500, error: "Error interno. Contacta con soporte e indica la incidencia." }
};
type Codigo = keyof typeof errores;
class Fallo extends Error {
  constructor(readonly codigo: Codigo) { super(codigo); }
}

const roles = ["lector", "operador", "admin"];
const columnas = "id, rol, activo, created_at, updated_at";
type Perfil = { id: string; rol: string; activo: boolean; created_at: string; updated_at: string };
type Cuenta = { id: string; app_metadata: Record<string, unknown>; banned_until?: string | null };


async function perfil(db: Cliente, id: string): Promise<Perfil | null> {
  const { data, error } = await db.from("profiles").select(columnas).eq("id", id).maybeSingle<Perfil>();
  if (error) throw new Fallo("TEMPORAL");
  return data;
}

async function autorizar(db: Cliente, id: string, destino?: Perfil) {
  const actor = await perfil(db, id);
  if (!actor?.activo || !["admin", "desarrollador"].includes(actor.rol)) throw new Fallo("DENEGADA");
  if (!destino) return;
  if (id === destino.id || !roles.includes(destino.rol)) throw new Fallo("DENEGADA");
  if (actor.rol === "admin" && destino.rol === "admin" &&
      !(Date.parse(destino.created_at) > Date.parse(actor.created_at))) throw new Fallo("DENEGADA");
}

// La escritura usa el JWT del solicitante y vuelve a pasar por RLS. El trigger
// actualiza updated_at. Cero filas no constituye una confirmación de escritura.
async function cambiarPerfil(db: Cliente, previo: Perfil, rol: string, activo: boolean): Promise<Perfil> {
  const { data, error } = await db.from("profiles").update({ rol, activo })
    .eq("id", previo.id).eq("updated_at", previo.updated_at).eq("rol", previo.rol)
    .eq("activo", previo.activo).select(columnas).maybeSingle<Perfil>();
  if (error) throw new Fallo(error.code === "42501" ? "DENEGADA" : "TEMPORAL");
  if (!data || data.id !== previo.id || data.rol !== rol || data.activo !== activo) throw new Fallo("CONFLICTO");
  return data;
}

async function cuenta(db: Cliente, id: string): Promise<Cuenta> {
  const { data, error } = await db.auth.admin.getUserById(id);
  if (error || data.user?.id !== id) throw new Fallo(error?.status === 404 ? "AUSENTE" : "TEMPORAL");
  return data.user;
}

function coincide(usuario: Cuenta, rol: string, activo: boolean) {
  const hasta = usuario.banned_until ? Date.parse(usuario.banned_until) : 0;
  return Number.isFinite(hasta) && (hasta > Date.now()) === !activo &&
    usuario.app_metadata.rol === rol && (usuario.app_metadata.banned ?? false) === !activo;
}

serve(async (req) => {
  const { corsHeaders, originAllowed } = getCorsHeaders(req);
  const responder = (status: number, datos: object) => Response.json(datos, { status, headers: corsHeaders });
  let accion = "solicitud";
  let pendiente = false;
  let version: string | undefined;
  let liberar: (() => Promise<void>) | undefined;
  const incidencia = crypto.randomUUID();
  const exito = (datos: object) => {
    console.info({ incidencia, accion, resultado: "confirmado" });
    return responder(200, { success: true, ...datos });
  };

  try {
    if (!originAllowed) throw new Fallo("DENEGADA");
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    if (req.method !== "POST") throw new Fallo("INVALIDA");
    const url = Deno.env.get("SUPABASE_URL");
    const key = Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !key || !anon) throw new Fallo("INTERNO");
    const authorization = req.headers.get("Authorization");
    if (!authorization) throw new Fallo("SESION");
    // Acotar cada solicitud por debajo de la vigencia de la reserva compartida.
    const plazo = AbortSignal.timeout(45000);
    const fetchAcotado: typeof fetch = (input, init) => fetch(input, { ...init, signal: plazo });
    const auth = { autoRefreshToken: false, persistSession: false };
    const caller = createClient(url, anon, { auth, global: { fetch: fetchAcotado, headers: { Authorization: authorization } } });
    const { data: { user }, error } = await caller.auth.getUser();
    if (error || !user) throw new Fallo(error?.status && error.status >= 500 ? "TEMPORAL" : "SESION");
    const db = createClient(url, key, { auth, global: { fetch: fetchAcotado } });
    const verificarSesion = async () => {
      const permiso = await caller.rpc("is_admin");
      if (permiso.error) throw new Fallo("TEMPORAL");
      if (permiso.data !== true) throw new Fallo("DENEGADA");
    };
    await verificarSesion();
    await autorizar(db, user.id);
    const body = await req.json().catch(() => null);
    if (!["crear", "cambiar_rol", "cambiar_estado", "cambiar_password"].includes(body?.accion)) {
      throw new Fallo("INVALIDA");
    }
    accion = body.accion;
    let id: string = body.userId;
    const alta = accion === "crear";
    if (alta) {
      const documento = typeof body.documento === "string" ? body.documento.replace(/[^a-zA-Z0-9]/g, "").toLowerCase() : "";
      const nombre = typeof body.nombre === "string" ? body.nombre.trim() : "";
      if ((body.rol != null && typeof body.rol !== "string") ||
          (body.email != null && typeof body.email !== "string")) throw new Fallo("INVALIDA");
      const rol = (body.rol || "operador").trim().toLowerCase();
      const email = String(body.email || "").trim().toLowerCase() || documento + "@auth.fundacion.local";
      if (documento.length < 3 || !nombre || !roles.includes(rol) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
          !passwordValida(body.password)) throw new Fallo("INVALIDA");
      for (const [campo, valor] of [["documento", documento], ["email", email]]) {
        const consulta = db.from("profiles").select("id");
        const { data, error } = await (campo === "email"
          ? consulta.ilike(campo, valor.replace(/[%_]/g, "\\$&")) : consulta.eq(campo, valor)).limit(1);
        if (error) throw new Fallo("TEMPORAL");
        if (data.length) throw new Fallo("DUPLICADA");
      }
      // El trigger de alta crea inicialmente un operador. Impedir el login hasta
      // que se haya verificado el perfil con el rol solicitado.
      const { data, error } = await db.auth.admin.createUser({
        email, password: body.password, email_confirm: true, ban_duration: "876000h",
        user_metadata: { nombre, documento, rol }, app_metadata: { rol, banned: true }
      });
      if (error || !data.user) {
        if (error?.status === 409 || /already|exists/i.test(error?.message ?? "")) throw new Fallo("DUPLICADA");
        throw new Fallo(error?.status === 422 ? "INVALIDA" : "TEMPORAL");
      }
      pendiente = true;
      id = data.user.id;
      const inicial = await perfil(db, id);
      if (!inicial || !coincide(data.user, rol, false)) throw new Fallo("PARCIAL");
      try {
        await cambiarPerfil(caller, inicial, rol, false);
      } catch (fallo) {
        // Solo se compensa el alta nueva, aún bloqueada, sin cambios concurrentes.
        const actual = await perfil(db, id);
        if (actual?.updated_at === inicial.updated_at) {
          const borrado = await db.auth.admin.deleteUser(id);
          if (!borrado.error && !(await perfil(db, id))) pendiente = false;
        }
        throw fallo;
      }
      body.activo = true;
      body.rol = rol;
      body.documento = documento;
      body.nombre = nombre;
    }

    if (typeof id !== "string" || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) {
      throw new Fallo("INVALIDA");
    }
    id = id.toLowerCase();
    const reserva = { objetivo: id, solicitud: incidencia };
    const lock = await db.rpc("reserva_gestion_crm", { ...reserva, liberar: false });
    if (lock.error) throw new Fallo("TEMPORAL");
    if (lock.data !== true) throw new Fallo("CONFLICTO");
    liberar = async () => {
      const resultado = await db.rpc("reserva_gestion_crm", { ...reserva, liberar: true });
      if (resultado.error || !resultado.data) console.warn({ incidencia, accion, causa: "reserva" });
    };
    await verificarSesion();
    let actual = await perfil(db, id);
    if (!actual) throw new Fallo("AUSENTE");
    await autorizar(db, user.id, actual);
    if (!alta && body.version !== undefined && actual.updated_at !== body.version) throw new Fallo("CONFLICTO");
    if (accion === "cambiar_password") {
      if (!passwordValida(body.nuevaPassword)) throw new Fallo("INVALIDA");
      const { data, error } = await db.auth.admin.updateUserById(id, { password: body.nuevaPassword });
      if (error || data.user?.id !== id) throw new Fallo(error?.status === 422 ? "INVALIDA" : "TEMPORAL");
      return exito({ userId: id });
    }

    const cambioRol = accion === "cambiar_rol";
    const rol = cambioRol && typeof body.nuevoRol === "string" ? body.nuevoRol.trim().toLowerCase() : actual.rol;
    const activo = cambioRol ? actual.activo : body.activo;
    if ((cambioRol && typeof body.nuevoRol !== "string") || !roles.includes(rol) || typeof activo !== "boolean") {
      throw new Fallo("INVALIDA");
    }
    if (alta && (rol !== body.rol || actual.activo)) throw new Fallo("CONFLICTO");
    version = actual.updated_at;
    const aumenta = roles.indexOf(rol) > roles.indexOf(actual.rol) || (activo && !actual.activo);
    const reduce = roles.indexOf(rol) < roles.indexOf(actual.rol) || (!activo && actual.activo);
    // Nunca deshacer una reducción. En caso de fallo, repetir el objetivo
    // absoluto con la versión devuelta y un solicitante nuevamente autorizado.
    if (reduce) {
      try {
        actual = await cambiarPerfil(caller, actual, rol, activo);
      } catch (fallo) {
        if (!(fallo instanceof Fallo) || fallo.codigo === "TEMPORAL") {
          // Un error de transporte puede llegar después del COMMIT.
          pendiente = true;
          const observado = await perfil(db, id);
          if (observado?.updated_at === version) pendiente = false;
          else if (observado && observado.rol === rol && observado.activo === activo) version = observado.updated_at;
          else version = undefined;
        }
        throw fallo;
      }
      pendiente = true;
      version = actual.updated_at;
    }
    const anterior = await cuenta(db, id);
    if (!coincide(anterior, rol, activo)) {
      // Cambiar el rol no habilita una cuenta bloqueada por otro motivo.
      if (cambioRol && activo && (Date.parse(anterior.banned_until ?? "") > Date.now() ||
          anterior.app_metadata.banned === true)) throw new Fallo("CONFLICTO");
      const vigente = await perfil(db, id);
      if (!vigente || vigente.updated_at !== version) throw new Fallo("CONFLICTO");
      await verificarSesion();
      await autorizar(db, user.id, vigente);
      pendiente = true;
      const { data, error } = await db.auth.admin.updateUserById(id, {
        app_metadata: { rol, banned: !activo },
        ...(!cambioRol || !activo ? { ban_duration: activo ? "none" : "876000h" } : {})
      });
      if (error) {
        // Una respuesta perdida no garantiza que el proveedor no escribió.
        const observado = await cuenta(db, id);
        pendiente = reduce || alta || !coincide(observado, actual.rol, actual.activo);
        throw new Fallo("TEMPORAL");
      }
      if (data.user?.id !== id || !coincide(data.user, rol, activo)) throw new Fallo("PARCIAL");
    }

    // Confirmar Auth antes de publicar permisos. La última escritura devuelve
    // la fila efectiva. Si ya coincide, evitar escrituras y eventos duplicados.
    if (!coincide(await cuenta(db, id), rol, activo)) throw new Fallo("PARCIAL");
    const verificarPerfil = async () => {
      const final = await perfil(db, id);
      if (!final || final.updated_at !== version || final.rol !== rol || final.activo !== activo) {
        throw new Fallo("CONFLICTO");
      }
    };
    if (aumenta) {
      pendiente = true;
      await autorizar(db, user.id, actual);
      const previo = actual;
      actual = await cambiarPerfil(caller, previo, rol, activo);
      version = actual.updated_at;
      // Otra instancia podría haber escrito en Auth durante el PATCH.
      // Si no se puede confirmar, retirar solo el aumento de esta versión.
      try {
        if (!coincide(await cuenta(db, id), rol, activo)) throw new Fallo("PARCIAL");
        await verificarPerfil();
      } catch (fallo) {
        version = undefined;
        const compensado = await cambiarPerfil(caller, actual, previo.rol, previo.activo);
        version = compensado.updated_at;
        throw fallo;
      }
    } else {
      await verificarPerfil();
    }
    if (alta) return exito({ id, documento: body.documento, nombre: body.nombre, rol, activo });
    return exito({ userId: id, version: actual.updated_at, ...(cambioRol ? { nuevoRol: rol } : { activo }) });
  } catch (err) {
    const causa = err instanceof Fallo ? err.codigo : "INTERNO";
    const codigo = pendiente ? "PARCIAL" : causa;
    const { status, error } = errores[codigo];
    console.warn({ incidencia, accion, codigo, causa, status });
    return responder(status, { success: false, codigo, error, incidencia,
      ...(codigo === "PARCIAL" && accion !== "crear" && causa !== "CONFLICTO" && version ? { version } : {}) });
  } finally {
    await liberar?.().catch(() => console.warn({ incidencia, accion, causa: "reserva" }));
  }
});
