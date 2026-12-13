import { supabaseClient } from './supabase.js';
import { filtrarDonaciones, ordenarDonaciones } from '../utils/filtros.js';

const COLUMNAS_PERMITIDAS_DONACIONES = [
    'id',
    'donante_id',
    'monto',
    'moneda_aporte',
    'fecha',
    'medio',
    'comprobante',
    'destinacion',
    'nota',
    'created_at'
];

function sanearDatosDonacion(item) {
    if (!item || typeof item !== 'object') return item;
    const saneado = {};
    for (const col of COLUMNAS_PERMITIDAS_DONACIONES) {
        if (item[col] !== undefined) saneado[col] = item[col];
    }
    return saneado;
}

const COLUMNAS_SELECT_DONACIONES = 'id, donante_id, monto, moneda_aporte, fecha, medio, comprobante, destinacion, nota, created_at, updated_at';
const COLUMNAS_SELECT_DONACIONES_CON_DONANTE = `${COLUMNAS_SELECT_DONACIONES}, donantes(id, nombre, documento, correo, vinculaciones)`;
const TAMANO_LOTE_DEFAULT = 1000;

export const listar = ({ desde, hasta, orden = 'fecha', ascendente = false } = {}) => {
    let query = supabaseClient
        .from('donaciones')
        .select(COLUMNAS_SELECT_DONACIONES)
        .order(orden, { ascending: ascendente })
        .order('created_at', { ascending: ascendente })
        .order('id', { ascending: true });

    if (Number.isInteger(desde) && Number.isInteger(hasta) && desde >= 0 && hasta >= desde) {
        query = query.range(desde, hasta);
    }

    return query;
};

export async function listarTodos({ batchSize = TAMANO_LOTE_DEFAULT, orden = 'fecha', ascendente = false } = {}) {
    const tamano = Number.isInteger(batchSize) && batchSize > 0 ? batchSize : TAMANO_LOTE_DEFAULT;
    const todos = [];
    let desde = 0;

    while (true) {
        const hasta = desde + tamano - 1;
        const { data, error } = await listar({ desde, hasta, orden, ascendente });
        if (error) {
            return { data: todos, error };
        }
        const lote = Array.isArray(data) ? data : [];
        todos.push(...lote);
        if (lote.length < tamano) {
            break;
        }
        desde += tamano;
    }

    return { data: todos, error: null };
}

function obtenerRangoMesISO(mes) {
    const match = String(mes || '').trim().match(/^(\d{4})-(\d{2})$/);
    if (!match) return { inicio: '', fin: '' };
    const anio = parseInt(match[1], 10);
    const mesNum = parseInt(match[2], 10);
    if (!Number.isFinite(anio) || !Number.isFinite(mesNum) || mesNum < 1 || mesNum > 12) {
        return { inicio: '', fin: '' };
    }
    const ultimoDia = new Date(anio, mesNum, 0).getDate();
    return {
        inicio: `${match[1]}-${match[2]}-01`,
        fin: `${match[1]}-${match[2]}-${String(ultimoDia).padStart(2, '0')}`
    };
}

function esErrorRpcNoDisponible(error) {
    if (!error) return false;
    const code = String(error.code || '').toUpperCase();
    const msg = String(error.message || '').toLowerCase();
    return code === 'PGRST202' || code === '42883' || msg.includes('could not find the function') || msg.includes('does not exist');
}

function hidratarRowRpcDonacion(item) {
    const {
        total_count: _tc,
        donante_nombre,
        donante_documento,
        donante_vinculaciones,
        ...rest
    } = item || {};

    if (!rest.donantes && rest.donante_id && (donante_nombre !== undefined || donante_documento !== undefined)) {
        rest.donantes = {
            id: rest.donante_id,
            nombre: donante_nombre || '',
            documento: donante_documento || null,
            vinculaciones: Array.isArray(donante_vinculaciones) ? donante_vinculaciones : []
        };
    }

    return rest;
}

async function cargarDonantesBasicosEnLotes() {
    const todos = [];
    let desde = 0;
    while (true) {
        const hasta = desde + TAMANO_LOTE_DEFAULT - 1;
        const { data, error } = await supabaseClient
            .from('donantes')
            .select('id, nombre, documento, correo, vinculaciones')
            .order('id', { ascending: true })
            .range(desde, hasta);
        if (error) return todos;
        const lote = Array.isArray(data) ? data : [];
        todos.push(...lote);
        if (lote.length < TAMANO_LOTE_DEFAULT) break;
        desde += TAMANO_LOTE_DEFAULT;
    }
    return todos;
}

