import { test } from 'node:test';
import assert from 'node:assert/strict';
import XLSX from 'xlsx';
import { verificarContenedorExcel } from '../../src/utils/limitesExcel.js';

function libro() {
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([['Fila'], ['Sintética']]), 'Prueba');
    return XLSX.write(wb, { type: 'array', compression: true });
}

test('acepta un XLSX comprimido generado por SheetJS', async () => {
    await verificarContenedorExcel(libro(), 'fixture.xlsx');
});

test('rechaza tamaños inflados y tamaños declarados inferiores al contenido', async () => {
    for (const bytes of [64 * 1024 * 1024, 1]) {
        const buffer = libro();
        const vista = new DataView(buffer);
        const inicio = vista.getUint32(vista.byteLength - 6, true);
        const local = vista.getUint32(inicio + 42, true);
        vista.setUint32(inicio + 24, bytes, true);
        vista.setUint32(local + 22, bytes, true);
        await assert.rejects(verificarContenedorExcel(buffer, 'fixture.xlsx'), /comprimido inválido/);
    }
});
