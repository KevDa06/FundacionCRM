/**
 * Registro centralizado de eventos globales y puente de comandos en window (FundaciónCRM)
 */
import { getUsuarioActual, getSesionEpoch } from '../services/auth.js';
import { obtenerSignalSesion } from '../services/supabase.js';
import { verificarAcceso } from '../services/vigilanciaSesion.js';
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
import { cerrarModal, cerrarModalActivoPorEscape, manejarFocusTrapModal, observarDialogos } from '../components/modal.js';
import { gestionarBoton, abrirFichaDesdeBoton } from '../utils/ui.js';
import { ejecutarBotonIdempotente } from '../components/ui/button.js';

import {
    getCurrentView,
    setCurrentView,
    renderView,
    cambiarTab,
    toggleSidebar,
    toggleSidebarCollapse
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
    cambiarPaginaDonantes,
    toggleFiltrosAvanzadosDonantes,
    ordenarDonantesPorColumna,
    limpiarBusquedaDonantes
} from '../modules/donantes/index.js';

import {
    abrirModalDonacion,
    guardarDonacion,
    confirmarEliminarDonacion,
    filtrarTablaDonaciones,
    restablecerFiltrosDonaciones,
    imprimirRecibo,
    cambiarPaginaDonaciones,
    toggleFiltrosAvanzadosDonaciones,
    ordenarDonacionesPorColumna,
    limpiarBusquedaDonaciones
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
    const cancelar = () => clearTimeout(temporizador);
    return (...args) => {
        cancelar();
        const signal = obtenerSignalSesion();
        signal.addEventListener('abort', cancelar, { once: true });
        temporizador = setTimeout(() => {
            signal.removeEventListener('abort', cancelar);
            if (!signal.aborted && getUsuarioActual()) fn(...args);
        }, espera);
    };
}

function manejarKeydownGlobal(e) {
    if (e.key === 'Tab') {
        manejarFocusTrapModal(e);
        return;
    }
    if (e.key === 'Escape') {
        document.querySelector?.('#sidebar-nav .show-label')?.classList.remove('show-label');
        if (document.querySelector?.('dialog[open], #account:popover-open')) return;
        if (manejarEscapeTutorial()) return;
        if (document.querySelector?.('#modal-config-db:not(.hidden)')) {
            cerrarModalActivoPorEscape();
            return;
        }
        const modalNotif = typeof document !== 'undefined' ? document.getElementById('modal-notificacion') : null;
        if (modalNotif && !modalNotif.classList.contains('hidden')) {
            cerrarNotificacion();
            return;
        }
        if (document.querySelector?.('#modal-resumen-inicio:not(.hidden)')) {
            cerrarModalResumenInicio();
            return;
        }
        if (cerrarModalActivoPorEscape()) return;
        cerrarModalReporteErrores();
        cerrarModalResumenInicio();
        toggleSidebar(false);
    }
}

async function manejarOnlineGlobal() {
    const epoch = getSesionEpoch();
    if (!getUsuarioActual() || await verificarAcceso(true) === false || epoch !== getSesionEpoch()) return;
    if (typeof document !== 'undefined') {
        const statusEl = document.getElementById('status-db');
        if (statusEl) {
            statusEl.innerText = 'Sistema en línea';
            statusEl.className = 'text-xs font-semibold text-success';
            if (statusEl.previousElementSibling) {
                statusEl.previousElementSibling.className = 'w-2 h-2 rounded-full bg-emerald-700 shrink-0';
            }
        }
    }
    cargarDatosSupabase();
}

function manejarOfflineGlobal() {
    if (!getUsuarioActual()) return;
    if (typeof document !== 'undefined') {
        const statusEl = document.getElementById('status-db');
        if (statusEl) {
            statusEl.innerText = 'Sin conexión';
            statusEl.className = 'text-xs font-semibold text-danger';
            if (statusEl.previousElementSibling) {
                statusEl.previousElementSibling.className = 'w-2 h-2 rounded-full bg-red-700 shrink-0';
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
        observarDialogos();
        document.addEventListener('keydown', manejarKeydownGlobal);
        document.addEventListener('click', event => {
            const boton = event.target.closest?.('button[data-ficha-donante]');
            abrirFichaDesdeBoton(boton, cerrarModalResumenInicio, verDetalleDonante);
        });
    }
    if (typeof window !== 'undefined') {
        window.addEventListener('crm:theme', () => {
            if (document.getElementById('lock-screen')?.classList.contains('hidden')) renderizarGraficos();
        });
        window.matchMedia?.('(min-width: 64rem)')?.addEventListener?.('change', () => toggleSidebar(false));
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
        toggleSidebarCollapse,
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
        toggleFiltrosAvanzadosDonantes,
        ordenarDonantesPorColumna,
        limpiarBusquedaDonantes,
        filtrarTablaDonaciones,
        restablecerFiltrosDonaciones,
        cambiarPaginaDonaciones,
        toggleFiltrosAvanzadosDonaciones,
        ordenarDonacionesPorColumna,
        limpiarBusquedaDonaciones,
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
