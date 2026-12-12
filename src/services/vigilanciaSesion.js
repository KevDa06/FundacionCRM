import { supabaseClient } from './supabase.js';
import { ROLES } from '../config/constants.js';

const INTERVALO = 10000;
const PLAZO = 4000;
let vigilancia = null;

// Un error de transporte, una respuesta incompleta o un JWT en renovación
// no demuestran que se haya revocado el acceso.
async function consultar(usuario, signal) {
    const { data, error } = await supabaseClient.auth.getSession();
    if (error || signal.aborted) return;
    const sesion = data.session;
    if (!sesion || sesion.user.id !== usuario.id) return { reemplazada: true };
    const resultado = await supabaseClient.rpc('current_user_role').abortSignal(signal);
    if (resultado.error || resultado.status !== 200) return;
    if (resultado.data === null) return { revocada: true, jwt: sesion.access_token };
    if (Object.values(ROLES).includes(resultado.data)) return { rol: resultado.data };
}

function cubrirDatos(cubrir) {
    document.body.classList.toggle('verificando-acceso', cubrir);
}

export function detenerVigilancia() {
    vigilancia?.detener();
    vigilancia = null;
}

// Compartir la solicitud en curso y agrupar ráfagas de navegación.
// Las salidas de datos siempre exigen una comprobación de servidor.
export function verificarAcceso(ahora = false) {
    return vigilancia?.verificar(ahora);
}

// Una descarga no puede basarse en una consulta iniciada antes del clic.
export function verificarSalida() {
    return vigilancia?.salida();
}

export function iniciarVigilancia(usuario, alCambiar) {
    detenerVigilancia();
    let timer;
    let pendiente;
    let control;
    let inicio = Date.now();

    function cancelar() {
        clearTimeout(timer);
        control?.abort();
        pendiente = null;
    }

    async function ejecutar(signal) {
        const cancelada = new Promise(resolve => {
            signal.addEventListener('abort', () => resolve(), { once: true });
        });
        const resultado = await Promise.race([consultar(usuario, signal), cancelada]).catch(() => undefined);
        if (signal.aborted) return false;
        clearTimeout(timer);
        if (resultado && (resultado.revocada || resultado.reemplazada || resultado.rol !== usuario.rol)) {
            detenerVigilancia();
            alCambiar(resultado);
            return false;
        }
        cubrirDatos(!resultado);
        pendiente = null;
        timer = setTimeout(revisar, Math.max(0, inicio + INTERVALO - Date.now()));
        return Boolean(resultado);
    }

    function verificar(ahora) {
        if (document.hidden) return false;
        if (pendiente) return pendiente;
        if (!ahora && Date.now() - inicio < 1500) return false;
        cancelar();
        inicio = Date.now();
        control = new AbortController();
        // Acotar también la espera de getSession() durante una renovación.
        timer = setTimeout(() => {
            cancelar();
            cubrirDatos(true);
            timer = setTimeout(revisar, INTERVALO - PLAZO);
        }, PLAZO);
        pendiente = ejecutar(control.signal);
        return pendiente;
    }

    function revisar() { verificar(true); }
    function suspender() {
        cancelar();
        cubrirDatos(true);
    }
    function sinConexion() {
        suspender();
        if (!document.hidden) timer = setTimeout(revisar, INTERVALO);
    }
    function visibilidad() {
        if (document.hidden) suspender();
        else revisar();
    }

    const eventos = [
        [document, 'visibilitychange', visibilidad],
        [window, 'focus', revisar],
        [window, 'pagehide', suspender],
        [window, 'pageshow', revisar],
        [window, 'offline', sinConexion]
    ];
    vigilancia = {
        verificar,
        async salida() {
            if (pendiente && !await pendiente) return false;
            if (vigilancia?.verificar !== verificar) return false;
            return verificar(true);
        },
        detener() {
            cancelar();
            for (const [destino, evento, fn] of eventos) destino.removeEventListener(evento, fn);
            cubrirDatos(false);
        }
    };
    for (const [destino, evento, fn] of eventos) destino.addEventListener(evento, fn);
    if (document.hidden) suspender();
    else timer = setTimeout(revisar, INTERVALO);
}
