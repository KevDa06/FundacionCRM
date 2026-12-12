import { supabaseClient } from './supabase.js';
import { clasificarErrorSupabase } from '../utils/supabaseErrors.js';

export async function listar({ desde, hasta } = {}) {
    try {
        let query = supabaseClient
            .from('destinaciones')
            .select('id, nombre')
            .order('nombre', { ascending: true });

        if (Number.isInteger(desde) && Number.isInteger(hasta) && desde >= 0 && hasta >= desde) {
            query = query.range(desde, hasta);
        }

        const { data, error } = await query;

        return { data: data || [], error: error ? clasificarErrorSupabase(error) : null };
    } catch (error) {
        return { data: [], error: clasificarErrorSupabase(error) };
    }
}

export async function crear(nombre) {
    const limpio = typeof nombre === 'string' ? nombre.trim() : String(nombre ?? '').trim();
    if (!limpio) {
        return { data: null, error: { titulo: 'Nombre requerido', mensaje: 'El nombre de la destinación no puede estar vacío.' } };
    }
    if (limpio.length > 100) {
        return { data: null, error: { titulo: 'Longitud excedida', mensaje: 'El nombre de la destinación no puede superar los 100 caracteres.' } };
    }
    try {
        const { data, error } = await supabaseClient
            .from('destinaciones')
            .insert({ nombre: limpio })
            .select('id, nombre')
            .single();

        return { data, error: error ? clasificarErrorSupabase(error) : null };
    } catch (error) {
        return { data: null, error: clasificarErrorSupabase(error) };
    }
}

export async function eliminar(id) {
    try {
        const { error } = await supabaseClient
            .from('destinaciones')
            .delete()
            .eq('id', id).select('id').single();

        return { error: error ? clasificarErrorSupabase(error) : null };
    } catch (error) {
        return { error: clasificarErrorSupabase(error) };
    }
}
