/**
 * Controlador de Sincronización de Datos y Métricas Globales (FundaciónCRM)
 * Coordina la obtención de registros remotos, mapeo relacional en memoria y refresco de estado.
 */
import { getSesionEpoch } from '../services/auth.js';
import { store } from '../state/store.js';
import { STORAGE_KEYS } from '../config/constants.js';
import { supabaseInitError, isMockActive } from '../services/supabase.js';
import * as donantesService from '../services/donantesService.js';
import * as donacionesService from '../services/donacionesService.js';
import * as recordatoriosService from '../services/recordatoriosService.js';
import { mostrarErrorConexionDB, actualizarIndicadorMockUI } from '../components/dbErrorScreen.js';
import { mostrarNotificacion } from '../components/toast.js';
import { setSkeletonKPIs } from '../components/ui/helpers.js';
import { clasificarErrorSupabase } from '../utils/supabaseErrors.js';
import { ejecutarVerificacionSegundoPlano } from '../services/backgroundCheckService.js';

// Módulos para actualización de UI
import { actualizarNuevosDonantes } from '../modules/dashboard/nuevosDonantes.js';
import { actualizarKPIs, renderizarGraficos } from '../modules/dashboard/index.js';
import { renderizarTablaDonantes } from '../modules/donantes/index.js';
import { renderizarTablaDonaciones, poblarSelectDonantes } from '../modules/donaciones/index.js';
import { renderizarModuloSeguimiento, renderizarTablaOcasionales } from '../modules/seguimiento/index.js';
import { renderizarModuloCumpleanos } from '../modules/cumpleanos/index.js';
import { cambiarSubTabAlertas } from '../modules/retencion/index.js';
import { getSubTabAlertasActiva } from './navigation.js';

/**
 * Carga todos los datos maestros desde Supabase o el Mock Client local
 */
export async function cargarDatosSupabase() {
    const sesion = getSesionEpoch();
    setSkeletonKPIs(true);
    try {
        if (supabaseInitError) {
            mostrarErrorConexionDB({
                titulo: supabaseInitError.message,
                mensaje: 'La aplicación no puede sincronizar datos porque no se detectó una conexión válida con Supabase en producción.',
                detalle: supabaseInitError.details,
                onReintentar: () => window.location.reload()
            });
            return;
        }

        actualizarIndicadorMockUI(isMockActive);

        const statusEl = typeof document !== 'undefined' ? document.getElementById('status-db') : null;
        if (!isMockActive && statusEl) {
            statusEl.innerText = 'Sincronizando...';
        }

        const [resDonantes, resDonaciones, resRecordatorios] = await Promise.all([
            donantesService.listarTodos(),
            donacionesService.listarTodos(),
            recordatoriosService.listarTodos({ incluirDonante: false })
        ]);

        if (sesion !== getSesionEpoch()) return;
        const { data: donantes, error: errDonantes } = resDonantes || {};
        if (errDonantes) throw errDonantes;
        const { data: donaciones, error: errDonaciones } = resDonaciones || {};
        if (errDonaciones) throw errDonaciones;
        store.globalDonantes = donantes || [];
        store.totalDonantesBD = store.globalDonantes.length;
        store.globalDonaciones = donaciones || [];
        store.totalDonacionesBD = store.globalDonaciones.length;

        const { data: recordatorios, error: errRecordatorios } = resRecordatorios || {};
        if (errRecordatorios) {
            console.warn('Advertencia al cargar recordatorios:', errRecordatorios);
            store.globalRecordatorios = [];
        } else {
            const donantesPorId = new Map();
            for (const don of store.globalDonantes || []) {
                if (don && don.id !== null && don.id !== undefined) {
                    donantesPorId.set(String(don.id).toLowerCase(), don);
                }
            }

            // Asegurar que cada recordatorio tenga vinculada la información de donantes en memoria
            store.globalRecordatorios = (recordatorios || []).map(r => {
                if (!r.donantes && r.donante_id) {
                    const d = donantesPorId.get(String(r.donante_id).toLowerCase());
                    if (d) {
                        return {
                            ...r,
                            donantes: {
                                nombre: d.nombre,
                                documento: d.documento,
                                telefono: d.telefono,
                                correo: d.correo
                            }
                        };
                    }
                }
                return r;
            });
        }

        actualizarIndicadorMockUI(isMockActive);

        // Ejecutar verificación en segundo plano para marcar donantes y alertar al Centro de Notificaciones
        ejecutarVerificacionSegundoPlano({ notificarToast: false });

        if (typeof document !== 'undefined') {
            actualizarKPIs();
            actualizarNuevosDonantes();
            renderizarGraficos();
            poblarSelectDonantes();

            const tabDonantes = document.getElementById('tab-donantes');
            const tabDonaciones = document.getElementById('tab-donaciones');
            const tabSeguimiento = document.getElementById('tab-seguimiento');
            const tabCumpleanos = document.getElementById('tab-cumpleanos');
            const tabAlertas = document.getElementById('tab-alertas');

            if (tabDonantes && !tabDonantes.classList.contains('hidden')) await renderizarTablaDonantes();
            if (sesion !== getSesionEpoch()) return;
            if (tabDonaciones && !tabDonaciones.classList.contains('hidden')) await renderizarTablaDonaciones();
            if (sesion !== getSesionEpoch()) return;
            if (tabSeguimiento && !tabSeguimiento.classList.contains('hidden')) renderizarModuloSeguimiento();
            if (tabCumpleanos && !tabCumpleanos.classList.contains('hidden')) renderizarModuloCumpleanos();
            if (tabAlertas && !tabAlertas.classList.contains('hidden')) {
                const subtabActual = store.subTabAlertasActiva || localStorage.getItem(STORAGE_KEYS.SUBTAB_RETENCION) || getSubTabAlertasActiva() || 'alertas';
                cambiarSubTabAlertas(subtabActual);
            }
        }
    } catch (err) {
        if (sesion !== getSesionEpoch()) return;
        console.error('Error al sincronizar Supabase:', err);
        const statusEl = typeof document !== 'undefined' ? document.getElementById('status-db') : null;
        if (statusEl) {
            statusEl.innerText = 'Error de conexión';
            statusEl.className = 'text-xs font-semibold text-danger';
            if (statusEl.previousElementSibling) {
                statusEl.previousElementSibling.className = 'w-2 h-2 rounded-full bg-red-700 shrink-0';
            }
        }
        const infoError = clasificarErrorSupabase(err);
        mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
    } finally {
        if (sesion === getSesionEpoch()) setSkeletonKPIs(false);
    }
}

/**
 * Cambia la moneda activa del sistema y regenera cálculos monetarios
 */
export async function cambiarMonedaGlobal() {
    const epoch = getSesionEpoch();
    const sel = document.getElementById('selector-moneda');
    if (sel) {
        store.monedaActual = sel.value;
    }
    actualizarKPIs();
    renderizarGraficos();
    await renderizarTablaDonaciones();
    if (epoch !== getSesionEpoch()) return;
    renderizarModuloSeguimiento();
    renderizarTablaOcasionales();
}
