/**
 * Registro centralizado de eventos globales y puente de comandos en window (FundaciónCRM)
 */
import { store } from '../state/store.js';

import {
    mostrarErrorConexionDB,
    ocultarErrorConexionDB,
    actualizarIndicadorMockUI
} from '../components/dbErrorScreen.js';

import {
    abrirModalConfigDB,
    cerrarModalConfigDB
} from '../components/dbConfigModal.js';

import {
    obtenerFechaActualLocal,
    esFechaValida,
    esFechaFutura
} from '../utils/dates.js';

import {
    validarEmail,
    validarTelefono
} from '../utils/validation.js';

import { clasificarErrorSupabase } from '../utils/supabaseErrors.js';
import { mostrarNotificacion, cerrarNotificacion, limpiarTodosLosToasts } from '../components/toast.js';
import { cerrarModal } from '../components/modal.js';
import { gestionarBoton } from '../utils/ui.js';
import { ejecutarBotonIdempotente } from '../components/ui/button.js';

import {
    getCurrentView,
    setCurrentView,
    renderView,
    cambiarTab,
    toggleSidebar
} from '../controllers/navigation.js';

import {
    verificarPassword,
    cerrarSesion
} from '../controllers/session.js';

import {
    cargarDatosSupabase,
    cambiarMonedaGlobal
} from '../controllers/dataSync.js';

import {
    actualizarKPIs,
    renderizarGraficos,
    actualizarControlesFiltro
} from '../modules/dashboard/index.js';

import {
    abrirModalDonante,
    guardarDonante,
    confirmarEliminarDonante,
    filtrarTablaDonantes,
    restablecerFiltrosDonantes,
    verDetalleDonante,
    actualizarMetricasDetalle,
    editarDonanteDesdeDetalle,
    registrarDonacionDesdeDetalle,
    cambiarPaginaDonantes
} from '../modules/donantes/index.js';

import {
    abrirModalDonacion,
    guardarDonacion,
    confirmarEliminarDonacion,
    filtrarTablaDonaciones,
    restablecerFiltrosDonaciones,
    imprimirRecibo,
    cambiarPaginaDonaciones
} from '../modules/donaciones/index.js';

import {
    renderizarTablaAlertas,
    cambiarSubTabAlertas,
    renderizarTablaRecordatorios,
    alEnviarWhatsApp,
    poblarSelectDonantesRecordatorio,
    abrirModalProgramarRecordatorio,
    guardarRecordatorio,
    cambiarEstadoRecordatorio,
    confirmarEliminarRecordatorio,
    mostrarModalResumenInicio,
    cerrarModalResumenInicio,
    cambiarTabResumen,
    renderizarHistorialNotificacionesResumen,
    limpiarHistorialNotificacionesDesdeUI,
    irAAlertasDesdeResumen,
    irACumpleanosDesdeResumen,
    irADonantesDesdeResumen
} from '../modules/retencion/index.js';

import {
    ejecutarVerificacionSegundoPlano,
    obtenerDonantesFlaggedProximaDonacion
} from '../services/backgroundCheckService.js';

import {
    renderizarModuloCumpleanos
} from '../modules/cumpleanos/index.js';

import {
    renderizarModuloSeguimiento,
    renderizarTablaSeguimientoDonaron,
    renderizarTablaOcasionales,
    alCambiarAnioSeguimiento,
    alCambiarMesSeguimiento,
    alCambiarTipoPeriodoSeguimiento,
    cambiarFiltroVistaSeguimiento,
    cambiarSubTabSeguimiento,
    exportarInformeSeguimiento,
    exportarInformeTrimestral
} from '../modules/seguimiento/index.js';

import {
    cargarDestinaciones,
    renderizarDestinaciones,
    agregarDestinacion,
    eliminarDestinacion
} from '../modules/destinaciones/index.js';

import {
    cargarYRenderizarUsuarios,
    filtrarTablaUsuarios,
    abrirModalNuevoUsuario,
    guardarUsuario,
    abrirModalCambiarRol,
    confirmarCambiarRol,
    abrirModalCambiarPassword,
    confirmarCambiarPassword,
    alternarEstadoUsuario,
    togglePasswordVisibility,
    toggleVisibilidadPasswordUsuario
} from '../modules/usuarios/index.js';

import {
    cargarYRenderizarAuditoria,
    filtrarTablaAuditoria,
    verDetalleAuditoria,
    cambiarPaginaAuditoria
} from '../modules/auditoria/index.js';

import {
    exportarExcel,
    descargarPlantillaImportacion,
    descargarPlantillaDonaciones,
    descargarPlantillaCSV,
    procesarImportacionArchivo,
    cerrarModalReporteErrores,
    descargarReporteErroresTXT,
    abrirReporteEnNuevaVentana,
    filtrarErroresReporte
} from '../modules/importacion/index.js';

