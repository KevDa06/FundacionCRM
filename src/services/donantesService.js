import { getSesionEpoch } from './auth.js';
import { supabaseClient } from './supabase.js';
import { normalizarVinculaciones } from '../utils/vinculaciones.js';
import { filtrarDonantes, ordenarDonantes } from '../utils/filtros.js';

const COLUMNAS_PERMITIDAS_DONANTES = [
    'id',
    'nombre',
    'documento',
    'tipo',
    'fecha_nac',
    'telefono',
    'correo',
    'periodicidad',
    'estado',
    'vinculaciones',
    'nota',
    'fecha_registro',
    'created_at'
];

export function sanearDatosDonante(item) {
    if (!item || typeof item !== 'object') return item;
    const saneado = {};
    for (const col of COLUMNAS_PERMITIDAS_DONANTES) {
        if (item[col] !== undefined) saneado[col] = item[col];
    }

    // Regla crucial para PostgreSQL: los documentos vacíos DEBEN ser null, NUNCA string vacío '',
    // ya que en SQL dos strings vacíos violan la restricción UNIQUE, mientras que múltiples NULL son permitidos.
    if (saneado.documento !== undefined) {
        const docStr = saneado.documento !== null ? String(saneado.documento).trim() : '';
        saneado.documento = docStr === '' ? null : docStr;
    }

    if (saneado.nombre !== undefined) {
        const nomStr = saneado.nombre !== null ? String(saneado.nombre).trim() : '';
        saneado.nombre = nomStr === '' ? 'Sin registrar' : nomStr;
    }

    if (saneado.telefono !== undefined && saneado.telefono !== null) {
        saneado.telefono = String(saneado.telefono).trim();
    }

    if (saneado.correo !== undefined && saneado.correo !== null) {
        saneado.correo = String(saneado.correo).trim();
    }

    if (saneado.vinculaciones !== undefined) {
        saneado.vinculaciones = normalizarVinculaciones(saneado.vinculaciones);
    }

    return saneado;
}

const COLUMNAS_SELECT_DONANTES = 'id, nombre, documento, tipo, fecha_nac, telefono, correo, periodicidad, estado, vinculaciones, nota, fecha_registro, created_at, updated_at';
const TAMANO_LOTE_DEFAULT = 1000;

export const listar = ({ desde, hasta, orden = 'nombre', ascendente = true } = {}) => {
    let query = supabaseClient
        .from('donantes')
        .select(COLUMNAS_SELECT_DONANTES)
        .order(orden, { ascending: ascendente })
        .order('id', { ascending: true });

    if (Number.isInteger(desde) && Number.isInteger(hasta) && desde >= 0 && hasta >= desde) {
        query = query.range(desde, hasta);
    }

    return query;
};

