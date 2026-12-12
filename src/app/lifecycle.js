/**
 * Ciclo de vida de la aplicación e inicialización de sesión (FundaciónCRM)
 */
import { instalarAsistenteImportacion } from '../modules/importacion/asistente.js';
import {
    supabaseClient,
    isMockActive,
    supabaseInitError,
    verificarConexionSupabase
} from '../services/supabase.js';

import {
    mostrarErrorConexionDB,
    actualizarIndicadorMockUI
} from '../components/dbErrorScreen.js';

import {
    cargarPerfilUsuario,
    setUsuarioActual,
    getSesionEpoch,
    avanzarSesionEpoch,
    getUsuarioActual,
    limpiarUsuarioActual
} from '../services/auth.js';

import { iniciarVigilancia } from '../services/vigilanciaSesion.js';
import { store } from '../state/store.js';
import { STORAGE_KEYS, VISTAS } from '../config/constants.js';
import { mostrarNotificacion } from '../components/toast.js';

import {
    setCurrentView,
    renderView,
    restaurarEstadoSidebarEscritorio
} from '../controllers/navigation.js';

import {
    limpiarDatosSesion,
    mostrarAccesoAutorizado,
    cerrarSesion,
    iniciarControlInactividad,
    registrarCallbackIniciarApp,
    programarTemporizadorResumen,
    hayBloqueoLocal
} from '../controllers/session.js';

import { cargarDatosSupabase } from '../controllers/dataSync.js';
import { actualizarControlesFiltro } from '../modules/dashboard/index.js';
import { mostrarModalResumenInicio } from '../modules/retencion/index.js';
import { iniciarSistemaVerificacionSegundoPlano } from '../services/backgroundCheckService.js';
import { cargarDestinaciones, renderizarDestinaciones } from '../modules/destinaciones/index.js';
import { actualizarUIPerfilUsuario } from '../modules/usuarios/index.js';
import { initImportacionDonaciones } from '../modules/importacion/index.js';

let authListenerSuscrito = false;

function descartarSesion() {
    avanzarSesionEpoch();
    limpiarUsuarioActual();
    limpiarDatosSesion();
}

function vigilarPerfil(epoch, onDespuesDeSincronizar) {
    const perfil = getUsuarioActual();
    if (isMockActive || !perfil) return;
    iniciarVigilancia(perfil, cambio => {
        if (epoch !== getSesionEpoch()) return;
        if (cambio.revocada) {
            void cerrarSesion(false, cambio);
            return;
        }
        descartarSesion();
        if (cambio.reemplazada) return;
        // Un rol distinto invalida también los formularios y consultas del rol anterior.
        const nuevo = { ...perfil, rol: cambio.rol };
        setUsuarioActual(nuevo);
        actualizarUIPerfilUsuario(nuevo);
        mostrarAccesoAutorizado();
        void iniciarApp({ onDespuesDeSincronizar });
    });
}

/**
 * Inicializa los módulos operativos, datos y temporizadores tras autenticar al usuario.
 */
export async function iniciarApp(opciones = {}) {
    const { onDespuesDeSincronizar, epoch = getSesionEpoch() } = opciones;
    const hoy = new Date();
    const filtroAnio = typeof document !== 'undefined' ? document.getElementById('filtro-anio') : null;
    const filtroMes = typeof document !== 'undefined' ? document.getElementById('filtro-mes-select') : null;
    const filtroTrimestre = typeof document !== 'undefined' ? document.getElementById('filtro-trimestre-select') : null;

    if (filtroAnio) filtroAnio.value = hoy.getFullYear();
    if (filtroMes) filtroMes.value = hoy.getMonth() + 1;
    if (filtroTrimestre) filtroTrimestre.value = Math.floor(hoy.getMonth() / 3) + 1;

    iniciarControlInactividad();
    if (epoch !== getSesionEpoch()) return;
    vigilarPerfil(epoch, onDespuesDeSincronizar);
    actualizarControlesFiltro();

    await Promise.all([
        cargarDestinaciones().then(() => {
            if (epoch !== getSesionEpoch() || !getUsuarioActual()) return;
            renderizarDestinaciones();
        }),
        cargarDatosSupabase()
    ]);

    if (epoch !== getSesionEpoch() || !getUsuarioActual()) {
        return;
    }

    // Iniciar sistema de verificación autónoma en segundo plano (chequea donantes cada 3 min y en cambios)
    iniciarSistemaVerificacionSegundoPlano();

    if (typeof onDespuesDeSincronizar === 'function') {
        onDespuesDeSincronizar();
    }

    if (typeof sessionStorage !== 'undefined' && !sessionStorage.getItem(STORAGE_KEYS.RESUMEN_MOSTRADO)) {
        sessionStorage.setItem(STORAGE_KEYS.RESUMEN_MOSTRADO, 'true');
        programarTemporizadorResumen(() => {
            mostrarModalResumenInicio();
        }, 500);
    }
}