import {
    abrirCentroTutoriales,
    cerrarCentroTutoriales,
    iniciarRecorridoCompleto,
    iniciarTutorialSeccion,
    iniciarTutorialActual,
    pausarTutorial,
    reanudarTutorial,
    salirTutorial,
    manejarEscapeTutorial
} from '../modules/tutorial/index.js';

let eventosGlobalesRegistrados = false;
let resizeListenerRegistrado = false;

function debounce(fn, espera = 200) {
    let temporizador;
    return (...args) => {
        clearTimeout(temporizador);
        temporizador = setTimeout(() => fn(...args), espera);
    };
}

function manejarKeydownGlobal(e) {
    if (e.key === 'Escape') {
        if (manejarEscapeTutorial()) return;
        cerrarModalReporteErrores();
        cerrarNotificacion();
        cerrarModalResumenInicio();
        toggleSidebar(false);
    }
}

function manejarOnlineGlobal() {
    if (typeof document !== 'undefined') {
        const statusEl = document.getElementById('status-db');
        if (statusEl) {
            statusEl.innerText = 'Sistema en línea';
            statusEl.classList.remove('text-rose-700');
            statusEl.classList.add('text-emerald-700');
            if (statusEl.previousElementSibling) {
                statusEl.previousElementSibling.classList.remove('bg-rose-500');
                statusEl.previousElementSibling.classList.add('bg-emerald-500');
            }
        }
    }
    cargarDatosSupabase();
}

function manejarOfflineGlobal() {
    if (typeof document !== 'undefined') {
        const statusEl = document.getElementById('status-db');
        if (statusEl) {
            statusEl.innerText = 'Sin Conexión';
            statusEl.classList.remove('text-emerald-700');
            statusEl.classList.add('text-rose-700');
            if (statusEl.previousElementSibling) {
                statusEl.previousElementSibling.classList.remove('bg-emerald-500');
                statusEl.previousElementSibling.classList.add('bg-rose-500');
            }
        }
    }
    mostrarNotificacion('alerta', 'Sin Conexión', 'Se ha perdido la conexión a Internet. Verifica tu red antes de guardar o modificar registros.');
}

export function manejarResizeGraficos() {
    if (store.chartRecaudacionInstance) store.chartRecaudacionInstance.resize();
    if (store.chartMediosPagoInstance) store.chartMediosPagoInstance.resize();
}

/**
 * Registra el listener de redimensionado para gráficos de forma idempotente.
 */
export function registrarEventoResizeGraficos() {
    if (typeof window === 'undefined' || resizeListenerRegistrado) return;
    resizeListenerRegistrado = true;
    window.addEventListener('resize', manejarResizeGraficos);
}

/**
 * Registra el atajo de teclado Enter en el campo de contraseña de inicio de sesión.
 */
export function registrarEventoEnterLogin() {
    if (typeof document === 'undefined') return null;
    const inputPwd = document.getElementById('input-password');
    if (inputPwd && inputPwd.dataset.enterInit !== '1') {
        inputPwd.dataset.enterInit = '1';
        inputPwd.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') verificarPassword();
        });
    }
    return inputPwd;
}

/**
 * Registra los listeners globales de teclado (Escape) y conectividad (online/offline) sin duplicarlos.
 */
export function registrarEventosGlobales() {
    if (eventosGlobalesRegistrados) return;
    if (typeof document === 'undefined' && typeof window === 'undefined') return;
    eventosGlobalesRegistrados = true;

    if (typeof document !== 'undefined') {
        document.addEventListener('keydown', manejarKeydownGlobal);
    }
    if (typeof window !== 'undefined') {
        window.addEventListener('online', manejarOnlineGlobal);
        window.addEventListener('offline', manejarOfflineGlobal);
    }
}

/**
 * Expone en window los handlers públicos requeridos por las vistas HTML del CRM.
 */
