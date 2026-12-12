/**
 * Controlador del Ciclo de Vida de Sesión y Seguridad (FundaciónCRM)
 * Administra el temporizador de inactividad, inicio de sesión, bloqueo y limpieza de estado.
 */
import { limpiarAsistenteImportacion } from '../modules/importacion/asistente.js';
import { limpiarNuevosDonantes } from '../modules/dashboard/nuevosDonantes.js';
import { limpiarHistorialAportes } from '../modules/donantes/historialAportes.js';
import { cancelarDescargasEnCurso } from '../modules/exportacion/archivos.js';
import { limpiarInformes } from '../modules/exportacion/informes.js';
import { limpiarEstadoModales } from '../components/modal.js';
import { limpiarEstadoSesion } from '../state/store.js';
import { TIEMPO_INACTIVIDAD_MS, EVENTOS_ACTIVIDAD, STORAGE_KEYS, VISTAS } from '../config/constants.js';
import { detenerVigilancia } from '../services/vigilanciaSesion.js';
import { supabaseClient, supabaseInitError } from '../services/supabase.js';
import {
    iniciarSesionConDocumento,
    cerrarSesion as cerrarSesionAuth,
    getSesionEpoch,
    getUsuarioActual
} from '../services/auth.js';
import { mostrarErrorConexionDB } from '../components/dbErrorScreen.js';
import { mostrarNotificacion, cerrarNotificacion, limpiarTodosLosToasts } from '../components/toast.js';
import { actualizarUIPerfilUsuario, limpiarListaUsuarios, toggleVisibilidadPasswordUsuario } from '../modules/usuarios/index.js';
import { limpiarListaAuditoria } from '../modules/auditoria/index.js';
import { limpiarEstadoTutorial } from '../modules/tutorial/index.js';
import { resetearEstadoSeguimiento } from '../modules/seguimiento/index.js';
import { limpiarReporteImportacion } from '../modules/importacion/index.js';
import { resetearEstadoImportacionDonaciones } from '../modules/importacion/importacionDonaciones.js';
import { resetearPaginacionDonantes } from '../modules/donantes/index.js';
import { resetearPaginacionDonaciones } from '../modules/donaciones/index.js';
import { detenerSistemaVerificacionSegundoPlano } from '../services/backgroundCheckService.js';
import { renderView, setCurrentView, setSubTabAlertasActiva, toggleSidebar } from './navigation.js';

let temporizadorInactividad = null;
let resumenInicioTimerId = null;
let ultimaHoraActividad = Date.now();
let listenersInactividadRegistrados = false;
let verificandoLogin = false;
let cerrandoSesion = false;

// No restaurar la sesión del SDK tras recargar durante un cierre lento o fallido.
export function hayBloqueoLocal() {
    try {
        return localStorage.getItem(STORAGE_KEYS.BLOQUEO_LOCAL) === '1';
    } catch {
        return true;
    }
}

export function cancelarTemporizadorResumen() {
    if (resumenInicioTimerId) {
        clearTimeout(resumenInicioTimerId);
        resumenInicioTimerId = null;
    }
}

export function programarTemporizadorResumen(callback, esperaMs = 500) {
    cancelarTemporizadorResumen();
    const epochProgramado = getSesionEpoch();
    resumenInicioTimerId = setTimeout(() => {
        resumenInicioTimerId = null;
        if (epochProgramado !== getSesionEpoch() || !getUsuarioActual()) return;
        if (typeof callback === 'function') callback();
    }, esperaMs);
    return resumenInicioTimerId;
}

// Callback asignado externamente para evitar dependencias circulares con dataSync
let onIniciarAppCallback = null;

export function registrarCallbackIniciarApp(cb) {
    onIniciarAppCallback = cb;
}

// ==================== CONTROL DE INACTIVIDAD ====================
function manejarActividadUsuario() {
    const ahora = Date.now();
    if (ahora - ultimaHoraActividad >= TIEMPO_INACTIVIDAD_MS) {
        cerrarSesion(true);
        return;
    }
    ultimaHoraActividad = ahora;
    reiniciarTemporizadorInactividad();
}

