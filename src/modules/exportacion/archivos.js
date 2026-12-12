import { consultarRpcVigente } from '../../services/seguimientoRegistros.js';
import { isMockActive } from '../../services/supabase.js';
import { getSesionEpoch, permiteDescargarInforme } from '../../services/auth.js';

export async function recopilarPaginas(consultar, { limite = 500, vigente = () => true } = {}) {
    const resultado = [];
    for (let offset = 0; ; offset += limite) {
        if (!vigente()) throw new Error('La sesión cambió durante la exportación.');
        const { filas, total } = await consultar(offset, limite);
        resultado.push(...filas);
        if (filas.length < limite || resultado.length >= total) return resultado;
    }
}

const trabajos = new Map();

export function cancelarDescargasEnCurso() {
    for (const cancelar of trabajos.values()) cancelar();
}

async function prepararArchivo(formato, columnas, datos, agrupar) {
    const worker = new Worker(new URL('../archivosWorker.js', import.meta.url), { type: 'module' });
    try {
        return await new Promise((resolve, reject) => {
            trabajos.set(worker, () => reject(new Error('La sesión cambió durante la descarga.')));
            worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.resultado);
            worker.onerror = () => reject(new Error('El generador del informe no pudo iniciarse.'));
            worker.postMessage({ operacion: 'exportar', formato, columnas, datos, agrupar });
        });
    } finally {
        trabajos.delete(worker);
        worker.terminate();
    }
}

export async function descargarInforme({ nombre, formato, columnas, leerFilas, agruparPorMoneda = false }) {
    const epoch = getSesionEpoch();
    if (!await permiteDescargarInforme(epoch)) throw new Error('La sesión no permite exportar informes.');
    const filas = await leerFilas(() => epoch === getSesionEpoch());
    if (epoch !== getSesionEpoch()) throw new Error('La sesión cambió durante la descarga.');
    if (!filas.length) throw new Error('No hay registros para exportar.');
    const datos = filas.map(r => ({
        fila: Object.fromEntries(columnas.map(({ titulo, valor }) => [titulo, valor(r)])),
        grupo: ['COP', 'USD', 'EUR'].includes(r.moneda_aporte) ? r.moneda_aporte : 'Otros'
    }));
    if (agruparPorMoneda) datos.sort((a, b) => a.grupo.localeCompare(b.grupo));
    const metadatos = columnas.map(({ titulo, ancho }) => ({ titulo, ancho }));
    const blob = await prepararArchivo(formato, metadatos, datos, agruparPorMoneda);
    if (!await permiteDescargarInforme(epoch)) throw new Error('La sesión ya no permite descargar.');
    if (!isMockActive) await consultarRpcVigente('registrar_exportacion_crm', { p_formato: formato, p_cantidad: filas.length });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre + '.' + formato;
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
