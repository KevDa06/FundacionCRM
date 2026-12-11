// Supabase Edge Function: gestion-usuarios
// Permite al Administrador gestionar cuentas de usuario de forma segura con la service_role key en el servidor.
// El navegador NUNCA recibe credenciales administrativas.

// Preserve the pinned URL imports used by the Supabase Edge Function.
// deno-lint-ignore no-import-prefix
import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
// deno-lint-ignore no-import-prefix
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

// Lista blanca explícita de orígenes permitidos (producción en Vercel + desarrollo local + variable ALLOWED_ORIGINS)
const DEFAULT_ALLOWED_ORIGINS = [
  "https://fundacion-crm.vercel.app",
  "http://localhost:5173",
  "http://localhost:3000"
];

function getAllowedOrigins(): Set<string> {
  const extra = (Deno.env.get("ALLOWED_ORIGINS") || "")
    .split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter(Boolean);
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

serve(async (req) => {
  const { corsHeaders, originAllowed } = getCorsHeaders(req);

  if (!originAllowed) {
    return new Response(
      JSON.stringify({ error: "Origen no permitido por la política CORS." }),
      { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }

  if (req.method === "OPTIONS") {
    return new Response("ok", { status: 200, headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    // Soporta tanto SERVICE_ROLE_KEY como SUPABASE_SERVICE_ROLE_KEY
    const serviceRoleKey = Deno.env.get("SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");

    if (!supabaseUrl || !serviceRoleKey) {
      return new Response(
        JSON.stringify({ error: "Faltan variables de entorno SUPABASE_URL o SERVICE_ROLE_KEY en el servidor." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 1. Verificar el token JWT del usuario que invoca la función
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "No autorizado. Se requiere token de sesión." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const clientCaller = createClient(supabaseUrl, anonKey || serviceRoleKey, {
      global: { headers: { Authorization: authHeader } }
    });

    const { data: { user }, error: userError } = await clientCaller.auth.getUser();
    if (userError || !user) {
      return new Response(
        JSON.stringify({ error: "Sesión inválida o expirada." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Cliente administrativo con privilegios elevados (service_role)
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    });

    // 3. Comprobar que el usuario solicitante sea un Administrador o Desarrollador ACTIVO
    const { data: callerProfile, error: profileError } = await adminClient
      .from("profiles")
      .select("id, rol, activo, created_at")
      .eq("id", user.id)
      .single();

    if (profileError || !callerProfile || !["admin", "desarrollador"].includes(callerProfile.rol) || callerProfile.activo !== true) {
      return new Response(
        JSON.stringify({ error: "Acceso denegado: Solo un administrador activo puede gestionar usuarios." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Validación de Jerarquía Estricta:
    // - La cuenta oculta con rol 'desarrollador' no puede ser modificada desde el CRM.
    // - Un Administrador NO puede quitarle el rol de admin, modificar la cuenta, ni desactivar a ningún otro Administrador
    //   que haya sido creado antes que él o que esté por encima/al mismo nivel jerárquico inicial.
    const validarJerarquia = async (solicitanteId: string, targetId: string) => {
      const { data: targetProfile } = await adminClient
        .from("profiles")
        .select("id, rol, documento, created_at")
        .eq("id", targetId)
        .maybeSingle();

      if (targetProfile && String(targetProfile.rol || "").toLowerCase() === "desarrollador") {
        return {
          permitido: false,
          error: "Acceso Denegado: No tienes permisos para modificar esta cuenta."
        };
      }

      if (callerProfile.rol === "desarrollador") {
        if (solicitanteId === targetId) {
          return {
            permitido: false,
            error: "Acceso Denegado: No puedes modificar los privilegios ni el estado de tu propia cuenta."
          };
        }
        return { permitido: true };
      }

      if (!targetProfile || targetProfile.rol !== "admin") {
        return { permitido: true };
      }

      if (solicitanteId === targetId) {
        return {
          permitido: false,
          error: "Acceso Denegado: No puedes modificar los privilegios ni el estado de tu propia cuenta de administrador."
        };
      }

      const tSolicitante = callerProfile.created_at ? new Date(callerProfile.created_at).getTime() : 0;
      const tTarget = targetProfile.created_at ? new Date(targetProfile.created_at).getTime() : 0;

      if (!tSolicitante || !tTarget || tTarget <= tSolicitante) {
        return {
          permitido: false,
          error: "Acceso Denegado: No tienes permisos para modificar el rol de un administrador de mayor o igual jerarquía."
        };
      }

      return { permitido: true };
    };

    // 4. Procesar la solicitud según la acción
    const body = await req.json();
    const { accion } = body;

    if (accion === "crear") {
      const { nombre, documento, password, rol, email } = body;

      const docNormalizado = (documento || "").toString().trim().replace(/[^a-zA-Z0-9]/g, "").toLowerCase();
      const nomNormalizado = (nombre || "").toString().trim();
      const rolNormalizado = (rol || "operador").toString().trim().toLowerCase();
      const emailOpcional = email ? String(email).trim().toLowerCase() : "";

      // Contraseña en texto plano exacta sin trim().
      const passwordExacta = String(password ?? "");

      if (!docNormalizado || docNormalizado.length < 3) {
        return new Response(
          JSON.stringify({ error: "El documento es obligatorio y debe tener al menos 3 caracteres alfanuméricos." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (!nomNormalizado) {
        return new Response(
          JSON.stringify({ error: "El nombre es obligatorio." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (emailOpcional && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailOpcional)) {
        return new Response(
          JSON.stringify({ error: "El correo electrónico proporcionado no tiene un formato válido." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (!passwordExacta || passwordExacta.length < 6) {
        return new Response(
          JSON.stringify({ error: "La contraseña inicial debe tener al menos 6 caracteres." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
      if (!["admin", "operador", "lector"].includes(rolNormalizado)) {
        return new Response(
          JSON.stringify({ error: "Rol no válido. Debe ser admin, operador o lector." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Comprobar que el documento no esté registrado en profiles
      const { data: docExistente } = await adminClient
        .from("profiles")
        .select("id")
        .eq("documento", docNormalizado)
        .maybeSingle();

      if (docExistente) {
        return new Response(
          JSON.stringify({ error: `Ya existe un usuario con el documento ${docNormalizado}.` }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Email único por usuario (correo real validado o correo interno determinístico por documento)
      const internalEmail = emailOpcional || `${docNormalizado}@auth.fundacion.local`;

      const { data: emailExistente } = await adminClient
        .from("profiles")
        .select("id")
        .ilike("email", internalEmail)
        .maybeSingle();

      if (emailExistente) {
        return new Response(
          JSON.stringify({ error: `Ya existe un usuario registrado con el correo ${internalEmail}.` }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Crear cuenta individual en Supabase Auth (sin sobrescribir cuentas existentes)
      const { data: newUserData, error: createError } = await adminClient.auth.admin.createUser({
        email: internalEmail,
        password: passwordExacta,
        email_confirm: true,
        user_metadata: {
          nombre: nomNormalizado,
          documento: docNormalizado,
          rol: rolNormalizado
        },
        app_metadata: {
          provider: "email",
          providers: ["email"],
          rol: rolNormalizado
        }
      });

      if (createError) {
        const errMsg = (createError.message || "").toLowerCase();
        const esDuplicadoAuth = errMsg.includes("already") || errMsg.includes("exists") || createError.status === 422;
        return new Response(
          JSON.stringify({
            error: esDuplicadoAuth
              ? "Ya existe una cuenta de autenticación registrada con este documento o correo."
              : `Error en Supabase Auth: ${createError.message}`
          }),
          { status: esDuplicadoAuth ? 409 : 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const newUserId = newUserData.user.id;

      // Crear o actualizar en public.profiles
      const { error: upsertError } = await adminClient
        .from("profiles")
        .upsert({
          id: newUserId,
          email: internalEmail,
          documento: docNormalizado,
          nombre: nomNormalizado,
          rol: rolNormalizado,
          activo: true,
          updated_at: new Date().toISOString()
        }, { onConflict: "id" });

      if (upsertError) {
        // Rollback del usuario Auth si falla la inserción del perfil en public.profiles
        try {
          await adminClient.auth.admin.deleteUser(newUserId);
        } catch (_rollbackErr) {
          // noop
        }
        return new Response(
          JSON.stringify({ error: `No se pudo completar el registro del perfil: ${upsertError.message}` }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({
          success: true,
          id: newUserId,
          documento: docNormalizado,
          nombre: nomNormalizado,
          rol: rolNormalizado,
          activo: true
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (accion === "cambiar_rol") {
      const { userId, nuevoRol } = body;
      const rolNorm = (nuevoRol || "").trim().toLowerCase();

      if (!["admin", "operador", "lector"].includes(rolNorm)) {
        return new Response(
          JSON.stringify({ error: "Rol no válido." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Validar jerarquía estricta
      const checkJerarquia = await validarJerarquia(user.id, userId);
      if (!checkJerarquia.permitido) {
        return new Response(
          JSON.stringify({ error: checkJerarquia.error }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (user.id === userId && rolNorm !== "admin") {
        const { count } = await adminClient
          .from("profiles")
          .select("id", { count: "exact", head: true })
          .eq("rol", "admin")
          .eq("activo", true);

        if ((count || 0) <= 1) {
          return new Response(
            JSON.stringify({ error: "No puedes revocar tu propio rol de administrador porque eres el único administrador activo." }),
            { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      const { error: updateError } = await adminClient
        .from("profiles")
        .update({ rol: rolNorm, updated_at: new Date().toISOString() })
        .eq("id", userId);

      if (updateError) {
        return new Response(
          JSON.stringify({ error: updateError.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Sincronizar app_metadata.rol preservando metadatos existentes en Supabase Auth
      const { data: existingAuthRol } = await adminClient.auth.admin.getUserById(userId);
      const prevMetaRol = existingAuthRol?.user?.app_metadata || {};
      await adminClient.auth.admin.updateUserById(userId, {
        app_metadata: { ...prevMetaRol, provider: "email", providers: ["email"], rol: rolNorm }
      });

      return new Response(
        JSON.stringify({ success: true, userId, nuevoRol: rolNorm }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (accion === "cambiar_estado") {
      const { userId, activo } = body;

      if (user.id === userId && activo === false) {
        return new Response(
          JSON.stringify({ error: "No puedes desactivar tu propia cuenta de usuario." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Validar jerarquía estricta
      const checkJerarquia = await validarJerarquia(user.id, userId);
      if (!checkJerarquia.permitido) {
        return new Response(
          JSON.stringify({ error: checkJerarquia.error }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const estaActivo = Boolean(activo);
      const { error: updateError } = await adminClient
        .from("profiles")
        .update({ activo: estaActivo, updated_at: new Date().toISOString() })
        .eq("id", userId);

      if (updateError) {
        return new Response(
          JSON.stringify({ error: updateError.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Bloquear/desbloquear también en la capa de Supabase Auth (GoTrue) preservando app_metadata
      const { data: existingAuthEstado } = await adminClient.auth.admin.getUserById(userId);
      const prevMetaEstado = existingAuthEstado?.user?.app_metadata || {};
      await adminClient.auth.admin.updateUserById(userId, {
        ban_duration: estaActivo ? "none" : "876000h",
        app_metadata: { ...prevMetaEstado, banned: !estaActivo }
      });

      if (!estaActivo) {
        try {
          await adminClient.auth.admin.signOut(userId);
        } catch (_ignore) {
          // Preserve the best-effort session cleanup behavior.
        }
      }

      return new Response(
        JSON.stringify({ success: true, userId, activo: estaActivo }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (accion === "cambiar_password") {
      const { userId, nuevaPassword } = body;
      const pwdExacta = String(nuevaPassword ?? "");
      if (!pwdExacta || pwdExacta.length < 6) {
        return new Response(
          JSON.stringify({ error: "La contraseña debe tener al menos 6 caracteres." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Validar jerarquía estricta
      const checkJerarquia = await validarJerarquia(user.id, userId);
      if (!checkJerarquia.permitido) {
        return new Response(
          JSON.stringify({ error: checkJerarquia.error }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { error: pwdError } = await adminClient.auth.admin.updateUserById(userId, {
        password: pwdExacta
      });

      if (pwdError) {
        return new Response(
          JSON.stringify({ error: pwdError.message }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      return new Response(
        JSON.stringify({ success: true, userId }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ error: `Acción desconocida: ${accion}` }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );

  } catch (err) {
    return new Response(
      JSON.stringify({ error: (err as Error).message || "Error interno del servidor." }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});