export async function listarTodos({ batchSize = TAMANO_LOTE_DEFAULT, orden = 'nombre', ascendente = true } = {}) {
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

function aplicarOrdenDonantesQuery(query, orden = 'nombre_asc') {
    const modo = String(orden || 'nombre_asc').trim();
    if (modo === 'nombre_desc') {
        return query.order('nombre', { ascending: false }).order('id', { ascending: true });
    }
    if (modo === 'creacion_desc') {
        return query.order('created_at', { ascending: false, nullsFirst: false }).order('id', { ascending: true });
    }
    if (modo === 'creacion_asc') {
        return query.order('created_at', { ascending: true, nullsFirst: false }).order('id', { ascending: true });
    }
    if (modo === 'actualizacion_desc') {
        return query.order('updated_at', { ascending: false, nullsFirst: false }).order('id', { ascending: true });
    }
    return query.order('nombre', { ascending: true }).order('id', { ascending: true });
}

function esErrorRpcNoDisponible(error) {
    if (!error) return false;
    const code = String(error.code || '').toUpperCase();
    const msg = String(error.message || '').toLowerCase();
    return code === 'PGRST202' || code === '42883' || msg.includes('could not find the function') || msg.includes('does not exist');
}

export async function listarPaginado({
    pagina = 1,
    porPagina = 25,
    termino = '',
    vinculacion = '',
    tipo = '',
    periodicidad = '',
    estado = '',
    orden = 'nombre_asc'
} = {}) {
    const tamano = Number.isInteger(porPagina) && porPagina > 0 ? porPagina : 25;
    const paginaNum = Number.isFinite(Number(pagina)) ? Math.trunc(Number(pagina)) : 1;
    const paginaSegura = Math.max(1, paginaNum);
    const desde = (paginaSegura - 1) * tamano;
    const hasta = desde + tamano - 1;

    const terminoLimpio = String(termino || '').trim();
    const vincLimpia = String(vinculacion || '').trim();
    const tipoLimpio = String(tipo || '').trim();
    const periLimpia = String(periodicidad || '').trim();
    const estadoLimpio = String(estado || '').trim();
    const ordenLimpio = String(orden || 'nombre_asc').trim();

    const soportaConsultaDirecta =
        terminoLimpio === '' &&
        estadoLimpio !== 'incompletos' &&
        periLimpia !== 'proximas3dias' &&
        ['', 'padrino', 'beneficiario', 'ambos', 'sin_clasificacion'].includes(vincLimpia);

    if (soportaConsultaDirecta) {
        let query = supabaseClient
            .from('donantes')
            .select(COLUMNAS_SELECT_DONANTES, { count: 'exact' });

        if (tipoLimpio) query = query.eq('tipo', tipoLimpio);
        if (periLimpia) query = query.eq('periodicidad', periLimpia);
        if (estadoLimpio) query = query.eq('estado', estadoLimpio);

        if (vincLimpia === 'padrino') {
            query = query.contains('vinculaciones', ['Padrino']);
        } else if (vincLimpia === 'beneficiario') {
            query = query.contains('vinculaciones', ['Beneficiario']);
        } else if (vincLimpia === 'ambos') {
            query = query.contains('vinculaciones', ['Padrino', 'Beneficiario']);
        } else if (vincLimpia === 'sin_clasificacion') {
            query = query.or('vinculaciones.is.null,vinculaciones.eq.{}');
        }

        query = aplicarOrdenDonantesQuery(query, ordenLimpio).range(desde, hasta);
        const { data, count, error } = await query;
        if (error) {
            return { data: [], count: 0, error };
        }
        const rows = Array.isArray(data) ? data : [];
        const totalCount = Number.isFinite(Number(count)) ? Number(count) : rows.length;
        return { data: rows, count: totalCount, error: null };
    }

    if (typeof supabaseClient.rpc === 'function' && periLimpia !== 'proximas3dias') {
        const rpcParams = {
            p_termino: terminoLimpio || null,
            p_vinculacion: vincLimpia || null,
            p_tipo: tipoLimpio || null,
            p_periodicidad: periLimpia || null,
            p_estado: estadoLimpio || null,
            p_orden: ordenLimpio || 'nombre_asc',
            p_desde: desde,
            p_hasta: hasta
        };
        const { data, error } = await supabaseClient.rpc('buscar_donantes_paginados', rpcParams);

        if (!error && Array.isArray(data)) {
            let totalCount = data.length > 0 && Number.isFinite(Number(data[0].total_count))
                ? Number(data[0].total_count)
                : 0;

            if (data.length === 0 && paginaSegura > 1) {
                const { data: probe } = await supabaseClient.rpc('buscar_donantes_paginados', {
                    ...rpcParams,
                    p_desde: 0,
                    p_hasta: 0
                });
                if (Array.isArray(probe) && probe.length > 0 && Number.isFinite(Number(probe[0].total_count))) {
                    totalCount = Number(probe[0].total_count);
                }
            }

            const rows = data.map(({ total_count: _tc, ...rest }) => rest);
            return { data: rows, count: totalCount, error: null };
        }

        if (error && !esErrorRpcNoDisponible(error)) {
            return { data: [], count: 0, error };
        }
    }

    // Fallback seguro si el entorno remoto aún no aplica la migración de RPCs
    const { data: todos, error } = await listarTodos();
    if (error) {
        return { data: [], count: 0, error };
    }
    const filtrados = ordenarDonantes(
        filtrarDonantes(todos, {
            termino: terminoLimpio,
            vinculacion: vincLimpia,
            tipo: tipoLimpio,
            periodicidad: periLimpia,
            estado: estadoLimpio
        }),
        ordenLimpio
    );
    return {
        data: filtrados.slice(desde, hasta + 1),
        count: filtrados.length,
        error: null
    };
}

export async function listarFiltradosCompletos(criterios = {}, orden = 'nombre_asc', batchSize = TAMANO_LOTE_DEFAULT) {
    const tamano = Number.isInteger(batchSize) && batchSize > 0 ? batchSize : TAMANO_LOTE_DEFAULT;
    const acumulados = [];
    let pagina = 1;
    let total = 0;

    while (true) {
        const res = await listarPaginado({
            ...criterios,
            orden,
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

export const insertar = async (payload) => {
    const epoch = getSesionEpoch();
    const esArray = Array.isArray(payload);
    const datosSaneados = esArray ? payload.map(sanearDatosDonante) : sanearDatosDonante(payload);

    if (!esArray) {
        return supabaseClient.from('donantes').insert(datosSaneados).select(COLUMNAS_SELECT_DONANTES);
    }

    if (datosSaneados.length === 0) {
        return { data: [], error: null };
    }

    // Intento 1: Inserción en lote directo
    const resBatch = await supabaseClient.from('donantes').insert(datosSaneados).select(COLUMNAS_SELECT_DONANTES);
    if (!resBatch.error) {
        return resBatch;
    }

    const errorMsg = String(resBatch.error?.message || resBatch.error?.details || '').toLowerCase();
    const esDuplicado = resBatch.error?.code === '23505' || errorMsg.includes('unique') || errorMsg.includes('duplicate');

    // Si el fallo fue por clave única duplicada, procesar individualmente para que los válidos no se pierdan
    if (esDuplicado) {
        const insertados = [];
        const omitidosDuplicados = [];
        const fallidos = [];

        for (const item of datosSaneados) {
            if (epoch !== getSesionEpoch()) return resBatch;
            try {
                const resIndividual = await supabaseClient.from('donantes').insert(item).select(COLUMNAS_SELECT_DONANTES);
                if (!resIndividual.error && resIndividual.data) {
                    const registro = Array.isArray(resIndividual.data) ? resIndividual.data[0] : resIndividual.data;
                    if (registro) insertados.push(registro);
                } else if (resIndividual.error) {
                    const indMsg = String(resIndividual.error.message || resIndividual.error.details || '').toLowerCase();
                    if (resIndividual.error.code === '23505' || indMsg.includes('unique') || indMsg.includes('duplicate')) {
                        omitidosDuplicados.push({ item, motivo: 'Documento ya existente en la base de datos' });
                    } else {
                        fallidos.push({
                            item,
                            error: resIndividual.error,
                            motivo: resIndividual.error.message || 'Error al insertar donante'
                        });
                    }
                }
            } catch (errInd) {
                fallidos.push({
                    item,
                    error: errInd,
                    motivo: errInd?.message || 'Excepción al insertar donante'
                });
            }
        }

        return {
            data: insertados,
            error: insertados.length === 0 ? (fallidos[0]?.error || resBatch.error) : null,
            duplicadosOmitidos: omitidosDuplicados,
            fallidos
        };
    }

    return {
        ...resBatch,
        duplicadosOmitidos: [],
        fallidos: datosSaneados.map(item => ({
            item,
            error: resBatch.error,
            motivo: resBatch.error?.message || 'Error al insertar lote de donantes'
        }))
    };
};

export const actualizar = (id, payload) => {
    const saneado = sanearDatosDonante(payload);
    return supabaseClient.from('donantes').update(saneado).eq('id', id).select('id').single();
};

export const eliminar = (id) => supabaseClient.from('donantes').delete().eq('id', id).select('id').single();

export const buscarPorDocumento = (documento) => {
    const docTrim = String(documento || '').trim();
    if (!docTrim) {
        // Si el documento está vacío, no consultar para no coincidir con todos ni causar falsos duplicados
        return Promise.resolve({ data: [], error: null });
    }
    const docEscapado = docTrim.replace(/[%_\\]/g, '\\$&');
    return supabaseClient.from('donantes').select('id, documento, nombre').ilike('documento', docEscapado);
};

export const actualizarSiVigente = (id, fechaVersion, payload) => supabaseClient.from('donantes')
    .update(sanearDatosDonante(payload)).eq('id', id).eq('updated_at', fechaVersion).select('id');