function verificarExpiracionInactividad() {
    const tiempoTranscurrido = Date.now() - ultimaHoraActividad;
    if (tiempoTranscurrido >= TIEMPO_INACTIVIDAD_MS) {
        cerrarSesion(true);
    } else {
        const tiempoRestante = TIEMPO_INACTIVIDAD_MS - tiempoTranscurrido;
        temporizadorInactividad = setTimeout(verificarExpiracionInactividad, Math.max(tiempoRestante, 1000));
    }
}

function reiniciarTemporizadorInactividad() {
    if (temporizadorInactividad) {
        clearTimeout(temporizadorInactividad);
        temporizadorInactividad = null;
    }
    temporizadorInactividad = setTimeout(verificarExpiracionInactividad, TIEMPO_INACTIVIDAD_MS);
}

function manejarCambioVisibilidad() {
    if (document.visibilityState === 'visible' && listenersInactividadRegistrados) {
        const tiempoTranscurrido = Date.now() - ultimaHoraActividad;
        if (tiempoTranscurrido >= TIEMPO_INACTIVIDAD_MS) {
            cerrarSesion(true);
        }
    }
}

export function iniciarControlInactividad() {
    detenerControlInactividad();
    EVENTOS_ACTIVIDAD.forEach(evento => {
        window.addEventListener(evento, manejarActividadUsuario, { capture: true, passive: true });
    });
    document.addEventListener('visibilitychange', manejarCambioVisibilidad);
    listenersInactividadRegistrados = true;
    const ahora = Date.now();
    if (ahora - ultimaHoraActividad >= TIEMPO_INACTIVIDAD_MS) {
        cerrarSesion(true);
        return;
    }
    ultimaHoraActividad = ahora;
    reiniciarTemporizadorInactividad();
}

export function detenerControlInactividad() {
    if (temporizadorInactividad) {
        clearTimeout(temporizadorInactividad);
        temporizadorInactividad = null;
    }
    if (listenersInactividadRegistrados) {
        EVENTOS_ACTIVIDAD.forEach(evento => {
            window.removeEventListener(evento, manejarActividadUsuario, { capture: true });
        });
        document.removeEventListener('visibilitychange', manejarCambioVisibilidad);
        listenersInactividadRegistrados = false;
    }
}

