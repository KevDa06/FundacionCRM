/**
 * Servicio para gestión de usuarios, roles, contraseñas y auditoría en Supabase.
 * Control de jerarquía estricta, validaciones de seguridad y ejecución de Edge Functions.
 */
import { supabaseClient } from './supabase.js';
import { clasificarErrorSupabase } from '../utils/supabaseErrors.js';
import { normalizarDocumento, getUsuarioActual, esUsuarioOcultoCRM } from './auth.js';

function errorGestionUsuarios(error, data) {
    const mensaje = data?.error || data?.message || error?.message
        || 'La función segura de gestión de usuarios no está disponible. Contacta al administrador del sistema.';

    return {
        data: null,
        error: {
            titulo: 'Gestión de Usuarios No Disponible',
            mensaje
        }
    };
}

async function ejecutarGestionUsuarios(body) {
    try {
        const { data, error } = await supabaseClient.functions.invoke('gestion-usuarios', { body });

        if (!error && data?.success) {
            return { data, error: null };
        }

        return errorGestionUsuarios(error, data);
    } catch (error) {
        return errorGestionUsuarios(error);
    }
}

/**
 * Consulta la lista completa de perfiles de usuario.
 * Solo disponible para administradores activos protegidos por RLS.
 * Retorna siempre { data, error } de manera estándar.
 */
const COLUMNAS_PERFILES = 'id, email, documento, nombre, rol, activo, created_at, updated_at';

export async function listarUsuarios({ desde, hasta } = {}) {
    try {
        let query = supabaseClient
            .from('profiles')
            .select(COLUMNAS_PERFILES)
            .order('created_at', { ascending: false })
            .order('id', { ascending: true });

        if (Number.isInteger(desde) && Number.isInteger(hasta) && desde >= 0 && hasta >= desde) {
            query = query.range(desde, hasta);
        }

        const { data, error } = await query;

        if (error) {
            console.error('Error al listar usuarios:', error);
            return { data: [], error: clasificarErrorSupabase(error) };
        }

        const visibles = (Array.isArray(data) ? data : []).filter(u => !esUsuarioOcultoCRM(u));
        return { data: visibles, error: null };
    } catch (err) {
        console.error('Error inesperado al listar usuarios:', err);
        return { data: [], error: clasificarErrorSupabase(err) };
    }
}

/**
 * Crea un nuevo usuario en el sistema.
 * Envía la contraseña en TEXTO PLANO directo a la API Admin de Supabase (auth.admin.createUser)
 * a través de la Edge Function 'gestion-usuarios'.
 * NUNCA se aplica md5, bcrypt, crypt, sha256 ni ninguna transformación previa a la contraseña
 * para evitar el doble hash, permitiendo que GoTrue realice su encriptación nativa.
 * Retorna siempre { data, error }.
 */
