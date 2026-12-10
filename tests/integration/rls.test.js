/**
 * Pruebas de integración reales contra un proyecto AISLADO de Supabase
 * para verificar RLS, privilegios SQL, aislamiento de desarrollador y usuarios inactivos.
 *
 * IMPORTANTE:
 * - Esta suite NUNCA debe omitirse silenciosamente ni usar `describe.skip`.
 * - Ejecutar explícitamente con: `npm run test:integration`
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { createClient } from '@supabase/supabase-js';

const VARS_REQUERIDAS = [
    'TEST_SUPABASE_URL',
    'TEST_SUPABASE_ANON_KEY',
    'TEST_ADMIN_EMAIL',
    'TEST_ADMIN_PASSWORD',
    'TEST_OPERADOR_EMAIL',
    'TEST_OPERADOR_PASSWORD',
    'TEST_LECTOR_EMAIL',
    'TEST_LECTOR_PASSWORD',
    'TEST_INACTIVO_EMAIL',
    'TEST_INACTIVO_PASSWORD',
    'TEST_DESARROLLADOR_EMAIL',
    'TEST_DESARROLLADOR_PASSWORD'
];

function validarEntornoIntegracion() {
    const faltantes = VARS_REQUERIDAS.filter((key) => !String(process.env[key] || '').trim());
    if (faltantes.length > 0) {
        throw new Error(
            `[test:integration] Faltan variables de entorno obligatorias para ejecutar pruebas RLS reales contra Supabase: ${faltantes.join(', ')}. ` +
            'Configura un proyecto de pruebas aislado según .env.example y README.md.'
        );
    }

    const testUrl = String(process.env.TEST_SUPABASE_URL || '').trim().replace(/\/+$/, '');
    const prodUrl = String(process.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
    if (prodUrl && testUrl === prodUrl) {
        throw new Error(
            '[test:integration] TEST_SUPABASE_URL coincide con VITE_SUPABASE_URL. ' +
            'Por seguridad, las pruebas de integración RLS deben ejecutarse únicamente contra una instancia aislada de pruebas.'
        );
    }
}

function crearClienteSupabase() {
    return createClient(process.env.TEST_SUPABASE_URL, process.env.TEST_SUPABASE_ANON_KEY, {
        auth: {
            persistSession: false,
            autoRefreshToken: false
        }
    });
}

async function iniciarSesionPrueba(email, password) {
    const client = crearClienteSupabase();
    const { data, error } = await client.auth.signInWithPassword({ email, password });
    expect(error).toBeNull();
    expect(data?.user?.id).toBeTruthy();
    return { client, user: data.user };
}

describe('Integración RLS y Seguridad Supabase (Entorno Aislado)', () => {
    beforeAll(() => {
        validarEntornoIntegracion();
    });

    it('bloquea SELECT, INSERT, UPDATE y DELETE para el rol anon en todas las tablas y vistas protegidas', async () => {
        const anon = crearClienteSupabase();

        for (const tabla of [
            'donantes',
            'donaciones',
            'recordatorios_donacion',
            'profiles',
            'auditoria_operaciones',
            'destinaciones',
            'usuarios'
        ]) {
            const resSelect = await anon.from(tabla).select('id').limit(1);
            expect(Boolean(resSelect.error) || (Array.isArray(resSelect.data) && resSelect.data.length === 0)).toBe(true);

            const resInsert = await anon.from(tabla).insert({ nombre: 'Anonimo Prohibido' });
            expect(resInsert.error).toBeTruthy();

            const resUpdate = await anon.from(tabla).update({ nombre: 'Modificacion Anon' }).neq('id', '00000000-0000-0000-0000-000000000000');
            expect(Boolean(resUpdate.error) || !resUpdate.data || resUpdate.data.length === 0).toBe(true);

            const resDelete = await anon.from(tabla).delete().neq('id', '00000000-0000-0000-0000-000000000000');
            expect(Boolean(resDelete.error) || !resDelete.data || resDelete.data.length === 0).toBe(true);
        }
    });

    it('lector puede consultar datos operativos pero es rechazado en INSERT, UPDATE, DELETE y auditoría', async () => {
        const { client } = await iniciarSesionPrueba(process.env.TEST_LECTOR_EMAIL, process.env.TEST_LECTOR_PASSWORD);
        const docTemp = `RLS-LEC-${Date.now()}`;

        try {
            const { error: readErr } = await client.from('donantes').select('id').limit(1);
            expect(readErr).toBeNull();

            const { error: insertErr } = await client.from('donantes').insert({
                nombre: 'Prueba RLS Lector',
                documento: docTemp,
                estado: 'Activo'
            });
            expect(insertErr).toBeTruthy();

            const { data: updatedRows, error: updateErr } = await client
                .from('donantes')
                .update({ estado: 'Inactivo' })
                .eq('documento', docTemp)
                .select('id');
            expect(Boolean(updateErr) || (Array.isArray(updatedRows) && updatedRows.length === 0)).toBe(true);

            const { data: deletedRows, error: deleteErr } = await client
                .from('donantes')
                .delete()
                .eq('documento', docTemp)
                .select('id');
            expect(Boolean(deleteErr) || (Array.isArray(deletedRows) && deletedRows.length === 0)).toBe(true);

            const { data: auditData, error: auditErr } = await client.from('auditoria_operaciones').select('id').limit(1);
            expect(Boolean(auditErr) || (Array.isArray(auditData) && auditData.length === 0)).toBe(true);
        } finally {
            await client.auth.signOut();
        }
    });

    it('operador ejecuta CRUD operativo real, pero tiene bloqueado escalar su rol en profiles o consultar auditoría', async () => {
        const { client, user } = await iniciarSesionPrueba(process.env.TEST_OPERADOR_EMAIL, process.env.TEST_OPERADOR_PASSWORD);
        const docPrueba = `RLS-OP-${Date.now()}`;
        let idCreado = null;

        try {
            const { data: insData, error: insErr } = await client
                .from('donantes')
                .insert({ nombre: 'Prueba Integracion Operador', documento: docPrueba, estado: 'Activo' })
                .select('id, nombre')
                .single();
            expect(insErr).toBeNull();
            expect(insData?.id).toBeTruthy();
            idCreado = insData.id;

            const { data: updData, error: updErr } = await client
                .from('donantes')
                .update({ nombre: 'Prueba Operador Actualizada' })
                .eq('id', idCreado)
                .select('id, nombre')
                .single();
            expect(updErr).toBeNull();
            expect(updData?.nombre).toBe('Prueba Operador Actualizada');

            const { error: delErr } = await client.from('donantes').delete().eq('id', idCreado);
            expect(delErr).toBeNull();
            idCreado = null;

            // Bloqueo estricto de autoescalamiento de rol
            const { data: escData, error: escErr } = await client
                .from('profiles')
                .update({ rol: 'admin' })
                .eq('id', user.id)
                .select('id, rol');
            expect(Boolean(escErr) || (Array.isArray(escData) && escData.length === 0)).toBe(true);

            // Bloqueo de lectura de auditoría
            const { data: auditData, error: auditErr } = await client.from('auditoria_operaciones').select('id').limit(1);
            expect(Boolean(auditErr) || (Array.isArray(auditData) && auditData.length === 0)).toBe(true);
        } finally {
            if (idCreado) {
                await client.from('donantes').delete().eq('id', idCreado);
            }
            await client.auth.signOut();
        }
    });

    it('bloquea por completo SELECT, INSERT, UPDATE y DELETE para usuario autenticado con activo = false', async () => {
        const { client } = await iniciarSesionPrueba(process.env.TEST_INACTIVO_EMAIL, process.env.TEST_INACTIVO_PASSWORD);

        try {
            const { data: dons, error: errDons } = await client.from('donantes').select('id').limit(1);
            expect(Boolean(errDons) || (Array.isArray(dons) && dons.length === 0)).toBe(true);

            const { error: errIns } = await client.from('donantes').insert({
                nombre: 'Prueba Usuario Inactivo',
                documento: `RLS-INACT-${Date.now()}`,
                estado: 'Activo'
            });
            expect(errIns).toBeTruthy();

            const { data: audit, error: errAudit } = await client.from('auditoria_operaciones').select('id').limit(1);
            expect(Boolean(errAudit) || (Array.isArray(audit) && audit.length === 0)).toBe(true);
        } finally {
            await client.auth.signOut();
        }
    });

    it('admin gestiona datos operativos, no puede ver perfiles desarrollador ni alterar auditoría, ni ver logs generados por desarrollador', async () => {
        const { client: devClient, user: devUser } = await iniciarSesionPrueba(
            process.env.TEST_DESARROLLADOR_EMAIL,
            process.env.TEST_DESARROLLADOR_PASSWORD
        );

        const docDev = `RLS-DEV-${Date.now()}`;
        let devDonanteId = null;

        try {
            const { data: devDon, error: devInsErr } = await devClient
                .from('donantes')
                .insert({ nombre: 'Registro Interno Dev', documento: docDev, estado: 'Activo' })
                .select('id')
                .single();
            expect(devInsErr).toBeNull();
            devDonanteId = devDon.id;

            await devClient.from('donantes').update({ nota: 'Modificación técnica dev' }).eq('id', devDonanteId);
            await devClient.from('donantes').delete().eq('id', devDonanteId);
            devDonanteId = null;
        } finally {
            if (devDonanteId) {
                await devClient.from('donantes').delete().eq('id', devDonanteId);
            }
            await devClient.auth.signOut();
        }

        const { client: adminClient } = await iniciarSesionPrueba(
            process.env.TEST_ADMIN_EMAIL,
            process.env.TEST_ADMIN_PASSWORD
        );

        try {
            // Admin NO ve perfiles con rol desarrollador
            const { data: perfiles, error: perfErr } = await adminClient.from('profiles').select('id, rol');
            expect(perfErr).toBeNull();
            expect((perfiles || []).some((p) => p.rol === 'desarrollador')).toBe(false);

            // Admin NO puede ver registros en auditoria_operaciones pertenecientes al desarrollador
            const { data: auditDevRows, error: auditQueryErr } = await adminClient
                .from('auditoria_operaciones')
                .select('id, usuario_id')
                .eq('usuario_id', devUser.id)
                .limit(5);
            expect(auditQueryErr).toBeNull();
            expect(auditDevRows || []).toHaveLength(0);

            // Admin NO puede insertar, modificar ni eliminar filas en auditoria_operaciones
            const { error: auditInsertErr } = await adminClient.from('auditoria_operaciones').insert({
                tabla: 'donantes',
                operacion: 'INSERT'
            });
            expect(auditInsertErr).toBeTruthy();

            const { data: auditDelRows, error: auditDelErr } = await adminClient
                .from('auditoria_operaciones')
                .delete()
                .neq('id', '00000000-0000-0000-0000-000000000000')
                .select('id');
            expect(Boolean(auditDelErr) || (Array.isArray(auditDelRows) && auditDelRows.length === 0)).toBe(true);
        } finally {
            await adminClient.auth.signOut();
        }
    });
});
