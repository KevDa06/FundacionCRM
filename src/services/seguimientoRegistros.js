import { getSesionEpoch } from './auth.js';
import { isMockActive, supabaseClient } from './supabase.js';
import { store } from '../state/store.js';
import { fechaActualColombia } from '../utils/dates.js';

export async function consultarRpcVigente(nombre, parametros) {
    const sesion = getSesionEpoch();
    const { data, error } = await supabaseClient.rpc(nombre, parametros);
    if (sesion !== getSesionEpoch()) throw new Error('La sesión cambió durante la consulta.');
    if (error) throw error;
    return data;
}

const registro = d => d.fecha_registro || (d.created_at && fechaActualColombia(new Date(d.created_at)));
const enRango = (fecha, desde, hasta) => fecha && fecha >= desde && fecha <= hasta;

export function resumirAportes(filas) {
    let primera = null;
    let ultima = null;
    const totales = {};
    for (const { fecha, monto, moneda_aporte: moneda } of filas) {
        if (fecha && (!primera || fecha < primera)) primera = fecha;
        if (fecha && (!ultima || fecha > ultima)) ultima = fecha;
        totales[moneda] = (totales[moneda] || 0) + Number(monto);
    }
    return { cantidad: filas.length, primera, ultima, totales };
}

export async function consultarResumenRegistros(p) {
    if (!isMockActive) {
        return consultarRpcVigente('resumen_nuevos_donantes', {
            p_desde: p.desde, p_hasta: p.hasta, p_anterior_desde: p.anteriorDesde,
            p_anterior_hasta: p.anteriorHasta, p_serie_desde: p.serieDesde, p_serie_hasta: p.hasta,
            p_actual_corte: p.comparableHasta, p_anterior_corte: p.anteriorCorte
        });
    }
    const idsConAportes = new Set(store.globalDonaciones.map(d => d.donante_id));
    const fechas = store.globalDonantes.map(d => ({ id: d.id, fecha: registro(d) }));
    const contar = (desde, hasta) => fechas.filter(d => enRango(d.fecha, desde, hasta)).length;
    const serie = {};
    for (const d of fechas.filter(d => enRango(d.fecha, p.serieDesde, p.hasta))) {
        const mes = d.fecha.slice(0, 7) + '-01';
        serie[mes] = (serie[mes] || 0) + 1;
    }
    return {
        actual: contar(p.desde, p.hasta), anterior: contar(p.anteriorDesde, p.anteriorHasta),
        actual_comparable: contar(p.desde, p.comparableHasta),
        anterior_comparable: contar(p.anteriorDesde, p.anteriorCorte),
        con_aportes: fechas.filter(d => enRango(d.fecha, p.desde, p.hasta) && idsConAportes.has(d.id)).length,
        serie
    };
}

export async function listarRegistros({ desde, hasta, busqueda = '', aportes = '', tipo = '', estado = '',
    vinculo = '', periodicidad = '', orden = '', offset = 0, limite = 20 }) {
    if (!isMockActive) {
        return consultarRpcVigente('listar_nuevos_donantes', {
            p_desde: desde, p_hasta: hasta, p_busqueda: busqueda, p_aportes: aportes, p_tipo: tipo,
            p_estado: estado, p_vinculo: vinculo, p_periodicidad: periodicidad, p_orden: orden,
            p_offset: offset, p_limite: limite
        });
    }
    const porPersona = Map.groupBy(store.globalDonaciones, d => d.donante_id);
    const filas = store.globalDonantes.map(d => ({ ...d, fecha_registro: registro(d) })).filter(d =>
        enRango(d.fecha_registro, desde, hasta) &&
        (!busqueda || d.nombre?.toLowerCase().includes(busqueda.toLowerCase())) &&
        (!aportes || (aportes === 'con') === porPersona.has(d.id)) &&
        (!tipo || d.tipo === tipo) && (!estado || d.estado === estado) &&
        (!vinculo || d.vinculaciones?.includes(vinculo)) && (!periodicidad || d.periodicidad === periodicidad));
    filas.sort((a, b) => {
        const porFecha = b.fecha_registro.localeCompare(a.fecha_registro);
        const desempate = porFecha || String(b.id).localeCompare(String(a.id));
        if (orden === 'nombre') return (a.nombre || '').localeCompare(b.nombre || '') || desempate;
        if (orden === 'antiguos') return -porFecha || desempate;
        return desempate;
    });
    return { total: filas.length, filas: filas.slice(offset, offset + limite).map(d =>
        ({ ...d, ...resumirAportes(porPersona.get(d.id) || []) })) };
}