export async function listarPaginado({
    pagina = 1,
    porPagina = 25,
    termino = '',
    destinacion = '',
    vinculacion = '',
    medio = '',
    moneda = '',
    mes = '',
    fechaDesde = '',
    fechaHasta = '',
    orden = 'fecha_desc',
    tasasCambio = { COP: 1, USD: 4000, EUR: 4400 },
    donantesMemoria = null
} = {}) {
    const tamano = Number.isInteger(porPagina) && porPagina > 0 ? porPagina : 25;
    const paginaNum = Number.isFinite(Number(pagina)) ? Math.trunc(Number(pagina)) : 1;
    const paginaSegura = Math.max(1, paginaNum);
    const desde = (paginaSegura - 1) * tamano;
    const hasta = desde + tamano - 1;

    const terminoLimpio = String(termino || '').trim();
    const destLimpia = String(destinacion || '').trim();
    const vincLimpia = String(vinculacion || '').trim();
    const medioLimpio = String(medio || '').trim();
    const monedaLimpia = String(moneda || '').trim().toUpperCase();
    const mesLimpio = String(mes || '').trim();
    const fechaDesdeLimpia = String(fechaDesde || '').trim();
    const fechaHastaLimpia = String(fechaHasta || '').trim();
    const ordenLimpio = String(orden || 'fecha_desc').trim();

    const soportaConsultaDirecta =
        terminoLimpio === '' &&
        vincLimpia === '' &&
        destLimpia !== 'incompletas' &&
        ['fecha_desc', 'fecha_asc'].includes(ordenLimpio);

    if (soportaConsultaDirecta) {
        const rangoMes = obtenerRangoMesISO(mesLimpio);
        let limiteDesde = fechaDesdeLimpia || rangoMes.inicio;
        if (fechaDesdeLimpia && rangoMes.inicio) {
            limiteDesde = fechaDesdeLimpia > rangoMes.inicio ? fechaDesdeLimpia : rangoMes.inicio;
        }
        let limiteHasta = fechaHastaLimpia || rangoMes.fin;
        if (fechaHastaLimpia && rangoMes.fin) {
            limiteHasta = fechaHastaLimpia < rangoMes.fin ? fechaHastaLimpia : rangoMes.fin;
        }

        const construirConsultaDirecta = (columnas) => {
            let q = supabaseClient
                .from('donaciones')
                .select(columnas, { count: 'exact' });

            if (destLimpia) q = q.eq('destinacion', destLimpia);
            if (medioLimpio) {
                const medioEsc = medioLimpio.replace(/[%_\\]/g, '\\$&');
                q = q.ilike('medio', medioEsc);
            }
            if (monedaLimpia) q = q.eq('moneda_aporte', monedaLimpia);
            if (limiteDesde) q = q.gte('fecha', limiteDesde);
            if (limiteHasta) q = q.lte('fecha', limiteHasta);

            const ascendente = ordenLimpio === 'fecha_asc';
            return q
                .order('fecha', { ascending: ascendente, nullsFirst: false })
                .order('created_at', { ascending: ascendente, nullsFirst: false })
                .order('id', { ascending: true })
                .range(desde, hasta);
        };

        let { data, count, error } = await construirConsultaDirecta(COLUMNAS_SELECT_DONACIONES_CON_DONANTE);
        if (error && String(error.code || '').toUpperCase() === 'PGRST200') {
            const retry = await construirConsultaDirecta(COLUMNAS_SELECT_DONACIONES);
            data = retry.data;
            count = retry.count;
            error = retry.error;
        }

        if (error) {
            return { data: [], count: 0, error };
        }
        const rows = Array.isArray(data) ? data : [];
        const totalCount = Number.isFinite(Number(count)) ? Number(count) : rows.length;
        return { data: rows, count: totalCount, error: null };
    }

    if (typeof supabaseClient.rpc === 'function') {
        const rpcParams = {
            p_termino: terminoLimpio || null,
            p_destinacion: destLimpia || null,
            p_vinculacion: vincLimpia || null,
            p_medio: medioLimpio || null,
            p_moneda: monedaLimpia || null,
            p_mes: mesLimpio || null,
            p_fecha_desde: fechaDesdeLimpia || null,
            p_fecha_hasta: fechaHastaLimpia || null,
            p_orden: ordenLimpio || 'fecha_desc',
            p_tasa_usd: Number(tasasCambio?.USD) || 4000,
            p_tasa_eur: Number(tasasCambio?.EUR) || 4400,
            p_desde: desde,
            p_hasta: hasta
        };
        const { data, error } = await supabaseClient.rpc('buscar_donaciones_paginadas', rpcParams);

        if (!error && Array.isArray(data)) {
            let totalCount = data.length > 0 && Number.isFinite(Number(data[0].total_count))
                ? Number(data[0].total_count)
                : 0;

            if (data.length === 0 && paginaSegura > 1) {
                const { data: probe } = await supabaseClient.rpc('buscar_donaciones_paginadas', {
                    ...rpcParams,
                    p_desde: 0,
                    p_hasta: 0
                });
                if (Array.isArray(probe) && probe.length > 0 && Number.isFinite(Number(probe[0].total_count))) {
                    totalCount = Number(probe[0].total_count);
                }
            }

            return {
                data: data.map(hidratarRowRpcDonacion),
                count: totalCount,
                error: null
            };
        }

        if (error && !esErrorRpcNoDisponible(error)) {
            return { data: [], count: 0, error };
        }
    }

    const { data: todos, error } = await listarTodos();
    if (error) {
        return { data: [], count: 0, error };
    }
    const listaDonantes = Array.isArray(donantesMemoria) && donantesMemoria.length > 0
        ? donantesMemoria
        : await cargarDonantesBasicosEnLotes();

    const filtrados = ordenarDonaciones(
        filtrarDonaciones(todos, listaDonantes, {
            termino: terminoLimpio,
            destinacion: destLimpia,
            vinculacion: vincLimpia,
            medio: medioLimpio,
            moneda: monedaLimpia,
            mes: mesLimpio,
            fechaDesde: fechaDesdeLimpia,
            fechaHasta: fechaHastaLimpia
        }),
        listaDonantes,
        ordenLimpio,
        tasasCambio
    );

    return {
        data: filtrados.slice(desde, hasta + 1),
        count: filtrados.length,
        error: null
    };
}

