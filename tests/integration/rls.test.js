/**
 * Pruebas de integración reales contra un proyecto AISLADO de Supabase
 * para verificar RLS, privilegios SQL, aislamiento de desarrollador y usuarios inactivos.
 *
 * IMPORTANTE:
 * - Esta suite NUNCA debe omitirse silenciosamente ni usar `describe.skip`.
 * - El orquestador local ejecuta `npm run test:integration`.
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { clients, connect, denied, existing, ids, insert, login, ok, roles } from './fixtures.js';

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
            'Ejecuta node tests/integration/local/run.js desde la raíz.'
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


const records = {};
const payloads = {};
const edits = {
    donantes: { nombre: 'Fixture editado' },
    donaciones: { monto: 12 },
    recordatorios_donacion: { nota_recordatorio: 'Cambio' },
    destinaciones: { nombre: 'Destino editado' }
};
const operational = Object.keys(edits);

async function seed() {
    const people = [];
    for (const [i, vinculaciones] of [['Padrino'], ['Beneficiario'], ['dual', 'Padrino']].entries()) {
        people.push(await insert('donantes', {
            nombre: 'Sintético ' + i, documento: 'FIX' + i, vinculaciones, fecha_registro: '2025-01-01'
        }));
    }
    expect(people[2].vinculaciones).toEqual(['Padrino', 'Beneficiario']);
    records.donantes = people[0];
    records.destinaciones = await insert('destinaciones', { nombre: 'Destino sintético' });
    for (const [i, moneda_aporte] of ['COP', 'USD', 'EUR'].entries()) {
        records.donaciones = await insert('donaciones', {
            donante_id: people[i].id, monto: i + 1, moneda_aporte, fecha: '2025-01-10',
            destinacion: records.destinaciones.nombre
        });
    }
    records.recordatorios_donacion = await insert('recordatorios_donacion', {
        donante_id: people[0].id, fecha_recordatorio: '2025-01-20', monto_recordatorio: 20
    });
    records.profiles = records.usuarios = { id: ids.lector };
    records.auditoria_operaciones = await ok(clients.admin.from('auditoria_operaciones')
        .select('id').eq('registro_id', people[0].id).eq('operacion', 'INSERT').single());
    Object.assign(payloads, {
        donantes: { nombre: 'Persona temporal' },
        donaciones: { donante_id: people[0].id, monto: 10, moneda_aporte: 'COP', fecha: '2025-02-03' },
        recordatorios_donacion: { donante_id: people[0].id, fecha_recordatorio: '2025-02-02' },
        destinaciones: { nombre: 'Destino temporal' },
        auditoria_operaciones: { tabla: 'donantes', operacion: 'INSERT', registro_id: people[0].id },
        profiles: { id: ids.lector, nombre: 'Fixture', documento: 'TST', email: 'fixture@crm.example.org' }
    });
    payloads.usuarios = payloads.profiles;
}

async function blockedWrites(actor, table) {
    const { id } = records[table];
    await existing(table, id);
    const patch = edits[table] ?? (table === 'auditoria_operaciones' ? { tabla: 'fixture' } : { nombre: 'Fixture' });
    await denied(actor.from(table).insert(payloads[table]));
    await denied(actor.from(table).update(patch).eq('id', id).select('id'), true);
    await denied(actor.from(table).delete().eq('id', id).select('id'), true);
    await existing(table, id);
}

async function auditHidden(actor) {
    const id = records.auditoria_operaciones.id;
    await existing('auditoria_operaciones', id);
    await denied(actor.from('auditoria_operaciones').select('id').eq('id', id), true);
}

describe('Integración RLS y Seguridad Supabase (Entorno Aislado)', () => {
    beforeAll(async () => {
        validarEntornoIntegracion();
        await connect();
        await seed();
    });

    it('bloquea SELECT, INSERT, UPDATE y DELETE para el rol anon en todas las tablas y vistas protegidas', async () => {
        for (const [table, { id }] of Object.entries(records)) {
            await existing(table, id);
            await denied(clients.anon.from(table).select('id').eq('id', id), true);
            await blockedWrites(clients.anon, table);
        }
    });

    it('retira todas las lecturas y RPC de un administrador conectado, incluso al reactivar', async () => {
        const actor = clients.admin;
        const estado = activo => ok(clients.desarrollador.rpc('admin_cambiar_estado', {
            p_user_id: ids.admin, p_activo: activo
        }));
        for (const [table, { id }] of Object.entries(records)) await existing(table, id, actor);
        const comprobarCorte = async () => {
            expect(await ok(actor.rpc('current_user_role'))).toBeNull();
            expect(await ok(actor.rpc('sesion_crm_vigente'))).toBe(false);
            for (const table of Object.keys(records)) await denied(actor.from(table).select('*'), true);
            for (const [name, args] of [
                ['buscar_donantes_paginados', { p_hasta: 0 }],
                ['buscar_donaciones_paginadas', { p_hasta: 0 }],
                ['obtener_resumen_dashboard_crm', { p_anio: 2025, p_mes: 1 }],
                ['importar_donaciones_batch', { donaciones_json: [] }],
                ['admin_cambiar_rol', { p_user_id: ids.lector, p_nuevo_rol: 'operador' }]
            ]) {
                const { error } = await actor.rpc(name, args);
                expect(error?.message, name).toMatch(/Acceso denegado/);
            }
            expect(await ok(actor.rpc('obtener_login_info', { p_documento: 'crmlector' })))
                .toEqual({ encontrado: false });
        };
        await estado(false);
        try {
            await comprobarCorte();
        } finally {
            await estado(true);
            clients.admin = (await login('admin')).session;
        }
        await comprobarCorte();
        for (const [table, { id }] of Object.entries(records)) await existing(table, id);
    });

    it('lector puede consultar datos operativos pero es rechazado en INSERT, UPDATE, DELETE y auditoría', async () => {
        for (const table of operational) {
            await existing(table, records[table].id, clients.lector);
            await blockedWrites(clients.lector, table);
        }
        await auditHidden(clients.lector);
    });

    it('operador ejecuta CRUD operativo real, pero tiene bloqueado escalar su rol en profiles o consultar auditoría', async () => {
        const actor = clients.operador;
        const row = await insert('donantes', { nombre: 'Fixture operador', documento: 'OP001' }, actor);
        const edit = await ok(actor.from('donantes').update(edits.donantes).eq('id', row.id).select().single());
        expect(edit.nombre).toBe(edits.donantes.nombre);
        expect(await ok(actor.from('donantes').delete().eq('id', row.id).select('id'))).toEqual([{ id: row.id }]);
        await denied(actor.from('profiles').update({ rol: 'admin' }).eq('id', ids.operador).select('id'), true);
        expect(await ok(actor.rpc('current_user_role'))).toBe('operador');
        await auditHidden(actor);
    });

    it('bloquea por completo SELECT, INSERT, UPDATE y DELETE para usuario autenticado con activo = false', async () => {
        for (const table of operational) {
            await existing(table, records[table].id);
            await denied(clients.inactivo.from(table).select('id').eq('id', records[table].id), true);
            await blockedWrites(clients.inactivo, table);
        }
        await auditHidden(clients.inactivo);
    });

    it('admin gestiona datos operativos, no puede ver perfiles desarrollador ni alterar auditoría, ni ver logs generados por desarrollador', async () => {
        const dev = clients.desarrollador;
        const row = await insert('donantes', { nombre: 'Fixture técnico' }, dev);
        await ok(dev.from('donantes').update({ nota: 'Cambio' }).eq('id', row.id).select().single());
        await ok(dev.from('donantes').delete().eq('id', row.id).select().single());
        const audit = await ok(dev.from('auditoria_operaciones').select('operacion')
            .eq('registro_id', row.id).eq('usuario_id', ids.desarrollador));
        expect(audit.map(x => x.operacion).sort()).toEqual(['DELETE', 'INSERT', 'UPDATE']);
        await existing('profiles', ids.desarrollador, dev);
        const profiles = await ok(clients.admin.from('profiles').select('rol'));
        expect(profiles.length).toBeGreaterThan(0);
        expect(profiles.some(x => x.rol === 'desarrollador')).toBe(false);
        expect(await ok(clients.admin.from('auditoria_operaciones').select('id')
            .eq('usuario_id', ids.desarrollador))).toEqual([]);
        await blockedWrites(clients.admin, 'auditoria_operaciones');
    });

    for (const role of ['operador', 'admin', 'desarrollador']) {
        it(role + ' realiza CRUD en las cuatro tablas operativas', async () => {
            const actor = clients[role];
            for (const table of operational) {
                const row = await insert(table, payloads[table], actor);
                await existing(table, row.id, actor);
                const updated = await ok(actor.from(table).update(edits[table]).eq('id', row.id).select().single());
                expect(updated).toMatchObject(edits[table]);
                await ok(actor.from(table).delete().eq('id', row.id).select().single());
                expect(await ok(clients.admin.from(table).select('id').eq('id', row.id))).toEqual([]);
            }
        });
    }

    for (const role of roles) {
        it(role + ' respeta el acceso a búsquedas, paginación y resumen', async () => {
            const actor = clients[role];
            const queries = [
                ['buscar_donantes_paginados', { p_termino: 'sintetico', p_hasta: 0 }],
                ['buscar_donaciones_paginadas', { p_fecha_desde: '2025-01-01', p_hasta: 0 }],
                ['obtener_resumen_dashboard_crm', { p_anio: 2025, p_mes: 1 }]
            ];
            for (const [name, params] of queries) {
                const result = await actor.rpc(name, params);
                if (role === 'anon') await denied(result);
                else if (role === 'inactivo') {
                    expect(result.error?.code).toBe('P0001');
                    expect(result.error?.message).toMatch(/Acceso denegado/);
                } else if (name.startsWith('obtener')) {
                    expect(await ok(result)).toMatchObject({ total_donantes: 3, total_donaciones: 3,
                        total_cop: 21201, mes_cop: 21201 });
                } else {
                    const first = await ok(result);
                    expect(first).toHaveLength(1);
                    expect(first[0].total_count).toBe(3);
                    const next = await ok(actor.rpc(name, { ...params, p_desde: 1, p_hasta: 1 }));
                    expect(next[0].id).not.toBe(first[0].id);
                }
            }
        });
    }

    it('valida la visibilidad de perfiles y la vista usuarios con referencias comprobadas', async () => {
        for (const role of roles.slice(1)) {
            const actor = clients[role];
            const admin = role === 'admin' || role === 'desarrollador';
            const rows = await ok(actor.from('profiles').select('id'));
            const users = await ok(actor.from('usuarios').select('id'));
            for (const [owner, id] of Object.entries(ids)) {
                const visible = owner === role || (admin && owner !== 'desarrollador');
                expect(rows.some(row => row.id === id)).toBe(visible);
                expect(users.some(row => row.id === id)).toBe(visible && owner !== 'desarrollador');
            }
            expect(await ok(actor.rpc('is_admin'))).toBe(admin);
            expect(await ok(actor.rpc('current_user_role'))).toBe(role === 'inactivo' ? null : role);
        }
        await denied(clients.anon.rpc('obtener_login_info', { p_documento: 'crmlector' }));
        const ownLogin = await ok(clients.lector.rpc('obtener_login_info', { p_documento: 'crmlector' }));
        expect(ownLogin.encontrado).toBe(true);
    });
});
