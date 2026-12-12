import { test } from 'node:test';
import assert from 'node:assert/strict';
import { camposIdentidadDonacion, guardarDonacionesImportadas, guardarFilasImportadas, idImportacion } from '../../src/modules/importacion/conciliacion.js';

const aporte = { donante_id: 'persona', fecha: '2025-01-02', monto: 50, moneda_aporte: 'COP' };

function guardar(cliente, aportes, verificarSesion, origen = 'lote', modoAnterior = '') {
    return guardarDonacionesImportadas(cliente, aportes.map((payload, i) => ({ fila: i + 2, payload })),
        { origen, modoAnterior }, verificarSesion);
}

function base({ perderRespuesta = false } = {}) {
    const filas = new Map();
    let escrituras = 0;
    return {
        get escrituras() { return escrituras; },
        from() {
            return {
                select: () => ({
                    in: async (_campo, ids) => ({ data: ids.filter(id => filas.has(id)).map(id => ({ id })) })
                }),
                insert: async lote => {
                    escrituras++;
                    lote.forEach(fila => filas.set(fila.id, fila));
                    return { error: perderRespuesta ? new Error('Red interrumpida') : null };
                }
            };
        }
    };
}

test('confirma una inserción con respuesta perdida y no duplica al reabrir el mismo lote', async () => {
    const cliente = base({ perderRespuesta: true });
    assert.deepEqual(await guardar(cliente, [aporte]), { confirmadas: 1, nuevas: null });
    assert.deepEqual(await guardar(cliente, [{ ...aporte, monto: '50' }]), { confirmadas: 1, nuevas: 0 });
    assert.equal(cliente.escrituras, 1);
});

test('un lote parcialmente guardado inserta únicamente el aporte pendiente', async () => {
    const cliente = base();
    await guardar(cliente, [aporte]);
    assert.deepEqual(await guardar(cliente, [aporte, { ...aporte, monto: 51 }]),
        { confirmadas: 2, nuevas: 1 });
});

test('la identidad del donante provisional distingue archivos y posiciones', async () => {
    const mismaFila = await idImportacion('donante-provisional-v1', ['archivo', 5]);
    assert.equal(mismaFila, await idImportacion('donante-provisional-v1', ['archivo', 5]));
    assert.notEqual(mismaFila, await idImportacion('donante-provisional-v1', ['archivo', 6]));
    assert.match(mismaFila, /^[a-f0-9-]{36}$/);
});

test('un cambio de sesión entre la lectura y la escritura bloquea la inserción', async () => {
    const cliente = base();
    let comprobaciones = 0;
    await assert.rejects(guardar(cliente, [aporte], () => {
        if (++comprobaciones === 3) throw new Error('Sesión modificada');
    }), /Sesión modificada/);
    assert.equal(cliente.escrituras, 0);
});

test('aportes idénticos en dos filas o lotes quedan separados y cada lote puede reintentarse', async () => {
    const cliente = base();
    assert.deepEqual(await guardar(cliente, [aporte, aporte]), { confirmadas: 2, nuevas: 2 });
    assert.deepEqual(await guardar(cliente, [aporte, aporte]), { confirmadas: 2, nuevas: 0 });
    assert.deepEqual(await guardar(cliente, [aporte], undefined, 'otro lote'), { confirmadas: 1, nuevas: 1 });
});

test('el formato anterior requiere decisión y solo concilia una fila idéntica', async () => {
    const cliente = base();
    const id = await idImportacion('donacion-v1', camposIdentidadDonacion(aporte));
    await cliente.from('donaciones').insert([{ ...aporte, id }]);
    await assert.rejects(guardar(cliente, [aporte, aporte]), { code: 'IMPORTACION_ANTERIOR' });
    assert.deepEqual(await guardar(cliente, [aporte, aporte], undefined, 'lote', 'reanudar'),
        { confirmadas: 2, nuevas: 1 });
    assert.deepEqual(await guardar(cliente, [aporte, aporte], undefined, 'lote', 'reanudar'),
        { confirmadas: 2, nuevas: 0 });
});

test('confirma el recordatorio tras una respuesta perdida y evita repetir la inserción', async () => {
    const cliente = base({ perderRespuesta: true });
    const recordatorio = { id: 'recordatorio-lote' };
    assert.deepEqual(await guardarFilasImportadas(cliente, 'recordatorios_donacion', [recordatorio]),
        { confirmadas: 1, nuevas: null });
    assert.deepEqual(await guardarFilasImportadas(cliente, 'recordatorios_donacion', [recordatorio]),
        { confirmadas: 1, nuevas: 0 });
});
