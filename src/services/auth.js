import { detenerVigilancia, verificarSalida } from './vigilanciaSesion.js';
import { supabaseClient, isMockActive, cancelarPeticionesSesion } from './supabase.js';
import { clasificarErrorSupabase } from '../utils/supabaseErrors.js';
import { ROL_OCULTO_SISTEMA } from '../config/constants.js';

// Estado del usuario actualmente autenticado en memoria y control de épocas/concurrencia
let usuarioActual = null;
let authAttemptSeq = 0;
let ultimoIntentoAuth = 0;
let sesionEpoch = 0;
let perfilReqSeq = 0;

export function getSesionEpoch() {
    return sesionEpoch;
}

export function avanzarSesionEpoch() {
    sesionEpoch += 1;
    detenerVigilancia();
    cancelarPeticionesSesion();
    ultimoIntentoAuth = ++authAttemptSeq;
    perfilReqSeq += 1;
    return sesionEpoch;
}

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
 * Valida estrictamente que el perfil pertenezca al authUserId autenticado, esté activo
 * y que la respuesta siga vigente respecto a la época de sesión y solicitudes posteriores.
 */
export async function cargarPerfilUsuario(authUserId, opciones = {}) {
    if (!authUserId) return null;
    const {
        epoch = sesionEpoch,
        actualizarEstado = true
    } = opciones;
    const reqId = ++perfilReqSeq;

    try {
        const { data, error } = await supabaseClient
            .from('profiles')
            .select('id, email, documento, nombre, rol, activo, created_at, updated_at')
            .eq('id', authUserId)
            .maybeSingle();

        if (epoch !== sesionEpoch || reqId !== perfilReqSeq) {
            return null;
        }

        if (error) {
            if (opciones.propagarError) throw error;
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

        if (actualizarEstado && data.activo === true && epoch === sesionEpoch && reqId === perfilReqSeq) {
            usuarioActual = data;
        }
        return data;
    } catch (_e) {
        if (opciones.propagarError) throw _e;
        console.error('Error inesperado al obtener perfil de usuario.');
        return null;
    }
}

/**
 * Inicia sesión utilizando Documento + Contraseña con identidad única en Supabase Auth.
 * Protege contra respuestas tardías/fuera de orden y evita que una petición obsoleta
 * ejecute signOut() o sobrescriba una sesión posterior válida.
 */
export async function iniciarSesionConDocumento(documento, password, opciones = {}) {
    const docNormalizado = normalizarDocumento(documento);
    // Contraseña en texto plano exacta (sin .trim() ni alteraciones)
    const passwordExacta = String(password ?? '');
    const authTimeoutMs = Number.isFinite(opciones.authTimeoutMs) && opciones.authTimeoutMs > 0
        ? opciones.authTimeoutMs
        : 6000;
    const perfilTimeoutMs = Number.isFinite(opciones.perfilTimeoutMs) && opciones.perfilTimeoutMs > 0
        ? opciones.perfilTimeoutMs
        : 5000;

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

    const attemptId = ++authAttemptSeq;
    ultimoIntentoAuth = attemptId;
    const epochInicio = sesionEpoch;
    const esIntentoVigente = () => attemptId === ultimoIntentoAuth && epochInicio === sesionEpoch;

    const crearRespuestaObsoleta = () => ({
        exito: false,
        tipo: 'obsoleta',
        cancelada: true,
        titulo: 'Solicitud Reemplazada',
        mensaje: 'La solicitud de inicio de sesión fue reemplazada por una operación más reciente.'
    });

    // 3. Autenticar con Supabase Auth con control seguro de timeout y época
    let authTimeoutId = null;
    let authTimedOut = false;

    try {
        const authPromise = Promise.resolve(
            supabaseClient.auth.signInWithPassword({
                email: emailParaAuth,
                password: passwordExacta
            })
        ).then((res) => {
            if (authTimedOut && res?.data?.session && esIntentoVigente()) {
                supabaseClient.auth.signOut({ scope: 'local' }).catch(() => {});
            }
            return res;
        });

        const timeoutAuthPromise = new Promise((_, reject) => {
            authTimeoutId = setTimeout(() => {
                authTimedOut = true;
                reject(new Error('Tiempo de espera agotado al conectar con el servicio de autenticación.'));
            }, authTimeoutMs);
        });

        let authResult;
        try {
            authResult = await Promise.race([authPromise, timeoutAuthPromise]);
        } finally {
            if (authTimeoutId) {
                clearTimeout(authTimeoutId);
                authTimeoutId = null;
            }
        }

        if (!esIntentoVigente()) {
            return crearRespuestaObsoleta();
        }

        const { data: authData, error: authError } = authResult || {};

        if (authError) {
            console.warn('Fallo de autenticación:', authError.code || authError.status || 'credenciales');
            if (authError.code === 'user_banned') {
                return { exito: false, tipo: 'desactivado', titulo: 'Cuenta inactiva',
                    mensaje: 'Tu cuenta ha sido desactivada. Contacta al administrador.' };
            }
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
            const perfilPromise = cargarPerfilUsuario(authData.user.id, {
                epoch: epochInicio,
                actualizarEstado: false, propagarError: true
            }).then((res) => {
                if (perfilTimedOut && res && esIntentoVigente()) {
                    limpiarUsuarioActual();
                    supabaseClient.auth.signOut({ scope: 'local' }).catch(() => {});
                }
                return res;
            });
            const timeoutPerfilPromise = new Promise((_, reject) => {
                perfilTimeoutId = setTimeout(() => {
                    perfilTimedOut = true;
                    reject(new Error('Perfil timeout'));
                }, perfilTimeoutMs);
            });
            try {
                perfil = await Promise.race([perfilPromise, timeoutPerfilPromise]);
            } finally {
                if (perfilTimeoutId) {
                    clearTimeout(perfilTimeoutId);
                    perfilTimeoutId = null;
                }
            }
        } catch (_perfilErr) {
            console.error('Error al verificar el perfil en base de datos.');
            if (!esIntentoVigente()) {
                return crearRespuestaObsoleta();
            }
            await supabaseClient.auth.signOut({ scope: 'local' }).catch(() => {});
            limpiarUsuarioActual();
            return {
                exito: false,
                tipo: 'perfil',
                titulo: 'Error de Verificación',
                mensaje: 'No fue posible validar tu perfil en el servidor. Intenta nuevamente.'
            };
        }

        if (!esIntentoVigente()) {
            return crearRespuestaObsoleta();
        }

        if (!perfil) {
            await supabaseClient.auth.signOut({ scope: 'local' }).catch(() => {});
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
                if (!esIntentoVigente()) return crearRespuestaObsoleta();
                await supabaseClient.auth.signOut({ scope: 'local' }).catch(() => {});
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
            if (!esIntentoVigente()) return crearRespuestaObsoleta();
            await supabaseClient.auth.signOut({ scope: 'local' }).catch(() => {});
            limpiarUsuarioActual();
            return {
                exito: false,
                tipo: 'desactivado',
                titulo: 'Cuenta Inactiva',
                mensaje: 'Tu cuenta ha sido desactivada por el administrador. Contacta a la coordinación para más información.'
            };
        }

        if (!esIntentoVigente()) {
            return crearRespuestaObsoleta();
        }

        setUsuarioActual(perfil);

        return {
            exito: true,
            usuario: perfil,
            session: authData.session
        };

    } catch (_err) {
        if (authTimeoutId) {
            clearTimeout(authTimeoutId);
        }
        if (!esIntentoVigente()) {
            return crearRespuestaObsoleta();
        }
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
 * Cierra la sesión en Supabase Auth, invalida intentos previos en vuelo
 * y limpia el estado del usuario en memoria y almacenamiento local.
 */
export async function cerrarSesion(opciones) {
    avanzarSesionEpoch();
    limpiarUsuarioActual();
    try {
        const resultado = await supabaseClient.auth.signOut(opciones);
        return !resultado?.error;
    } catch {
        return false;
    }
}


// Revalidar en el servidor antes de descargar, también para informes en memoria.
export async function permiteDescargarInforme(epoch = getSesionEpoch(), permiso = 'exportar_excel') {
    const actual = getUsuarioActual();
    if (epoch !== getSesionEpoch() || !tienePermiso(permiso)) return false;
    if (isMockActive) return true;
    const resultado = verificarSalida();
    if (resultado !== undefined) return await resultado && epoch === getSesionEpoch() && tienePermiso(permiso);
    try {
        const { data, error } = await supabaseClient.auth.getSession();
        if (error || !actual?.id || data.session?.user?.id !== actual.id) return false;
        const rol = await supabaseClient.rpc('current_user_role');
        return !rol.error && rol.data === actual.rol && PERMISOS[permiso]?.includes(rol.data) &&
            epoch === getSesionEpoch() && getUsuarioActual()?.id === actual.id;
    } catch {
        return false;
    }
}
