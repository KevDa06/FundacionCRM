import { supabaseClient } from './supabase.js';

/**
 * Servicio para gestión de la tabla independiente 'recordatorios_donacion'.
 * Incluye relación con 'donantes(nombre, documento, telefono, correo)'.
 */

const COLUMNAS_RECORDATORIOS = 'id, donante_id, fecha_recordatorio, estado_recordatorio, monto_recordatorio, nota_recordatorio, created_at, updated_at';
const COLUMNAS_RECORDATORIOS_CON_DONANTE = `${COLUMNAS_RECORDATORIOS}, donantes(nombre, documento, telefono, correo)`;
const TAMANO_LOTE_DEFAULT = 1000;

// 1. Obtener todos los recordatorios con los datos del donante asociado
export const obtenerRecordatorios = async ({ desde, hasta, orden = 'fecha_recordatorio', ascendente = true, incluirDonante = true } = {}) => {
    const aplicarPaginacion = (query) => {
        if (Number.isInteger(desde) && Number.isInteger(hasta) && desde >= 0 && hasta >= desde) {
            return query.range(desde, hasta);
        }
        return query;
    };

    if (!incluirDonante) {
        return aplicarPaginacion(supabaseClient.from('recordatorios_donacion')
            .select(COLUMNAS_RECORDATORIOS).order(orden, { ascending: ascendente }).order('id', { ascending: true }));
    }
    try {
        // Intentar primero select explícito con relación a donantes
        const queryRelacion = aplicarPaginacion(
            supabaseClient
                .from('recordatorios_donacion')
                .select(COLUMNAS_RECORDATORIOS_CON_DONANTE)
                .order(orden, { ascending: ascendente })
                .order('id', { ascending: true })
        );
        const resConRelacion = await queryRelacion;

        if (!resConRelacion.error && Array.isArray(resConRelacion.data)) {
            return resConRelacion;
        }

        // Si falló por falta de clave foránea en schema cache (código PGRST200) u otro error de join,
        // realizar consulta directa garantizada a la tabla con columnas explícitas
        console.warn('Consulta con relación a donantes falló o devolvió error. Reintentando consulta directa:', resConRelacion.error);
        const resDirecta = await aplicarPaginacion(
            supabaseClient
                .from('recordatorios_donacion')
                .select(COLUMNAS_RECORDATORIOS)
                .order(orden, { ascending: ascendente })
                .order('id', { ascending: true })
        );

        return resDirecta;
    } catch (e) {
        console.error('Excepción al obtener recordatorios:', e);
        return await aplicarPaginacion(
            supabaseClient
                .from('recordatorios_donacion')
                .select(COLUMNAS_RECORDATORIOS)
                .order(orden, { ascending: ascendente })
                .order('id', { ascending: true })
        );
    }
};

export async function listarTodos({ batchSize = TAMANO_LOTE_DEFAULT, orden = 'fecha_recordatorio', ascendente = true, incluirDonante = true } = {}) {
    const tamano = Number.isInteger(batchSize) && batchSize > 0 ? batchSize : TAMANO_LOTE_DEFAULT;
    const todos = [];
    let desde = 0;

    while (true) {
        const hasta = desde + tamano - 1;
        const { data, error } = await obtenerRecordatorios({ desde, hasta, orden, ascendente, incluirDonante });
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

// Alias para compatibilidad
export const listar = (opciones = {}) => obtenerRecordatorios(opciones);

// 2. Crear un nuevo recordatorio
export const crearRecordatorio = async (payload) => {
    const data = Array.isArray(payload) ? payload : [payload];
    try {
        // Seleccionar columnas explícitas para no depender de la relación en el schema cache de PostgREST
        const res = await supabaseClient
            .from('recordatorios_donacion')
            .insert(data)
            .select(COLUMNAS_RECORDATORIOS);

        return res;
    } catch (e) {
        console.error('Error en crearRecordatorio:', e);
        return { data: null, error: e };
    }
};

// Alias para compatibilidad
export const insertar = (payload) => crearRecordatorio(payload);

// 3. Actualizar campos de un recordatorio
export const actualizarRecordatorio = (id, payload) => {
    const payloadConFecha = {
        ...payload,
        updated_at: new Date().toISOString()
    };
    return supabaseClient
        .from('recordatorios_donacion')
        .update(payloadConFecha)
        .eq('id', id).select('id').single();
};

// Alias para compatibilidad
export const actualizar = (id, payload) => actualizarRecordatorio(id, payload);

// 4. Actualizar únicamente el estado del recordatorio ('Pendiente', 'Mensaje enviado', 'Gestionado')
export const actualizarEstadoRecordatorio = (id, nuevoEstado) => {
    return supabaseClient
        .from('recordatorios_donacion')
        .update({
            estado_recordatorio: nuevoEstado,
            updated_at: new Date().toISOString()
        })
        .eq('id', id).select('id').single();
};

// 5. Eliminar un recordatorio por su ID
export const eliminarRecordatorio = (id) => {
    return supabaseClient
        .from('recordatorios_donacion')
        .delete()
        .eq('id', id).select('id').single();
};

// Alias para compatibilidad
export const eliminar = (id) => eliminarRecordatorio(id);
