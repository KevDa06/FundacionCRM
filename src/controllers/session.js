/**
 * Controlador del Ciclo de Vida de Sesión y Seguridad (FundaciónCRM)
 * Administra el temporizador de inactividad, inicio de sesión, bloqueo y limpieza de estado.
 */
import { limpiarEstadoSesion } from '../state/store.js';
import { TIEMPO_INACTIVIDAD_MS, EVENTOS_ACTIVIDAD, STORAGE_KEYS, VISTAS } from '../config/constants.js';
import { supabaseInitError } from '../services/supabase.js';
import {
    iniciarSesionConDocumento,
    cerrarSesion as cerrarSesionAuth,
    getSesionEpoch,
    avanzarSesionEpoch,
    getUsuarioActual
} from '../services/auth.js';
import { mostrarErrorConexionDB } from '../components/dbErrorScreen.js';
import { mostrarNotificacion, cerrarNotificacion, limpiarTodosLosToasts } from '../components/toast.js';
import { actualizarUIPerfilUsuario, limpiarListaUsuarios, togglePasswordVisibility } from '../modules/usuarios/index.js';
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
    ultimaHoraActividad = Date.now();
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
    ultimaHoraActividad = Date.now();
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
    if (verificandoLogin) return;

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

        const lockScreen = document.getElementById('lock-screen');
        if (lockScreen) lockScreen.classList.add('hidden');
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

export function limpiarDatosSesion() {
    cancelarTemporizadorResumen();
    detenerControlInactividad();
    detenerSistemaVerificacionSegundoPlano();
    limpiarEstadoTutorial();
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

    document.getElementById('account')?.hidePopover?.();
    if (document.getElementById('input-password')?.type === 'text') togglePasswordVisibility();

    const tablas = [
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
    tablas.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerHTML = '';
    });

    ['donantes-filtros-activos', 'donaciones-filtros-activos', 'donantes-paginacion', 'donaciones-paginacion', 'auditoria-paginacion'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.classList.add('hidden');
    });

    const formularios = ['form-donante', 'form-donacion', 'form-recordatorio', 'form-usuario'];
    formularios.forEach(id => {
        const form = document.getElementById(id);
        if (form && typeof form.reset === 'function') form.reset();
    });

    const camposFiltro = [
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
    resetearEstadoSeguimiento();

    const kpisMoneda = ['kpi-total', 'kpi-mes', 'kpi-seguimiento-monto', 'kpi-ocasionales-monto'];
    kpisMoneda.forEach(id => {
        const el = document.getElementById(id);
        if (el) el.innerText = '$0';
    });
    const kpisConteo = [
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
        localStorage.removeItem('activeView');
        localStorage.removeItem('currentView');
        localStorage.removeItem(STORAGE_KEYS.ACTIVE_VIEW);
        localStorage.removeItem(STORAGE_KEYS.CURRENT_VIEW);
        sessionStorage.removeItem('activeView');
        sessionStorage.removeItem('currentView');
        sessionStorage.removeItem(STORAGE_KEYS.ACTIVE_VIEW);
        sessionStorage.removeItem(STORAGE_KEYS.CURRENT_VIEW);
        sessionStorage.removeItem(STORAGE_KEYS.RESUMEN_MOSTRADO);
    } catch (_e) { /* ignore */ }

    setCurrentView(VISTAS.DASHBOARD);
    setSubTabAlertasActiva('alertas');
    renderView(VISTAS.DASHBOARD);
}

export async function cerrarSesion(porInactividad = false) {
    avanzarSesionEpoch();
    cancelarTemporizadorResumen();
    detenerControlInactividad();
    try {
        await cerrarSesionAuth();
    } catch (e) {
        console.error('Error al cerrar sesión:', e);
    }

    limpiarDatosSesion();
    const lockScreen = document.getElementById('lock-screen');
    if (lockScreen) lockScreen.classList.remove('hidden');
    const inputPwd = document.getElementById('input-password');
    if (inputPwd) {
        inputPwd.value = '';
        inputPwd.focus();
    }
    toggleSidebar(false);
    if (porInactividad) {
        mostrarNotificacion('alerta', 'Sesión cerrada por inactividad', 'Tu sesión se ha cerrado automáticamente tras 15 minutos de inactividad.');
    } else {
        mostrarNotificacion('informacion', 'Sesión cerrada', 'El CRM ha sido bloqueado correctamente.');
    }
}