// ==================== AUTENTICACIÓN Y SESIÓN ====================
export async function verificarPassword() {
    if (verificandoLogin || cerrandoSesion) return;

    if (supabaseInitError) {
        mostrarErrorConexionDB({
            titulo: supabaseInitError.message,
            mensaje: 'Acceso bloqueado: No se pudo conectar con el servidor de base de datos en producción.',
            detalle: supabaseInitError.details
        });
        return;
    }

    const inputDoc = document.getElementById('input-documento');
    const inputPwd = document.getElementById('input-password');
    const btnSubmit = document.getElementById('btn-desbloquear-crm');
    const errorMsgEl = document.getElementById('login-error-msg');

    const doc = inputDoc ? inputDoc.value.trim() : '';
    const pass = inputPwd ? String(inputPwd.value ?? '') : '';

    if (errorMsgEl) {
        errorMsgEl.classList.add('hidden');
        errorMsgEl.innerText = '';
    }

    if (!doc) {
        if (errorMsgEl) {
            errorMsgEl.innerText = 'Por favor ingresa tu documento de identidad.';
            errorMsgEl.classList.remove('hidden');
        } else {
            mostrarNotificacion('alerta', 'Campo requerido', 'Por favor ingresa tu documento de identidad.');
        }
        if (inputDoc) inputDoc.focus();
        return;
    }

    if (pass.length === 0) {
        if (errorMsgEl) {
            errorMsgEl.innerText = 'Por favor ingresa tu contraseña.';
            errorMsgEl.classList.remove('hidden');
        } else {
            mostrarNotificacion('alerta', 'Campo requerido', 'Por favor ingresa tu contraseña.');
        }
        if (inputPwd) inputPwd.focus();
        return;
    }

    verificandoLogin = true;
    const textoOriginal = btnSubmit ? btnSubmit.innerHTML : '';
    const usaStackBtn = Boolean(btnSubmit?.classList?.contains?.('btn-grid-stack') || btnSubmit?.querySelector?.('.btn-spinner'));
    if (btnSubmit) {
        btnSubmit.setAttribute?.('aria-busy', 'true');
        btnSubmit.disabled = true;
        btnSubmit.classList.add('is-loading', 'opacity-80', 'cursor-not-allowed');
        if (!usaStackBtn) {
            btnSubmit.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin mr-2"></i> Verificando credenciales...';
        }
    }

    const epochInicio = getSesionEpoch();

    try {
        const resultado = await iniciarSesionConDocumento(doc, pass);

        if (resultado?.cancelada || epochInicio !== getSesionEpoch()) {
            return;
        }

        if (!resultado.exito) {
            if (errorMsgEl) {
                errorMsgEl.innerText = resultado.mensaje || 'Documento o contraseña incorrectos.';
                errorMsgEl.classList.remove('hidden');
            } else {
                mostrarNotificacion('peligro', resultado.titulo || 'Acceso Denegado', resultado.mensaje);
            }
            if (inputPwd) {
                inputPwd.value = '';
                inputPwd.focus();
            }
            return;
        }

        try { localStorage.removeItem(STORAGE_KEYS.BLOQUEO_LOCAL); } catch { /* Sin persistencia. */ }
        ultimaHoraActividad = Date.now();
        mostrarAccesoAutorizado();
        if (inputPwd) inputPwd.value = '';
        if (errorMsgEl) errorMsgEl.classList.add('hidden');

        // Resetear la variable de estado de la vista activa y renderizar Dashboard por defecto
        setCurrentView(VISTAS.DASHBOARD);
        renderView(VISTAS.DASHBOARD);

        actualizarUIPerfilUsuario(resultado.usuario);
        if (typeof onIniciarAppCallback === 'function') {
            await onIniciarAppCallback();
        }

    } catch (err) {
        if (epochInicio !== getSesionEpoch()) return;
        console.error('Error inesperado de inicio de sesión:', err);
        if (errorMsgEl) {
            errorMsgEl.innerText = 'Ocurrió un error inesperado al iniciar sesión. Intenta nuevamente.';
            errorMsgEl.classList.remove('hidden');
        } else {
            mostrarNotificacion('peligro', 'Error de Red', 'No se pudo conectar con el servidor.');
        }
    } finally {
        verificandoLogin = false;
        if (btnSubmit) {
            btnSubmit.removeAttribute?.('aria-busy');
            btnSubmit.disabled = false;
            btnSubmit.classList.remove('is-loading', 'opacity-80', 'cursor-not-allowed');
            if (!usaStackBtn) {
                btnSubmit.innerHTML = textoOriginal;
            }
        }
    }
}

export function mostrarAccesoAutorizado() {
    document.getElementById('lock-screen')?.classList.add('hidden');
    for (const el of document.querySelectorAll('#sidebar, #application')) el.inert = false;
}