export async function crearUsuario({ nombre, documento, password, rol, email }) {
    const docNormalizado = normalizarDocumento(documento);
    const nomNormalizado = (nombre || '').trim();
    const rolNormalizado = (rol || 'operador').trim().toLowerCase();
    const passwordLimpia = String(password ?? '');
    const emailLimpio = email ? String(email).trim().toLowerCase() : '';

    if (!nomNormalizado) {
        return { data: null, error: { titulo: 'Campo Requerido', mensaje: 'El nombre del usuario es obligatorio.' } };
    }
    if (!docNormalizado || docNormalizado.includes('@') || docNormalizado.length < 3) {
        return { data: null, error: { titulo: 'Documento Inválido', mensaje: 'El documento debe tener al menos 3 caracteres alfanuméricos.' } };
    }
    if (emailLimpio && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailLimpio)) {
        return { data: null, error: { titulo: 'Correo Inválido', mensaje: 'El correo electrónico proporcionado no tiene un formato válido.' } };
    }
    if (!passwordLimpia || passwordLimpia.length < 6) {
        return { data: null, error: { titulo: 'Contraseña Inválida', mensaje: 'La contraseña inicial debe tener al menos 6 caracteres.' } };
    }
    if (!['admin', 'operador', 'lector'].includes(rolNormalizado)) {
        return { data: null, error: { titulo: 'Rol Inválido', mensaje: 'El rol seleccionado no es válido.' } };
    }

    try {
        const bodyPayload = {
            accion: 'crear',
            nombre: nomNormalizado,
            documento: docNormalizado,
            password: passwordLimpia,
            rol: rolNormalizado
        };
        if (emailLimpio) {
            bodyPayload.email = emailLimpio;
        }

        const { data, error } = await supabaseClient.functions.invoke('gestion-usuarios', {
            body: bodyPayload
        });

        if (!error && data && data.success) {
            return { data, error: null };
        }

        if (error) {
            const status = error.context?.status || error.status || error.statusCode;
            const msg = (error.message || '').toLowerCase();
            const name = error.name || '';

            const noDisponible = status === 404 ||
                                 name === 'FunctionsFetchError' ||
                                 name === 'FunctionsRelayError' ||
                                 msg.includes('not found') ||
                                 msg.includes('failed to send') ||
                                 msg.includes('fetch');

            if (noDisponible) {
                return {
                    data: null,
                    error: {
                        titulo: 'Edge Function No Desplegada',
                        mensaje: 'La función "gestion-usuarios" no está desplegada en tu proyecto de Supabase. Despliégala con: "supabase functions deploy gestion-usuarios" para que auth.admin.createUser gestione la contraseña en texto plano nativamente.'
                    }
                };
            }

            let detalle = error.message || 'No se pudo crear el usuario en Supabase Auth.';
            if (data && data.error) {
                detalle = data.error;
            }
            return { data: null, error: { titulo: 'Error al crear usuario', mensaje: detalle, status } };
        }

        return { data: data || { success: true }, error: null };
    } catch (edgeErr) {
        console.error('Error al invocar Edge Function gestion-usuarios:', edgeErr);
        return {
            data: null,
            error: {
                titulo: 'Error de Comunicación',
                mensaje: edgeErr?.message || 'No se pudo conectar con la Edge Function gestion-usuarios.'
            }
        };
    }
}

/**
 * Determina si el usuario autenticado tiene jerarquía suficiente para modificar
 * al usuario objetivo según la Regla de Jerarquía Estricta:
 * - Un Administrador NO puede quitarle el rol de admin, modificar la cuenta, ni desactivar
 *   a ningún otro Administrador que haya sido creado antes que él o que esté por encima/al mismo nivel jerárquico.
 * 
 * @param {object} usuarioActual - Perfil del usuario en sesión
 * @param {object} usuarioObjetivo - Perfil del usuario que se desea modificar
 * @returns {{ permitido: boolean, motivo?: string, esMismoUsuario?: boolean }}
 */
export function puedeModificarUsuario(usuarioActual, usuarioObjetivo) {
    if (!usuarioActual) {
        return { permitido: false, motivo: 'Usuario no autenticado.' };
    }

    if (!usuarioObjetivo) {
        return { permitido: false, motivo: 'Usuario objetivo no encontrado.' };
    }

    const rolActual = String(usuarioActual.rol || '').toLowerCase();
    const rolObjetivo = String(usuarioObjetivo.rol || '').toLowerCase();

    if (!['admin', 'desarrollador'].includes(rolActual)) {
        return {
            permitido: false,
            motivo: 'Acceso Denegado: Solo los administradores pueden modificar cuentas de usuario.'
        };
    }

    // Ningún usuario ajeno (incluyendo administradores) puede modificar al desarrollador ni a la cuenta oculta
    if (esUsuarioOcultoCRM(usuarioObjetivo) && rolActual !== 'desarrollador') {
        return {
            permitido: false,
            motivo: 'Acceso Denegado: No tienes permisos para modificar esta cuenta.'
        };
    }

    // El desarrollador tiene jerarquía superior sobre admin, operador y lector
    if (rolActual === 'desarrollador') {
        if (usuarioActual.id === usuarioObjetivo.id) {
            return {
                permitido: false,
                esMismoUsuario: true,
                motivo: 'Acceso Denegado: No puedes modificar los privilegios ni el estado de tu propia cuenta.'
            };
        }
        if (rolObjetivo === 'desarrollador') {
            return {
                permitido: false,
                motivo: 'Acceso Denegado: No tienes permisos para modificar otra cuenta de desarrollador.'
            };
        }
        return { permitido: true };
    }

    if (rolObjetivo !== 'admin') {
        if (usuarioActual.id === usuarioObjetivo.id) {
            return { permitido: true, esMismoUsuario: true };
        }
        return { permitido: true };
    }

    if (usuarioActual.id === usuarioObjetivo.id) {
        return {
            permitido: false,
            esMismoUsuario: true,
            motivo: 'Acceso Denegado: No puedes modificar los privilegios, rol ni estado de tu propia cuenta de administrador.'
        };
    }

    const fechaActual = usuarioActual.created_at ? new Date(usuarioActual.created_at).getTime() : 0;
    const fechaObjetivo = usuarioObjetivo.created_at ? new Date(usuarioObjetivo.created_at).getTime() : 0;

    if (!fechaActual || !fechaObjetivo || fechaObjetivo <= fechaActual) {
        return {
            permitido: false,
            motivo: 'Acceso Denegado: No tienes permisos para modificar el rol de un administrador de mayor o igual jerarquía.'
        };
    }

    return { permitido: true };
}