/**
 * Ejecuta el flujo de arranque inicial: verifica conexión DB, registra módulo de importación,
 * escucha cambios de Auth y restaura sesión activa si existe.
 */
export async function ejecutarArranqueAplicacion(hooks = {}) {
    const { onAntesDeSesion, onDespuesDeSincronizar } = hooks;

    // 1. Verificación Crítica: Fallo Explícito (Fail-Closed) si Supabase no está configurado en producción
    if (supabaseInitError || !supabaseClient) {
        mostrarErrorConexionDB({
            titulo: supabaseInitError?.message || 'Error de Configuración: Base de datos no inicializada.',
            mensaje: 'No fue posible iniciar la aplicación en entorno de producción debido a la falta de credenciales válidas de Supabase.',
            detalle: supabaseInitError?.details || 'Configura VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY.',
            onReintentar: () => window.location.reload()
        });
        return;
    }

    // 2. Indicadores Visuales de Modo Mock vs Producción
    actualizarIndicadorMockUI(isMockActive);
    restaurarEstadoSidebarEscritorio();

    // 3. Verificación de Conectividad con Servidor
    if (!isMockActive) {
        const checkConn = await verificarConexionSupabase();
        if (!checkConn.ok) {
            mostrarErrorConexionDB({
                titulo: checkConn.error?.message || 'Error de Conexión: No se pudo conectar con el servidor de base de datos.',
                mensaje: 'No se pudo establecer comunicación con el servidor de base de datos en producción.',
                detalle: checkConn.error?.details || 'Error de red o credenciales no autorizadas.',
                onReintentar: () => window.location.reload()
            });
            return;
        }
    }

    instalarAsistenteImportacion(cargarDatosSupabase);

    // 4. Inicializador de módulo de importación
    initImportacionDonaciones({
        supabaseClient,
        getDonantes: () => store.globalDonantes,
        getDonaciones: () => store.globalDonaciones,
        getDestinaciones: () => store.globalDestinaciones,
        mostrarNotificacion,
        cargarDatosSupabase
    });

    const inputPwd = typeof onAntesDeSesion === 'function'
        ? onAntesDeSesion()
        : (typeof document !== 'undefined' ? document.getElementById('input-password') : null);

    if (!authListenerSuscrito) {
        authListenerSuscrito = true;
        supabaseClient.auth.onAuthStateChange((event, session) => {
            const actual = getUsuarioActual();
            if (event === 'SIGNED_OUT' || (actual && session?.user && session.user.id !== actual.id)) {
                descartarSesion();
            }
        });
    }

    const epochArranque = getSesionEpoch();
    try {
        const { data: { session }, error } = await supabaseClient.auth.getSession();
        if (error) throw error;
        if (epochArranque !== getSesionEpoch()) return;

        if (session && session.user && !hayBloqueoLocal()) {
            const perfil = await cargarPerfilUsuario(session.user.id, { epoch: epochArranque, propagarError: true });
            if (epochArranque !== getSesionEpoch()) return;

            if (!perfil || perfil.activo === false) {
                await cerrarSesion(false, { jwt: session.access_token, desactivada: perfil?.activo === false });
                return;
            }
            actualizarUIPerfilUsuario(perfil);
            mostrarAccesoAutorizado();
            setCurrentView(VISTAS.DASHBOARD);
            renderView(VISTAS.DASHBOARD);
            await iniciarApp({ epoch: epochArranque, onDespuesDeSincronizar });
        } else {
            const lockScreen = document.getElementById('lock-screen');
            if (lockScreen) lockScreen.classList.remove('hidden');
            if (inputPwd) document.getElementById('input-documento')?.focus?.();
        }
    } catch (e) {
        if (epochArranque !== getSesionEpoch()) return;
        const aviso = document.getElementById('login-error-msg');
        if (aviso) {
            aviso.textContent = 'No se pudo verificar el acceso. Comprueba la conexión y vuelve a intentarlo.';
            aviso.classList.remove('hidden');
        }
        console.error('Error al verificar sesión inicial:', e);
        const lockScreen = document.getElementById('lock-screen');
        if (lockScreen) lockScreen.classList.remove('hidden');
        if (inputPwd) document.getElementById('input-documento')?.focus?.();
    }
}

/**
 * Conecta el ciclo de vida de sesión y el evento window.onload.
 */
export function registrarCicloDeVida(hooks = {}) {
    const { onAntesDeSesion, onDespuesDeSincronizar } = hooks;
    registrarCallbackIniciarApp(() => iniciarApp({ onDespuesDeSincronizar }));

    if (typeof window !== 'undefined') {
        window.onload = () => ejecutarArranqueAplicacion({ onAntesDeSesion, onDespuesDeSincronizar });
    }
}