export function limpiarDatosSesion() {
    detenerVigilancia();
    for (const el of globalThis.document?.querySelectorAll?.('#sidebar, #application') ?? []) el.inert = true;
    globalThis.document?.getElementById('lock-screen')?.classList.remove('hidden');
    cancelarTemporizadorResumen();
    detenerControlInactividad();
    detenerSistemaVerificacionSegundoPlano();
    limpiarEstadoTutorial();
    limpiarEstadoModales();
    limpiarListaUsuarios();
    limpiarListaAuditoria();
    resetearEstadoImportacionDonaciones();
    limpiarReporteImportacion();
    resetearPaginacionDonantes();
    resetearPaginacionDonaciones();
    limpiarEstadoSesion();
    cerrarNotificacion();
    limpiarTodosLosToasts();
    resetearEstadoSeguimiento();

    setCurrentView(VISTAS.DASHBOARD);
    setSubTabAlertasActiva('alertas');

    if (typeof document === 'undefined') {
        return;
    }

    limpiarNuevosDonantes();
    limpiarHistorialAportes();
    cancelarDescargasEnCurso();
    limpiarInformes();
    limpiarAsistenteImportacion();
    document.getElementById('detalle-estado-resumen')?.replaceChildren();
    document.getElementById('account')?.hidePopover?.();
    for (const id of ['input-password', 'usuario-password', 'cambiar-pwd-nueva']) {
        if (document.getElementById(id)?.type === 'text') {
            toggleVisibilidadPasswordUsuario(id, id === 'input-password' ? 'icono-password' : 'icono-' + id);
        }
    }

    // Datos renderizados en diálogos ocultos, vistas previas y selectores.
    const contenidoSesion = [
        'detalle-avatar-icono', 'detalle-badge-tipo', 'detalle-badge-estado', 'detalle-tipo-persona',
        'detalle-lista-faltantes', 'det-audit-tabla', 'det-audit-operacion', 'det-audit-fecha', 'det-audit-diff-conteo',
        'titulo-modal-recordatorio', 'donaciones-resumen-resultados', 'donantes-resumen-resultados', 'filtro-medio-donacion',
        'donacion-destinacion', 'filtro-destinacion-donacion', 'tbody-preview-import-donaciones',
        'resumen-no-donaron-metrica', 'resumen-no-donaron-desglose', 'resumen-prox-don-total',
        'resumen-prox-don-hoy', 'resumen-prox-don-1a3d', 'resumen-rec-7d-hoy', 'resumen-rec-7d-proximos',
        'resumen-cumple-7d-hoy', 'resumen-cumple-7d-proximos',
        'dashboard-prioridades-lista', 'dashboard-prioridades-conteo', 'medios',
        'detalle-nombre', 'detalle-doc', 'detalle-telefono-contenedor', 'detalle-correo-contenedor',
        'detalle-fecha-nac-contenedor', 'detalle-notas', 'detalle-actividad-reciente',
        'detalle-tabla-donaciones-body', 'detalle-recordatorio-info', 'detalle-vinculaciones-contenedor',
        'detalle-vinculaciones-badges', 'detalle-fecha-registro', 'detalle-periodicidad-contenedor',
        'detalle-total-historico', 'detalle-promedio-donacion', 'detalle-ultimo-aporte',
        'detalle-total-mes', 'detalle-total-anio', 'detalle-conteo-donaciones', 'detalle-contador-historial',
        'det-audit-usuario', 'det-audit-old', 'det-audit-new', 'det-audit-registro-info',
        'det-audit-diff-container', 'detalle-auditoria-subtitulo', 'recordatorio-select-donante',
        'cambiar-rol-user-nombre', 'cambiar-rol-user-doc', 'cambiar-pwd-user-nombre', 'cambiar-pwd-user-doc',
        'resumen-preview-donantes', 'resumen-preview-proximas-donaciones', 'resumen-lista-notificaciones',
        'resumen-preview-recordatorios', 'resumen-preview-cumpleanos', 'modal-notificacion',
        'tbody-donantes',
        'tbody-donaciones',
        'tbody-alertas',
        'tbody-recordatorios',
        'tbody-cumpleanos',
        'tbody-seguimiento-donantes',
        'tbody-donantes-ocasionales',
        'tbody-usuarios',
        'tbody-auditoria',
        'contenedor-destinaciones',
        'donantes-filtros-activos',
        'donaciones-filtros-activos',
        'donantes-paginacion',
        'donaciones-paginacion',
        'auditoria-paginacion'
    ];
    contenidoSesion.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = '';
    });

    ['donantes-filtros-activos', 'donaciones-filtros-activos', 'donantes-paginacion', 'donaciones-paginacion', 'auditoria-paginacion'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });

    document.querySelector?.('#serie dl')?.replaceChildren?.();

    const formularios = ['form-donante', 'form-donacion', 'form-recordatorio', 'form-usuario'];
    formularios.forEach(id => {
        const form = document.getElementById(id);
        if (form && typeof form.reset === 'function') form.reset();
    });

    const camposFiltro = [
        'nueva-destinacion', 'input-documento', 'input-password', 'input-importar-archivo', 'detalle-id-oculto',
        'cambiar-pwd-user-id', 'cambiar-rol-user-id', 'recordatorio-donante-id', 'recordatorio-id',
        'cambiar-pwd-nueva',
        'usuario-password',
        'buscar-donante',
        'filtro-vinculacion-donante',
        'filtro-tipo-donante',
        'filtro-periodicidad-donante',
        'filtro-estado-donante',
        'buscar-donacion',
        'filtro-destinacion-donacion',
        'filtro-vinculacion-donacion',
        'filtro-medio-donacion',
        'filtro-moneda-donacion',
        'filtro-mes-tabla-donaciones',
        'filtro-fecha-desde-donaciones',
        'filtro-fecha-hasta-donaciones',
        'buscar-donante-seguimiento',
        'buscar-donante-ocasional',
        'buscar-cumpleanero',
        'filtro-recordatorios-busqueda',
        'buscar-recordatorio',
        'filtro-usuarios-busqueda',
        'filtro-auditoria-busqueda'
    ];
    camposFiltro.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = '';
    });

    const donacionDonanteInput = document.getElementById('donacion-donante');
    if (donacionDonanteInput) donacionDonanteInput.value = '';
    const donacionDonanteBuscar = document.getElementById('donacion-donante-buscar');
    if (donacionDonanteBuscar) {
        donacionDonanteBuscar.value = '';
        donacionDonanteBuscar.setAttribute('aria-expanded', 'false');
    }
    const donacionDonanteLista = document.getElementById('donacion-donante-lista');
    if (donacionDonanteLista) {
        donacionDonanteLista.innerHTML = '';
        donacionDonanteLista.classList.add('hidden');
    }
    const btnLimpiarDonacionDonante = document.getElementById('btn-limpiar-donacion-donante');
    if (btnLimpiarDonacionDonante) btnLimpiarDonacionDonante.classList.add('hidden');

    const kpisMoneda = ['kpi-total', 'kpi-mes', 'kpi-seguimiento-monto', 'kpi-ocasionales-monto'];
    kpisMoneda.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerText = '$0';
    });
    const kpisConteo = [
        'texto-conteo-donaron', 'texto-conteo-nodonaron', 'count-filtro-donaron', 'count-filtro-nodonaron',
        'kpi-activos',
        'kpi-alertas',
        'kpi-seguimiento-esperados',
        'kpi-seguimiento-donaron',
        'kpi-seguimiento-nodonaron',
        'kpi-ocasionales-total',
        'kpi-ocasionales-activos',
        'kpi-cumple-hoy',
        'kpi-cumple-semana',
        'kpi-cumple-mes',
        'kpi-cumple-total',
        'kpi-rec-total',
        'kpi-rec-hoy',
        'kpi-rec-vencidos',
        'kpi-rec-proximos',
        'kpi-rec-gestionados',
        'badge-count-subtab-alertas',
        'badge-count-subtab-recordatorios',
        'badge-count-ocasionales'
    ];
    kpisConteo.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerText = '0';
    });

    for (const el of document.querySelectorAll?.('#tab-seguimiento [id*="-pct-"]') ?? []) el.textContent = '0%';
    for (const el of document.querySelectorAll?.('#tab-seguimiento [id^="barra-"]') ?? []) el.style.width = '0%';

    const badgesOcultables = [
        'badge-cumpleanos-sidebar',
        'badge-alertas-sidebar',
        'badge-resumen-header',
        'badge-count-historial-notificaciones'
    ];
    badgesOcultables.forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.innerText = '0';
            el.classList.add('hidden');
        }
    });

    const seccionAdmin = document.getElementById('seccion-admin-sidebar');
    if (seccionAdmin) seccionAdmin.classList.add('hidden');

    const textosPerfilDefault = {
        'user-profile-name': 'Usuario',
        'user-profile-role': 'Rol',
        'user-display-name': 'Usuario',
        'user-display-doc': 'Doc: ---',
        'user-display-role': 'Rol',
        'user-avatar-initials': 'U',
        'header-user-name': 'Usuario',
        'header-user-role': 'Rol',
        'header-avatar-initials': 'U'
    };
    Object.entries(textosPerfilDefault).forEach(([id, txt]) => {
        const el = document.getElementById(id);
        if (el) el.innerText = txt;
    });

    const modales = [
        'modal-donante',
        'modal-donacion',
        'modal-detalle-donante',
        'modal-reporte-errores',
        'modal-recordatorio-donacion',
        'modal-resumen-inicio',
        'modal-usuario',
        'modal-cambiar-rol',
        'modal-cambiar-password',
        'modal-detalle-auditoria',
        'modal-config-db',
        'modal-importar-donaciones'
    ];
    modales.forEach(id => {
        const modal = document.getElementById(id);
        if (modal) modal.classList.add('hidden');
    });

    const camposRecibo = ['recibo-comp', 'recibo-fecha', 'recibo-donante-nombre', 'recibo-donante-doc', 'recibo-destinacion', 'recibo-medio', 'recibo-monto'];
    camposRecibo.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerText = '';
    });

    try {
        localStorage.removeItem(STORAGE_KEYS.SUBTAB_RETENCION);
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_VIEW);
        localStorage.removeItem(STORAGE_KEYS.CURRENT_VIEW);
        sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_VIEW);
        sessionStorage.removeItem(STORAGE_KEYS.CURRENT_VIEW);
        sessionStorage.removeItem(STORAGE_KEYS.RESUMEN_MOSTRADO);
    } catch (_e) { /* ignore */ }

    renderView(VISTAS.DASHBOARD);
    toggleSidebar(false);
    document.getElementById('input-documento')?.focus?.();
}