/**
 * Cambia el rol de un usuario.
 * Solo administradores pueden ejecutar esta acción, respetando la jerarquía estricta.
 * Retorna { data, error }.
 */
export async function cambiarRolUsuario(userId, nuevoRol) {
    const rolNorm = (nuevoRol || '').trim().toLowerCase();
    if (!['admin', 'operador', 'lector'].includes(rolNorm)) {
        return { data: null, error: { titulo: 'Rol Inválido', mensaje: 'El rol debe ser admin, operador o lector.' } };
    }

    const usuarioSesion = getUsuarioActual();

    try {
        const { data: targetUser } = await supabaseClient
            .from('profiles')
            .select('id, rol, created_at, nombre')
            .eq('id', userId)
            .maybeSingle();

        if (targetUser) {
            const check = puedeModificarUsuario(usuarioSesion, targetUser);
            if (!check.permitido) {
                return { data: null, error: { titulo: 'Acceso Denegado', mensaje: check.motivo || 'No tienes permisos para modificar este usuario.' } };
            }
        }
    } catch (_error) {
        return { data: null, error: { titulo: 'Validación No Disponible', mensaje: 'No fue posible validar la jerarquía de administradores. Inténtalo de nuevo.' } };
    }

    return ejecutarGestionUsuarios({ accion: 'cambiar_rol', userId, nuevoRol: rolNorm });
}

/**
 * Activa o desactiva a un usuario.
 * Solo administradores pueden ejecutar esta acción, respetando la jerarquía estricta.
 * Retorna { data, error }.
 */
export async function cambiarEstadoUsuario(userId, activo) {
    const currentUser = getUsuarioActual();
    if (currentUser && currentUser.id === userId && activo === false) {
        return { data: null, error: { titulo: 'Acción No Permitida', mensaje: 'No puedes desactivar tu propia cuenta de administrador.' } };
    }

    try {
        const { data: targetUser } = await supabaseClient
            .from('profiles')
            .select('id, rol, created_at, nombre')
            .eq('id', userId)
            .maybeSingle();

        if (targetUser) {
            const check = puedeModificarUsuario(currentUser, targetUser);
            if (!check.permitido) {
                return { data: null, error: { titulo: 'Acceso Denegado', mensaje: check.motivo || 'No tienes permisos para modificar este usuario.' } };
            }
        }
    } catch (_error) {
        return { data: null, error: { titulo: 'Validación No Disponible', mensaje: 'No fue posible validar la jerarquía de administradores. Inténtalo de nuevo.' } };
    }

    return ejecutarGestionUsuarios({ accion: 'cambiar_estado', userId, activo: Boolean(activo) });
}

/**
 * Restablece la contraseña de un usuario (solo administrador).
 * Envía la contraseña en TEXTO PLANO directo a la API Admin de Supabase (auth.admin.updateUserById)
 * sin transformaciones ni hashing previo, validando jerarquía estricta.
 * Retorna { data, error }.
 */
