import './local/guard.js';
import { expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';

export const origin = process.env.TEST_SUPABASE_URL;
export const publicKey = process.env.TEST_SUPABASE_ANON_KEY;
export const roles = ['anon', 'lector', 'inactivo', 'operador', 'admin', 'desarrollador'];
export const clients = {};
export const ids = {};

export function client() {
    return createClient(origin, publicKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

export async function ok(request) {
    const { data, error } = await request;
    expect(error?.code ?? (error ? 'error de transporte' : null)).toBeNull();
    return data;
}

export async function login(role, email, password) {
    const key = 'TEST_' + role.toUpperCase();
    const session = client();
    const { data, error } = await session.auth.signInWithPassword({
        email: email ?? process.env[key + '_EMAIL'], password: password ?? process.env[key + '_PASSWORD']
    });
    expect(error?.status ?? (error ? 'error de Auth' : null)).toBeNull();
    expect(data.user.id).toBe((await ok(session.auth.getUser())).user.id);
    return { session, id: data.user.id };
}

export async function connect() {
    clients.anon = client();
    for (const role of roles.slice(1)) {
        const { session, id } = await login(role);
        clients[role] = session;
        ids[role] = id;
        const profile = await ok(session.from('profiles').select('rol,activo').eq('id', id).single());
        expect(profile).toEqual({ rol: role === 'inactivo' ? 'operador' : role, activo: role !== 'inactivo' });
    }
    expect(new Set(Object.values(ids)).size).toBe(5);
}

export async function denied(request, allowEmpty = false) {
    const { error, data } = await request;
    if (allowEmpty && !error) expect(data).toEqual([]);
    else expect(error?.code).toBe('42501');
}

export async function existing(table, id, reader = clients.admin) {
    const row = await ok(reader.from(table).select('id').eq('id', id).single());
    expect(row.id).toBe(id);
}

export async function insert(table, fields, writer = clients.admin) {
    return ok(writer.from(table).insert(fields).select().single());
}