function informarRevocacion(desactivada) {
    const mensaje = document.getElementById('login-error-msg');
    if (!mensaje) return;
    mensaje.textContent = desactivada
        ? 'Tu cuenta ha sido desactivada. Contacta al administrador.'
        : 'Tu sesión ya no tiene acceso al CRM. Inicia sesión de nuevo o contacta al administrador.';
    mensaje.classList.remove('hidden');
}

export async function cerrarSesion(porInactividad = false, revocacion = null) {
    if (cerrandoSesion) return;
    cerrandoSesion = true;
    const boton = document.getElementById('btn-desbloquear-crm');
    if (boton) boton.disabled = true;
    try {
        try { localStorage.setItem(STORAGE_KEYS.BLOQUEO_LOCAL, '1'); } catch { /* Sin persistencia. */ }
        // El servicio invalida la época y el perfil antes de su primer await.
        // RLS oculta el perfil tras el corte. Auth solo precisa el motivo del aviso.
        const motivo = revocacion?.jwt && supabaseClient.auth.getUser(revocacion.jwt).catch(() => null);
        const cierre = cerrarSesionAuth(revocacion ? { scope: 'local' } : undefined);
        limpiarDatosSesion();
        if (revocacion) {
            informarRevocacion(revocacion.desactivada);
            const [respuesta] = await Promise.all([motivo, cierre]);
            if (respuesta?.data?.user?.app_metadata?.banned === true || respuesta?.error?.code === 'user_banned') {
                informarRevocacion(true);
            }
            return;
        }
        if (!await cierre) {
            mostrarNotificacion('alerta', 'CRM bloqueado', 'No se pudo confirmar el cierre remoto. Revisa la conexión y avisa a soporte.');
        } else if (porInactividad) {
            mostrarNotificacion('alerta', 'Sesión cerrada por inactividad', 'Tu sesión se ha cerrado automáticamente tras 15 minutos de inactividad.');
        } else {
            mostrarNotificacion('informacion', 'Sesión cerrada', 'El CRM ha sido bloqueado correctamente.');
        }
    } finally {
        cerrandoSesion = false;
        if (boton) boton.disabled = false;
    }
}
