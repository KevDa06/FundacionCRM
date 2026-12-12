import { it } from 'node:test';
import assert from 'node:assert/strict';
import * as xlsx from 'xlsx';
import { construirLibroExcel } from '../../src/utils/formatters.js';
import { clasificarErrorSupabase } from '../../src/utils/supabaseErrors.js';
import { resolverConfiguracionEntorno } from '../../src/services/supabase.js';
import { validarHojaImportada, csvConErrores, OPCIONES_LECTURA_EXCEL } from '../../src/utils/validation.js';

it('Excel conserva importes numéricos y trata prefijos ocultos como texto tras guardar y reabrir', () => {
    const filas = ['  =1+1', '\n+123', '\u200b@dato', '\r-12'].map(nota => ({ nota, monto: 123 }));
    const libro = construirLibroExcel('Prueba', filas, [], xlsx);
    const buffer = xlsx.write(libro, { type: 'array', bookType: 'xlsx' });
    const hoja = xlsx.read(buffer, { ...OPCIONES_LECTURA_EXCEL }).Sheets.Prueba;
    validarHojaImportada(hoja, xlsx);
    for (let i = 2; i <= 5; i++) {
        assert.equal(hoja['A' + i].t, 's');
        assert.equal(hoja['A' + i].v[0], "'");
        assert.equal(hoja['A' + i].f, undefined);
        assert.equal(hoja['B' + i].v, 123);
    }
});

it('se rechazan fórmulas, rangos excesivos y CSV malformado o truncado', () => {
    const hoja = xlsx.utils.aoa_to_sheet([['Monto'], [1]]);
    hoja.A2.f = '1+1';
    assert.throws(() => validarHojaImportada(hoja, xlsx), /fórmulas/);
    delete hoja.A2.f;
    hoja['!fullref'] = 'A1:A10000';
    assert.throws(() => validarHojaImportada(hoja, xlsx), /extensa/);
    assert.equal(csvConErrores({ meta: { truncated: true } }), true);
    assert.equal(csvConErrores({ errors: [{}] }), true);
    assert.equal(csvConErrores({ errors: [], meta: {} }), false);
});

it('los errores públicos no reproducen datos del proveedor y producción exige HTTPS', () => {
    const error = clasificarErrorSupabase({ message: 'Detalle interno sintético', details: 'fila sintética' });
    assert.doesNotMatch(JSON.stringify(error), /interno|sintétic/);
    const config = resolverConfiguracionEntorno({ isProd: true, envUrl: 'http://crm.example.org', envKey: 'publica-local-sintetica' });
    assert.equal(config.isReal, false);
    assert.equal(config.allowMock, false);
});
