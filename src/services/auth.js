import { supabaseClient } from './supabase.js';
import { clasificarErrorSupabase } from '../utils/supabaseErrors.js';
import { ROL_OCULTO_SISTEMA } from '../config/constants.js';

// Estado del usuario actualmente autenticado en memoria
let usuarioActual = null;

export const PERMISOS = {
    // Lectura de módulos operativos
    ver_donantes: ['desarrollador', 'admin', 'operador', 'lector'],
    ver_donaciones: ['desarrollador', 'admin', 'operador', 'lector'],
    ver_retencion: ['desarrollador', 'admin', 'operador', 'lector'],
    ver_donaron_no_donaron: ['desarrollador', 'admin', 'operador', 'lector'],
    ver_seguimiento: ['desarrollador', 'admin', 'operador', 'lector'],
    ver_cumpleanos: ['desarrollador', 'admin', 'operador', 'lector'],
    ver_informes: ['desarrollador', 'admin', 'operador', 'lector'],

    // Escritura y modificaciones operativas (Desarrollador, Admin y Operador)
    crear_donantes: ['desarrollador', 'admin', 'operador'],
    editar_donantes: ['desarrollador', 'admin', 'operador'],
    eliminar_donantes: ['desarrollador', 'admin', 'operador'], // Permitido para Operador según Matriz Definitiva

    crear_donaciones: ['desarrollador', 'admin', 'operador'],
    editar_donaciones: ['desarrollador', 'admin', 'operador'],
    eliminar_donaciones: ['desarrollador', 'admin', 'operador'], // Permitido para Operador según Matriz Definitiva

    crear_recordatorios: ['desarrollador', 'admin', 'operador'],
    editar_recordatorios: ['desarrollador', 'admin', 'operador'],
    eliminar_recordatorios: ['desarrollador', 'admin', 'operador'],

    administrar_destinaciones: ['desarrollador', 'admin', 'operador'],
    importar_donaciones: ['desarrollador', 'admin', 'operador'],
    exportar_excel: ['desarrollador', 'admin', 'operador'],

    // Exclusivo Administrador y Desarrollador
    administrar_usuarios: ['desarrollador', 'admin'],
    ver_auditoria: ['desarrollador', 'admin'],
    crear_usuarios: ['desarrollador', 'admin'],
    editar_usuarios: ['desarrollador', 'admin'],
    desactivar_usuarios: ['desarrollador', 'admin'],
    activar_usuarios: ['desarrollador', 'admin'],
    cambiar_roles: ['desarrollador', 'admin'],
    configurar_db: ['desarrollador', 'admin']
};

/**
 * Normaliza el documento eliminando espacios y caracteres no alfanuméricos.
 * Preserva emails si contienen '@'.
 */
