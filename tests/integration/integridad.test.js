import { randomUUID } from 'node:crypto';
import { beforeAll, expect, it } from 'vitest';
import { clients, connect, denied, existing, insert, login, ok } from './fixtures.js';

beforeAll(connect);

async function withPerson(name, exercise) {
    const { id } = await insert('donantes', { nombre: name });
    try {
        await exercise(id);
    } finally {
        await ok(clients.admin.from('donantes').delete().eq('id', id).select().single());
    }
}

it('rechaza relaciones, importes, monedas y vinculaciones inválidas', async () => {
    await withPerson('Fixture integridad', async id => {
        const donation = { donante_id: id, monto: 10, fecha: '2025-03-05' };
        for (const [patch, code] of [[{ donante_id: randomUUID() }, '23503'], [{ monto: 0 }, '23514'],
            [{ monto: -1 }, '23514'], [{ moneda_aporte: 'ZZZ' }, '23514']]) {
            const result = await clients.operador.from('donaciones').insert({ ...donation, ...patch });
            expect(result.error?.code).toBe(code);
        }
        const invalid = await clients.operador.from('donantes').update({ vinculaciones: ['Otro'] }).eq('id', id);
        expect(invalid.error?.code).toBe('22023');
    });
});

it('dos inserciones concurrentes del mismo documento conservan una sola fila', async () => {
    const person = { nombre: 'Fixture duplicado', documento: 'CRMUNICO' };
    const results = await Promise.all([clients.admin, clients.operador].map(actor =>
        actor.from('donantes').insert(person).select('id').single()));
    expect(results.filter(x => !x.error)).toHaveLength(1);
    expect(results.find(x => x.error).error.code).toBe('23505');
    await ok(clients.admin.from('donantes').delete().eq('documento', person.documento).select().single());
});

it('la importación RPC se autoriza por rol y revierte un lote con una fila inválida', async () => {
    await withPerson('Fixture lote', async id => {
        const row = { donante_id: id, monto: 50, moneda_aporte: 'EUR', fecha: '2025-03-04' };
        const batch = (role, rows) => clients[role].rpc('importar_donaciones_batch', { donaciones_json: rows });
        await denied(batch('anon', [row]));
        for (const role of ['lector', 'inactivo']) {
            const result = await batch(role, [row]);
            expect(result.error?.code).toBe('P0001');
            expect(result.error?.message).toMatch(/Acceso denegado/);
        }
        const failed = await batch('operador', [row, { ...row, monto: 0 }]);
        expect(failed.error?.code).toBe('P0001');
        expect(failed.error?.message).toMatch(/monto/i);
        const rows = () => ok(clients.admin.from('donaciones').select('id').eq('donante_id', id));
        expect(await rows()).toEqual([]);
        for (const role of ['admin', 'operador', 'desarrollador']) {
            expect((await ok(batch(role, [row]))).insertadas).toBe(1);
        }
        expect(await rows()).toHaveLength(3);
    });
});

it('persiste tras cerrar sesión y conserva auditoría al eliminar con cascada', async () => {
    const { session } = await login('operador');
    const person = await insert('donantes', { nombre: 'Fixture persistencia' }, session);
    const donation = await insert('donaciones', { donante_id: person.id, monto: 1200 }, session);
    const reminder = await insert('recordatorios_donacion',
        { donante_id: person.id, fecha_recordatorio: '2025-02-15' }, session);
    expect((await session.auth.signOut({ scope: 'local' })).error).toBeNull();
    const { session: restored } = await login('operador');
    await existing('donaciones', donation.id, restored);
    await existing('recordatorios_donacion', reminder.id, restored);
    await ok(restored.from('donantes').delete().eq('id', person.id).select().single());
    for (const [table, row] of [['donantes', person], ['donaciones', donation], ['recordatorios_donacion', reminder]]) {
        expect(await ok(clients.admin.from(table).select('id').eq('id', row.id))).toEqual([]);
        const logs = await ok(clients.admin.from('auditoria_operaciones').select('operacion')
            .eq('tabla', table).eq('registro_id', row.id));
        expect(logs.map(x => x.operacion).sort()).toEqual(['DELETE', 'INSERT']);
    }
});

it('reconcilia donaciones ya persistidas y registra solo las pendientes con RLS real', async () => {
    const { guardarDonacionesImportadas: guardar } = await import('../../src/modules/importacion/conciliacion.js');
    await withPerson('Fixture reintento', async id => {
        const guardarDonacionesImportadas = (cliente, aportes) => guardar(cliente,
            aportes.map((payload, i) => ({ fila: i + 2, payload })), { origen: 'fixture-reintento' });
        const donation = { donante_id: id, fecha: '2025-03-05', monto: 15, moneda_aporte: 'COP' };
        expect(await guardarDonacionesImportadas(clients.operador, [donation]))
            .toEqual({ confirmadas: 1, nuevas: 1 });
        expect(await guardarDonacionesImportadas(clients.operador, [donation, { ...donation, monto: 20 }]))
            .toEqual({ confirmadas: 2, nuevas: 1 });
        expect(await guardarDonacionesImportadas(clients.operador, [donation]))
            .toEqual({ confirmadas: 1, nuevas: 0 });
        const rows = await ok(clients.operador.from('donaciones').select('monto').eq('donante_id', id).order('monto'));
        expect(rows.map(row => row.monto)).toEqual([15, 20]);
    });
});

it('recupera un recordatorio pendiente y nunca restablece un estado ya gestionado', async () => {
    const { guardarFilasImportadas, idImportacion } = await import('../../src/modules/importacion/conciliacion.js');
    await withPerson('Fixture recuperación recordatorio', async donante_id => {
        const id = await idImportacion('recordatorio-importado-v1', ['archivo-sintetico', 2]);
        const filas = [{ id, donante_id, fecha_recordatorio: '2025-06-03', estado_recordatorio: 'Pendiente' }];
        expect(await guardarFilasImportadas(clients.operador, 'recordatorios_donacion', filas))
            .toEqual({ confirmadas: 1, nuevas: 1 });
        await ok(clients.operador.from('recordatorios_donacion').update({ estado_recordatorio: 'Gestionado' })
            .eq('id', id).select('id').single());
        expect(await guardarFilasImportadas(clients.operador, 'recordatorios_donacion', filas))
            .toEqual({ confirmadas: 1, nuevas: 0 });
        const recuperado = await ok(clients.operador.from('recordatorios_donacion')
            .select('estado_recordatorio').eq('id', id).single());
        expect(recuperado.estado_recordatorio).toBe('Gestionado');
        const ausente = await clients.operador.from('recordatorios_donacion').update({ estado_recordatorio: 'Pendiente' })
            .eq('id', randomUUID()).select('id').single();
        expect(ausente.error?.code).toBe('PGRST116');
    });
});