export async function listarFiltradosCompletos(
    criterios = {},
    orden = 'fecha_desc',
    tasasCambio = { COP: 1, USD: 4000, EUR: 4400 },
    donantesMemoria = null,
    batchSize = TAMANO_LOTE_DEFAULT
) {
    const tamano = Number.isInteger(batchSize) && batchSize > 0 ? batchSize : TAMANO_LOTE_DEFAULT;
    const acumulados = [];
    let pagina = 1;
    let total = 0;

    while (true) {
        const res = await listarPaginado({
            ...criterios,
            orden,
            tasasCambio,
            donantesMemoria,
            pagina,
            porPagina: tamano
        });
        if (res.error) {
            return { data: acumulados, count: total || acumulados.length, error: res.error };
        }
        total = Number.isFinite(Number(res.count)) ? Number(res.count) : total;
        const lote = Array.isArray(res.data) ? res.data : [];
        acumulados.push(...lote);
        if (lote.length < tamano || (total > 0 && acumulados.length >= total)) {
            break;
        }
        pagina += 1;
    }

    return { data: acumulados, count: total || acumulados.length, error: null };
}

export const insertar = (payload) => {
    const datosSaneados = Array.isArray(payload) ? payload.map(sanearDatosDonacion) : sanearDatosDonacion(payload);
    return supabaseClient.from('donaciones').insert(datosSaneados);
};

export const actualizar = (id, payload) => {
    const saneado = sanearDatosDonacion(payload);
    return supabaseClient.from('donaciones').update(saneado).eq('id', id).select('id').single();
};

export const eliminar = (id) => supabaseClient.from('donaciones').delete().eq('id', id).select('id').single();

// Historial individual y fuentes de informes, con proyección según las columnas elegidas.
export async function listarAportesInforme({
    id, fechaDesde, fechaHasta, moneda, destinacion, medio, orden = 'recientes',
    offset = 0, limite = 20, notas = false, incluirDonante = false, incluirComprobante = true
} = {}) {
    const columnas = ['id', 'donante_id', 'fecha', 'monto', 'moneda_aporte', 'medio', 'destinacion'];
    if (incluirComprobante) columnas.push('comprobante');
    if (notas) columnas.push('nota');
    if (incluirDonante) columnas.push('donantes(nombre,vinculaciones)');
    const query = supabaseClient.from('donaciones').select(columnas.join(','), { count: 'exact' });
    if (id) query.eq('donante_id', id);
    if (fechaDesde) query.gte('fecha', fechaDesde);
    if (fechaHasta) query.lte('fecha', fechaHasta);
    if (moneda) query.eq('moneda_aporte', moneda);
    if (destinacion) query.eq('destinacion', destinacion);
    if (medio) query.eq('medio', medio);

    const campo = orden === 'monto' ? 'monto' : 'fecha';
    query.order(campo, { ascending: orden === 'antiguos', nullsFirst: false }).order('id', { ascending: false });
    const { data, error, count } = await query.range(offset, offset + limite - 1);
    if (error) throw error;
    return { filas: data || [], total: count ?? data?.length ?? 0 };
}
