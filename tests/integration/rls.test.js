/**
 * Pruebas de integración contra Supabase real para validar políticas RLS y privilegios SQL.
 *
 * Variables de entorno requeridas para ejecutar contra un proyecto de pruebas:
 *   TEST_SUPABASE_URL
 *   TEST_SUPABASE_ANON_KEY
 *   TEST_ADMIN_EMAIL / TEST_ADMIN_PASSWORD
 *   TEST_OPERADOR_EMAIL / TEST_OPERADOR_PASSWORD
 *   TEST_LECTOR_EMAIL / TEST_LECTOR_PASSWORD
 *
 * Si TEST_SUPABASE_URL o TEST_SUPABASE_ANON_KEY no están definidas, la suite se omite limpiamente.
 */
import { describe, it, expect } from 'vitest';
import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.TEST_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.TEST_SUPABASE_ANON_KEY || '';
const TIENE_ENTORNO_INTEGRACION = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const describeIntegration = TIENE_ENTORNO_INTEGRACION ? describe : describe.skip;

function crearClienteAnon() {
    return createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: {
            persistSession: false,
            autoRefreshToken: false
        }
    });
}

describeIntegration('Integración RLS y Seguridad Supabase', () => {
    it('bloquea por completo el acceso anónimo (rol anon) a todas las tablas y vistas del CRM', async () => {
        const anon = crearClienteAnon();

        for (const tabla of [
            'donantes',
            'donaciones',
            'recordatorios_donacion',
            'profiles',
            'auditoria_operaciones',
            'destinaciones',
            'usuarios'
        ]) {
            const { data, error } = await anon.from(tabla).select('id').limit(1);
            expect(Boolean(error) || (Array.isArray(data) && data.length === 0)).toBe(true);
        }
    });

    it('verifica límites RBAC del rol lector (solo lectura, sin escritura ni acceso a auditoría)', async () => {
        const email = process.env.TEST_LECTOR_EMAIL;
        const password = process.env.TEST_LECTOR_PASSWORD;
        if (!email || !password) return;

        const client = crearClienteAnon();
        const { error: authErr } = await client.auth.signInWithPassword({ email, password });
        expect(authErr).toBeNull();

        const { error: readErr } = await client.from('donantes').select('id').limit(1);
        expect(readErr).toBeNull();

        const { error: insertErr } = await client.from('donantes').insert({
            nombre: 'Prueba RLS Lector',
            estado: 'Activo'
        });
        expect(insertErr).toBeTruthy();

        const { data: auditData, error: auditErr } = await client.from('auditoria_operaciones').select('id').limit(1);
        expect(Boolean(auditErr) || (Array.isArray(auditData) && auditData.length === 0)).toBe(true);

        await client.auth.signOut();
    });

    it('verifica límites RBAC del rol operador (permite gestión operativa, impide auditoría y escalamiento en profiles)', async () => {
        const email = process.env.TEST_OPERADOR_EMAIL;
        const password = process.env.TEST_OPERADOR_PASSWORD;
        if (!email || !password) return;

        const client = crearClienteAnon();
        const { data: authData, error: authErr } = await client.auth.signInWithPassword({ email, password });
        expect(authErr).toBeNull();

        const { error: escalamientoErr } = await client
            .from('profiles')
            .update({ rol: 'admin' })
            .eq('id', authData.user.id);
        expect(escalamientoErr).toBeTruthy();

        const { data: auditData, error: auditErr } = await client.from('auditoria_operaciones').select('id').limit(1);
        expect(Boolean(auditErr) || (Array.isArray(auditData) && auditData.length === 0)).toBe(true);

        await client.auth.signOut();
    });

    it('verifica que admin puede consultar perfiles/auditoría visibles pero nunca ver perfiles desarrollador ni modificar auditoría', async () => {
        const email = process.env.TEST_ADMIN_EMAIL;
        const password = process.env.TEST_ADMIN_PASSWORD;
        if (!email || !password) return;

        const client = crearClienteAnon();
        const { error: authErr } = await client.auth.signInWithPassword({ email, password });
        expect(authErr).toBeNull();

        const { data: perfiles, error: perfErr } = await client.from('profiles').select('id, rol');
        expect(perfErr).toBeNull();
        expect((perfiles || []).some((p) => p.rol === 'desarrollador')).toBe(false);

        const { error: auditInsertErr } = await client.from('auditoria_operaciones').insert({
            tabla: 'donantes',
            operacion: 'INSERT'
        });
        expect(auditInsertErr).toBeTruthy();

        await client.auth.signOut();
    });
});