export async function cambiarPasswordUsuario(userId, nuevaPassword) {
    const passwordLimpia = String(nuevaPassword ?? '');
    if (!passwordLimpia || passwordLimpia.length < 6) {
        return { data: null, error: { titulo: 'Contraseña Inválida', mensaje: 'La contraseña debe tener al menos 6 caracteres.' } };
    }

    const currentUser = getUsuarioActual();

    try {
        const { data: targetUser } = await supabaseClient
            .from('profiles')
            .select('id, rol, created_at, nombre')
            .eq('id', userId)
            .maybeSingle();

        if (targetUser) {
            const check = puedeModificarUsuario(currentUser, targetUser);
            if (!check.permitido) {
                return { data: null, error: { titulo: 'Acceso Denegado', mensaje: check.motivo || 'No tienes permisos para modificar este usuario.' } };
            }
        }
    } catch (_error) {
        return { data: null, error: { titulo: 'Validación No Disponible', mensaje: 'No fue posible validar la jerarquía de administradores. Inténtalo de nuevo.' } };
    }

    return ejecutarGestionUsuarios({ accion: 'cambiar_password', userId, nuevaPassword: passwordLimpia });
}

/**
 * Consulta los registros de auditoría con filtros.
 * Solo disponible para administradores protegidos por RLS.
 * Retorna { data, error }.
 */
const COLUMNAS_AUDITORIA = 'id, tabla, operacion, registro_id, usuario_id, usuario_email, usuario_nombre, usuario_documento, datos_anteriores, datos_nuevos, fecha';
const COLUMNAS_AUDITORIA_FALLBACK = 'id, tabla, operacion, registro_id, usuario_id, usuario_email, usuario_nombre, usuario_documento, datos_anteriores, datos_nuevos, created_at';

export async function listarAuditoria({ tabla, operacion, limite = 100, desde, hasta, countExact = false } = {}) {
    try {
        const construirQuery = (columnas, campoOrden) => {
            let q = supabaseClient
                .from('auditoria_operaciones')
                .select(columnas, countExact ? { count: 'exact' } : undefined)
                .order(campoOrden, { ascending: false })
                .order('id', { ascending: true });

            if (tabla && tabla !== 'todas') {
                q = q.eq('tabla', tabla);
            }
            if (operacion && operacion !== 'todas') {
                q = q.eq('operacion', operacion);
            }
            if (Number.isInteger(desde) && Number.isInteger(hasta) && desde >= 0 && hasta >= desde) {
                q = q.range(desde, hasta);
            } else {
                q = q.limit(limite);
            }
            return q;
        };

        let { data, count, error } = await construirQuery(COLUMNAS_AUDITORIA, 'fecha');

        if (error && (error.code === '42703' || String(error.message || '').includes('fecha'))) {
            const retry = await construirQuery(COLUMNAS_AUDITORIA_FALLBACK, 'created_at');
            data = retry.data;
            count = retry.count;
            error = retry.error;
        }

        if (error) {
            console.error('Error al listar auditoría:', error);
            return { data: [], count: 0, error: clasificarErrorSupabase(error) };
        }

        const visibles = (Array.isArray(data) ? data : []).filter(a => !esUsuarioOcultoCRM(a));
        const total = Number.isFinite(Number(count)) ? Number(count) : visibles.length;
        return { data: visibles, count: total, error: null };
    } catch (err) {
        console.error('Error inesperado al listar auditoría:', err);
        return { data: [], count: 0, error: clasificarErrorSupabase(err) };
    }
}

export async function listarAuditoriaTodos({ tabla = 'todas', operacion = 'todas', batchSize = 1000 } = {}) {
    const tamano = Number.isInteger(batchSize) && batchSize > 0 ? batchSize : 1000;
    const todos = [];
    let desde = 0;

    while (true) {
        const hasta = desde + tamano - 1;
        const { data, error } = await listarAuditoria({ tabla, operacion, desde, hasta });
        if (error) {
            return { data: todos, error };
        }
        const lote = Array.isArray(data) ? data : [];
        todos.push(...lote);
        if (lote.length < tamano) {
            break;
        }
        desde += tamano;
    }

    return { data: todos, error: null };
}