export function registrarPuenteWindow() {
    if (typeof window === 'undefined') return;

    const filtrarTablaDonantesDebounced = debounce(filtrarTablaDonantes);
    const filtrarTablaDonacionesDebounced = debounce(filtrarTablaDonaciones);
    const renderizarTablaSeguimientoDonaronDebounced = debounce(renderizarTablaSeguimientoDonaron);
    const renderizarTablaOcasionalesDebounced = debounce(renderizarTablaOcasionales);
    const renderizarModuloCumpleanosDebounced = debounce(renderizarModuloCumpleanos);
    const renderizarTablaRecordatoriosDebounced = debounce(renderizarTablaRecordatorios);
    const filtrarTablaUsuariosDebounced = debounce(filtrarTablaUsuarios);
    const filtrarTablaAuditoriaDebounced = debounce(filtrarTablaAuditoria);

    Object.assign(window, {
        // Interacción y Navegación
        get currentView() { return getCurrentView(); },
        setCurrentView,
        renderView,
        cambiarTab,
        toggleSidebar,
        togglePasswordVisibility,
        verificarPassword,
        cerrarSesion,
        cambiarMonedaGlobal,

        // Modales y Notificaciones
        abrirModalDonante,
        abrirModalDonacion,
        abrirModalConfigDB,
        cerrarModalConfigDB,
        cerrarModal,
        mostrarNotificacion,
        cerrarNotificacion,
        limpiarTodosLosToasts,
        mostrarErrorConexionDB,
        ocultarErrorConexionDB,
        actualizarIndicadorMockUI,

        // Operaciones CRUD Donantes y Donaciones
        guardarDonante,
        guardarDonacion,
        confirmarEliminarDonante,
        confirmarEliminarDonacion,
        verDetalleDonante,
        actualizarMetricasDetalle,
        editarDonanteDesdeDetalle,
        registrarDonacionDesdeDetalle,

        // Filtros y Renderizado de Tablas
        filtrarTablaDonantes,
        restablecerFiltrosDonantes,
        cambiarPaginaDonantes,
        filtrarTablaDonaciones,
        restablecerFiltrosDonaciones,
        cambiarPaginaDonaciones,
        filtrarTablaDonantesDebounced,
        filtrarTablaDonacionesDebounced,
        renderizarTablaSeguimientoDonaronDebounced,
        renderizarTablaOcasionalesDebounced,
        renderizarModuloCumpleanosDebounced,
        renderizarTablaRecordatoriosDebounced,
        filtrarTablaUsuariosDebounced,
        filtrarTablaAuditoriaDebounced,
        actualizarKPIs,
        renderizarGraficos,
        renderizarTablaAlertas,
        cambiarSubTabAlertas,
        renderizarTablaRecordatorios,
        alEnviarWhatsApp,
        poblarSelectDonantesRecordatorio,
        abrirModalProgramarRecordatorio,
        guardarRecordatorio,
        cambiarEstadoRecordatorio,
        confirmarEliminarRecordatorio,
        mostrarModalResumenInicio,
        cerrarModalResumenInicio,
        cambiarTabResumen,
        renderizarHistorialNotificacionesResumen,
        limpiarHistorialNotificacionesDesdeUI,
        irAAlertasDesdeResumen,
        irACumpleanosDesdeResumen,
        irADonantesDesdeResumen,
        ejecutarVerificacionSegundoPlano,
        obtenerDonantesFlaggedProximaDonacion,
        renderizarTablaOcasionales,
        renderizarModuloCumpleanos,
        renderizarModuloSeguimiento,
        renderizarTablaSeguimientoDonaron,

        // Seguimiento Periódico
        alCambiarAnioSeguimiento,
        alCambiarMesSeguimiento,
        alCambiarTipoPeriodoSeguimiento,
        cambiarFiltroVistaSeguimiento,
        cambiarSubTabSeguimiento,
        actualizarControlesFiltro,

        // Herramientas y Destinaciones
        cargarDestinaciones,
        renderizarDestinaciones,
        agregarDestinacion,
        gestionarBoton,
        ejecutarBotonIdempotente,
        eliminarDestinacion,

        // Importación y Exportación
        procesarImportacionArchivo,
        descargarPlantillaImportacion,
        descargarPlantillaDonaciones,
        descargarPlantillaCSV,
        exportarExcel,
        exportarInformeSeguimiento,
        exportarInformeTrimestral,
        imprimirRecibo,

        // Reporte de Errores
        abrirReporteEnNuevaVentana,
        cerrarModalReporteErrores,
        descargarReporteErroresTXT,
        filtrarErroresReporte,

        // Gestión de Usuarios y Auditoría
        cargarYRenderizarUsuarios,
        filtrarTablaUsuarios,
        abrirModalNuevoUsuario,
        guardarUsuario,
        abrirModalCambiarRol,
        confirmarCambiarRol,
        abrirModalCambiarPassword,
        confirmarCambiarPassword,
        alternarEstadoUsuario,
        cargarYRenderizarAuditoria,
        filtrarTablaAuditoria,
        verDetalleAuditoria,
        cambiarPaginaAuditoria,
        toggleVisibilidadPasswordUsuario,

        // Tutoriales y Guía Interactiva
        abrirCentroTutoriales,
        cerrarCentroTutoriales,
        iniciarRecorridoCompleto,
        iniciarTutorialSeccion,
        iniciarTutorialActual,
        pausarTutorial,
        reanudarTutorial,
        salirTutorial,

        // Utilidades públicas y sincronización
        cargarDatosSupabase,
        obtenerFechaActualLocal,
        esFechaValida,
        esFechaFutura,
        validarEmail,
        validarTelefono,
        clasificarErrorSupabase
    });
}
