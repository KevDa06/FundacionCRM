import { test } from 'node:test';
import assert from 'node:assert/strict';
import { guardarDonacionesImportadas, idImportacion } from '../../src/modules/importacion/conciliacion.js';

const aporte = { donante_id: 'persona', fecha: '2025-01-02', monto: 50, moneda_aporte: 'COP' };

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
    assert.deepEqual(await guardarDonacionesImportadas(cliente, [aporte]), { confirmadas: 1, nuevas: null });
    assert.deepEqual(await guardarDonacionesImportadas(cliente, [{ ...aporte, monto: '50' }]), { confirmadas: 1, nuevas: 0 });
    assert.equal(cliente.escrituras, 1);
});

test('un lote parcialmente guardado inserta únicamente el aporte pendiente', async () => {
    const cliente = base();
    await guardarDonacionesImportadas(cliente, [aporte]);
    assert.deepEqual(await guardarDonacionesImportadas(cliente, [aporte, { ...aporte, monto: 51 }]),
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
    await assert.rejects(guardarDonacionesImportadas(cliente, [aporte], () => {
        if (++comprobaciones === 2) throw new Error('Sesión modificada');
    }), /Sesión modificada/);
    assert.equal(cliente.escrituras, 0);
});