export function normalizarDocumento(doc) {
    if (!doc) return '';
    const str = String(doc).trim();
    if (str.includes('@')) {
        return str.toLowerCase();
    }
    return str.replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

/**
 * Determina si un registro de usuario o auditoría corresponde al usuario/rol
 * desarrollador que debe permanecer oculto en las vistas del CRM.
 */
export function esUsuarioOcultoCRM(registro) {
    if (!registro || typeof registro !== 'object') return false;

    const rol = String(registro.rol || registro.usuario_rol || '').trim().toLowerCase();
    return rol === ROL_OCULTO_SISTEMA;
}

/**
 * Obtiene el usuario actual en memoria
 */
export function getUsuarioActual() {
    return usuarioActual;
}

/**
 * Establece el usuario actual en memoria
 */
export function setUsuarioActual(perfil) {
    usuarioActual = perfil;
}

/**
 * Limpia el usuario actual en memoria
 */
export function limpiarUsuarioActual() {
    usuarioActual = null;
}

/**
 * Verifica si el usuario actual tiene un permiso determinado
 */
export function tienePermiso(accion) {
    if (!usuarioActual || !usuarioActual.rol) return false;
    if (usuarioActual.activo !== true) return false;

    if (String(usuarioActual.rol).toLowerCase() === 'desarrollador') {
        return Boolean(accion);
    }

    const rolesPermitidos = PERMISOS[accion];
    if (!rolesPermitidos) return false;

    return rolesPermitidos.includes(usuarioActual.rol);
}

/**
 * Mapea un documento o correo ingresado en el login a una cuenta única individual
 * en Supabase Auth (sin compartir credenciales globales entre usuarios).
 */
export function resolverEmailAuthPorDocumento(documento) {
    const docNormalizado = normalizarDocumento(documento);
    if (!docNormalizado) return '';
    if (docNormalizado.includes('@')) {
        return docNormalizado;
    }
    if (docNormalizado === 'admin') {
        return 'admin@fundacion.local';
    }
    return `${docNormalizado}@auth.fundacion.local`;
}

/**
 * Carga el perfil completo desde public.profiles asociado al usuario autenticado de Supabase Auth.
 * Valida estrictamente que el perfil pertenezca al authUserId autenticado y esté activo.
 */
export async function cargarPerfilUsuario(authUserId) {
    if (!authUserId) return null;

    try {
        const { data, error } = await supabaseClient
            .from('profiles')
            .select('id, email, documento, nombre, rol, activo, created_at, updated_at')
            .eq('id', authUserId)
            .maybeSingle();

        if (error) {
            console.error('Error al cargar perfil de usuario:', error.message || error.code || 'error');
            return null;
        }

        if (!data || String(data.id) !== String(authUserId)) {
            return null;
        }

        // Si el nombre viene vacío, formatear a partir del email
        if (!data.nombre && data.email) {
            data.nombre = data.email.split('@')[0];
        }

        if (data.activo === true) {
            usuarioActual = data;
        }
        return data;
    } catch (_e) {
        console.error('Error inesperado al obtener perfil de usuario.');
        return null;
    }
}

/**
 * Inicia sesión utilizando Documento + Contraseña con identidad única en Supabase Auth.
 * 1. Normaliza el documento y lo mapea a su correo individual único (<documento>@auth.fundacion.local o correo real).
 * 2. Ejecuta signInWithPassword contra Supabase Auth para obtener un JWT y auth.uid() propio del usuario.
 * 3. Consulta y verifica el perfil real en public.profiles (fail-closed si no existe o está inactivo).
 */
export async function iniciarSesionConDocumento(documento, password) {
    const docNormalizado = normalizarDocumento(documento);
    // Contraseña en texto plano exacta (sin .trim() ni alteraciones)
    const passwordExacta = String(password ?? '');

    // 1. Validar campos vacíos
    if (!docNormalizado || !passwordExacta) {
        return {
            exito: false,
            tipo: 'validacion',
            titulo: 'Campos Requeridos',
            mensaje: 'Por favor ingresa tanto tu documento como tu contraseña.'
        };
    }

    // 2. Resolver email individual único para autenticación
    const emailParaAuth = resolverEmailAuthPorDocumento(docNormalizado);
    if (!emailParaAuth) {
        return {
            exito: false,
            tipo: 'validacion',
            titulo: 'Documento Inválido',
            mensaje: 'El documento ingresado no tiene un formato válido.'
        };
    }

    // 3. Autenticar con Supabase Auth con control seguro de timeout (sin sesiones huérfanas si resuelve tarde)
    let authTimeoutId = null;
    let authTimedOut = false;

    try {
        const authPromise = supabaseClient.auth.signInWithPassword({
            email: emailParaAuth,
            password: passwordExacta
        }).then((res) => {
            if (authTimedOut && res?.data?.session) {
                supabaseClient.auth.signOut().catch(() => {});
            }
            return res;
        });

        const timeoutAuthPromise = new Promise((_, reject) => {
            authTimeoutId = setTimeout(() => {
                authTimedOut = true;
                reject(new Error('Tiempo de espera agotado al conectar con el servicio de autenticación.'));
            }, 6000);
        });

        const { data: authData, error: authError } = await Promise.race([authPromise, timeoutAuthPromise]);
        if (authTimeoutId) clearTimeout(authTimeoutId);

        if (authError) {
            console.warn('Fallo de autenticación:', authError.code || authError.status || 'credenciales');
            const errInfo = clasificarErrorSupabase(authError);
            if (errInfo.esRed) {
                return {
                    exito: false,
                    tipo: 'red',
                    titulo: errInfo.titulo,
                    mensaje: errInfo.mensaje
                };
            }

            return {
                exito: false,
                tipo: 'credenciales',
                titulo: 'Acceso Denegado',
                mensaje: 'El documento o la contraseña ingresados son incorrectos.'
            };
        }

        if (!authData?.user?.id) {
            return {
                exito: false,
                tipo: 'servidor',
                titulo: 'Error de Autenticación',
                mensaje: 'No se pudo obtener la sesión de usuario desde el servidor.'
            };
        }

        // 4. Cargar y verificar el perfil real desde public.profiles (fail-closed)
        let perfil = null;
        let perfilTimeoutId = null;
        let perfilTimedOut = false;
        try {
            const perfilPromise = cargarPerfilUsuario(authData.user.id).then((res) => {
                if (perfilTimedOut && res) {
                    limpiarUsuarioActual();
                    supabaseClient.auth.signOut().catch(() => {});
                }
                return res;
            });
            const timeoutPerfilPromise = new Promise((_, reject) => {
                perfilTimeoutId = setTimeout(() => {
                    perfilTimedOut = true;
                    reject(new Error('Perfil timeout'));
                }, 5000);
            });
            perfil = await Promise.race([perfilPromise, timeoutPerfilPromise]);
            if (perfilTimeoutId) clearTimeout(perfilTimeoutId);
        } catch (_perfilErr) {
            if (perfilTimeoutId) clearTimeout(perfilTimeoutId);
            console.error('Error al verificar el perfil en base de datos.');
            await supabaseClient.auth.signOut().catch(() => {});
            limpiarUsuarioActual();
            return {
                exito: false,
                tipo: 'perfil',
                titulo: 'Error de Verificación',
                mensaje: 'No fue posible validar tu perfil en el servidor. Intenta nuevamente.'
            };
        }

        if (!perfil) {
            await supabaseClient.auth.signOut().catch(() => {});
            limpiarUsuarioActual();
            return {
                exito: false,
                tipo: 'perfil',
                titulo: 'Perfil No Autorizado',
                mensaje: 'Tu cuenta no tiene un perfil activo autorizado en el CRM. Contacta al administrador.'
            };
        }

        // 5. Verificar correspondencia de documento cuando se inició sesión con documento
        if (!docNormalizado.includes('@') && perfil.documento) {
            const docPerfil = normalizarDocumento(perfil.documento);
            if (docPerfil && docPerfil !== docNormalizado) {
                await supabaseClient.auth.signOut().catch(() => {});
                limpiarUsuarioActual();
                return {
                    exito: false,
                    tipo: 'credenciales',
                    titulo: 'Acceso Denegado',
                    mensaje: 'El documento no coincide con el perfil autenticado.'
                };
            }
        }

        // 6. Verificar si el usuario está activo
        if (perfil.activo !== true) {
            await supabaseClient.auth.signOut().catch(() => {});
            limpiarUsuarioActual();
            return {
                exito: false,
                tipo: 'desactivado',
                titulo: 'Cuenta Inactiva',
                mensaje: 'Tu cuenta ha sido desactivada por el administrador. Contacta a la coordinación para más información.'
            };
        }

        setUsuarioActual(perfil);

        return {
            exito: true,
            usuario: perfil,
            session: authData.session
        };

    } catch (_err) {
        if (authTimeoutId) clearTimeout(authTimeoutId);
        console.error('Error inesperado durante inicio de sesión.');
        return {
            exito: false,
            tipo: 'red',
            titulo: 'Error de Conexión',
            mensaje: 'No se pudo conectar con el servidor. Verifica tu conexión a Internet.'
        };
    }
}

/**
 * Cierra la sesión en Supabase Auth y limpia el estado del usuario en memoria y almacenamiento local
 */
export async function cerrarSesion() {
    try {
        await supabaseClient.auth.signOut();
    } catch (e) {
        console.error('Error al cerrar sesión:', e);
    }
    limpiarUsuarioActual();
}

