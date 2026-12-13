import { consultarRpcVigente } from '../../services/seguimientoRegistros.js';
import { isMockActive } from '../../services/supabase.js';
import { getSesionEpoch, permiteDescargarInforme } from '../../services/auth.js';

export async function recopilarPaginas(consultar, { limite = 500, vigente = () => true } = {}) {
    const resultado = [];
    for (;;) {
        if (!vigente()) throw new Error('La sesión cambió durante la exportación.');
        const { filas, total } = await consultar(resultado.length, limite);
        if (!vigente()) throw new Error('La sesión cambió durante la exportación.');
        if (!filas.length && resultado.length < total) throw new Error('No se pudieron obtener todos los registros del informe.');
        resultado.push(...filas);
        if (resultado.length >= total) return resultado;
    }
}

const trabajos = new Map();

export function cancelarDescargasEnCurso() {
    for (const cancelar of trabajos.values()) cancelar();
}

async function prepararArchivo(formato, hojas) {
    const worker = new Worker(new URL('../archivosWorker.js', import.meta.url), { type: 'module' });
    try {
        return await new Promise((resolve, reject) => {
            trabajos.set(worker, () => reject(new Error('La sesión cambió durante la descarga.')));
            worker.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.resultado);
            worker.onerror = () => reject(new Error('El generador del informe no pudo iniciarse.'));
            worker.postMessage({ operacion: 'exportar', formato, hojas });
        });
    } finally {
        trabajos.delete(worker);
        worker.terminate();
    }
}

function prepararHoja({ nombre, filas, columnas, agrupar }) {
    const datos = filas.map(r => ({
        fila: Object.fromEntries(columnas.map(({ titulo, valor }) => [titulo, valor(r)])),
        grupo: ['COP', 'USD', 'EUR'].includes(r.moneda_aporte) ? r.moneda_aporte : 'Otros'
    }));
    if (agrupar) datos.sort((a, b) => a.grupo.localeCompare(b.grupo));
    return { nombre, datos, agrupar, columnas: columnas.map(({ titulo, ancho }) => ({ titulo, ancho })) };
}

export async function descargarInforme({ nombre, formato, columnas, leerFilas, leerHojas, agruparPorMoneda = false }) {
    const epoch = getSesionEpoch();
    const vigente = () => epoch === getSesionEpoch();
    if (!await permiteDescargarInforme(epoch)) throw new Error('La sesión no permite exportar informes.');
    const hojas = leerHojas
        ? await leerHojas(vigente)
        : [{ filas: await leerFilas(vigente), columnas, agrupar: agruparPorMoneda }];
    if (!vigente()) throw new Error('La sesión cambió durante la descarga.');
    const cantidad = hojas.reduce((maximo, hoja) => Math.max(maximo, hoja.filas.length), 0);
    if (!cantidad) throw new Error('No hay registros para exportar.');
    const blob = await prepararArchivo(formato, hojas.map(prepararHoja));
    if (!await permiteDescargarInforme(epoch)) throw new Error('La sesión ya no permite descargar.');
    if (!isMockActive) await consultarRpcVigente('registrar_exportacion_crm', { p_formato: formato, p_cantidad: cantidad });
    const url = URL.createObjectURL(blob);
    const enlace = document.createElement('a');
    enlace.href = url;
    enlace.download = nombre + '.' + formato;
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
