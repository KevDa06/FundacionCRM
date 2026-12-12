import { describe, expect, it } from 'vitest';
import * as xlsx from 'xlsx';
import { fechaActualColombia } from '../../src/utils/dates.js';
import { calcularVariacion, construirPeriodosRegistros } from '../../src/modules/dashboard/periodosRegistros.js';
import { resumirAportes } from '../../src/services/seguimientoRegistros.js';
import { aplicarCorrespondencia, prepararActualizaciones, prepararAportes } from '../../src/modules/importacion/preparacion.js';
import { construirPlantilla } from '../../src/modules/importacion/plantillas.js';
import { hojasImportacion, sugerirCorrespondencia } from '../../src/modules/importacion/definiciones.js';
import { leerArchivoImportacion } from '../../src/modules/importacion/lectura.js';
import { recopilarPaginas } from '../../src/modules/exportacion/archivos.js';

describe('períodos de registro en Colombia', () => {
    it('cambia de año a medianoche de Bogotá, cinco horas después de UTC', () => {
        expect(fechaActualColombia(new Date('2027-01-01T04:59:59Z'))).toBe('2026-12-31');
        expect(fechaActualColombia(new Date('2027-01-01T05:00:00Z'))).toBe('2027-01-01');
        expect(construirPeriodosRegistros({ modo: 'mes', mes: '2027-01' }, '2027-01-10')).toMatchObject({
            desde: '2027-01-01', hasta: '2027-01-10', anteriorDesde: '2026-12-01',
            anteriorHasta: '2026-12-31', anteriorCorte: '2026-12-10'
        });
    });
    it('iguala los días disponibles cuando el mes anterior es más corto', () => {
        expect(construirPeriodosRegistros({ modo: 'mes', mes: '2026-03' }, '2026-03-30')).toMatchObject({
            hasta: '2026-03-30', comparableHasta: '2026-03-28', anteriorCorte: '2026-02-28'
        });
        expect(construirPeriodosRegistros({ modo: 'mes', mes: '2024-02' }, '2024-03-10')).toMatchObject({
            hasta: '2024-02-29', anteriorCorte: '2024-01-31'
        });
    });
    it('maneja rangos, años en curso y una base de cero', () => {
        expect(construirPeriodosRegistros({ modo: 'anio', anio: '2024' }, '2024-03-01').anteriorCorte).toBe('2023-03-02');
        expect(construirPeriodosRegistros({ modo: 'rango', desde: '2026-01-01', hasta: '2026-01-05' }, '2026-01-10'))
            .toMatchObject({ anteriorDesde: '2025-12-27', anteriorHasta: '2025-12-31' });
        expect(construirPeriodosRegistros({ modo: 'mes', mes: '2027-01' }, '2026-01-10')).toBeNull();
        expect(calcularVariacion(3, 0)).toBeNull();
        expect(calcularVariacion(0, 4)).toBe(-100);
        expect(calcularVariacion(3, 2)).toBe(50);
    });
    it('separa monedas y contempla historiales vacíos', () => {
        const aportes = [
            { fecha: '2026-02-01', monto: '1200', moneda_aporte: 'COP' },
            { fecha: '2025-12-01', monto: 20, moneda_aporte: 'USD' },
            { fecha: '2026-01-01', monto: 3, moneda_aporte: 'USD' }
        ];
        expect(resumirAportes(aportes)).toEqual({ cantidad: 3, primera: '2025-12-01', ultima: '2026-02-01', totales: { COP: 1200, USD: 23 } });
        expect(resumirAportes([])).toEqual({ cantidad: 0, primera: null, ultima: null, totales: {} });
    });
});

describe('asistente de archivos', () => {
    it('conserva ceros iniciales y rechaza fórmulas antes de construir los candidatos', async () => {
        const csv = new File(['NIT;Nombre;Notas\n000090;Ejemplo;Texto\n000091;Otro;=SUM(1+1)'], 'datos.csv');
        const { principal } = await leerArchivoImportacion(csv, 'donantes');
        const campos = hojasImportacion('donantes').Donantes;
        const { registros, errores } = aplicarCorrespondencia(principal, campos,
            sugerirCorrespondencia(campos, principal.cabeceras), 'Donantes');
        expect(registros[0]).toMatchObject({ Documento: '000090' });
        expect(registros[1]).toBeNull();
        expect(errores[0]).toMatchObject({ hoja: 'Donantes', fila: 3, campo: 'Notas' });
    });
    it('preserva la relación por documento y genera listas de validación reales en XLSX', async () => {
        const { xlsx: bytes, definiciones } = construirPlantilla('combinado', ['General', 'Apoyo, infancia'], xlsx);
        const zip = xlsx.CFB.read(bytes, { type: 'array' });
        const xml = ruta => new TextDecoder().decode(xlsx.CFB.find(zip, ruta).content);
        expect(xml('/xl/worksheets/sheet2.xml')).toContain('<dataValidations count="3">');
        expect(xml('/xl/workbook.xml')).toContain('ListaImportacion');
        const libro = xlsx.read(bytes);
        expect(libro.SheetNames).toEqual(['Donantes', 'Donaciones', 'Ejemplos ficticios', 'Instrucciones', 'Valores permitidos']);
        for (const [nombre, campos] of definiciones) {
            xlsx.utils.sheet_add_aoa(libro.Sheets[nombre], [campos.map(c => c.ejemplo)], { origin: 'A2' });
        }
        const archivo = new File([xlsx.write(libro, { type: 'array', bookType: 'xlsx' })], 'relacionado.xlsx');
        const datos = await leerArchivoImportacion(archivo, 'combinado');
        expect(datos.Donantes.filas[0][1]).toBe('000909090');
        expect(datos.Donaciones.filas[0][0]).toBe('000909090');
    });
    it('rechaza fórmulas de XLSX, archivos corruptos y encabezados ambiguos', async () => {
        const libro = xlsx.utils.book_new();
        const hoja = xlsx.utils.aoa_to_sheet([['Documento', 'Estado'], ['0000001', '']]);
        hoja.B2 = { t: 'n', v: 2, f: 'SUM(1,1)' };
        xlsx.utils.book_append_sheet(libro, hoja, 'Actualizar');
        const x = new File([xlsx.write(libro, { type: 'array', bookType: 'xlsx' })], 'datos.xlsx');
        await expect(leerArchivoImportacion(x, 'actualizar')).rejects.toThrow('sin fórmulas');
        await expect(leerArchivoImportacion(new File(['archivo falso'], 'dato.xlsx'), 'donantes')).rejects.toThrow('inválido');
        await expect(leerArchivoImportacion(new File(['ID;ID\nuno;dos'], 'dato.csv'), 'donantes')).rejects.toThrow('únicos');
    });
    it('valida la referencia y advierte sobre dos donaciones legítimas coincidentes', () => {
        const persona = { id: 'id-ficticio', documento: '000900', nombre: 'Sintético' };
        const aporte = { Documento_Donante: '000900', Fecha_Donacion: '2026-01-20', Moneda: 'USD', Monto: '150', Destinacion: 'General' };
        const { candidatos, errores } = prepararAportes([aporte, aporte,
            { ...aporte, Destinacion: 'Desconocida' }, { ...aporte, Documento_Donante: '999' }], [persona], [], ['General']);
        expect(candidatos.map(d => d.fila)).toEqual([2, 3]);
        expect(candidatos[1].warnings.join(' ')).toContain('Coincide');
        expect(errores.map(e => [e.fila, e.campo])).toEqual([[5, 'Donante'], [4, 'Destinacion']]);
    });
    it('prepara solo diferencias y conserva la versión para controlar concurrencia', () => {
        const persona = { id: 'id-ficticio', documento: '00100', estado: 'Activo', periodicidad: 'Mensual', updated_at: '2026-01-05' };
        const { cambios, errores } = prepararActualizaciones([
            { Documento: '00100', Periodicidad: '', Estado: 'Inactivo' },
            { Documento: '00100', Periodicidad: 'Anual', Estado: '' }
        ], [persona]);
        expect(cambios).toMatchObject([{ version: persona.updated_at, payload: { estado: 'Inactivo' }, antes: { estado: 'Activo' } }]);
        expect(errores[0]).toMatchObject({ fila: 3, campo: 'Documento' });
    });
});

it('recopila las páginas de un informe filtrado y corta tras revocarse la sesión', async () => {
    const filas = ['a', 'b', 'c', 'd', 'e'];
    const rangos = [];
    const pagina = async (offset, limite) => {
        rangos.push(offset);
        return { filas: filas.slice(offset, offset + limite), total: filas.length };
    };
    await expect(recopilarPaginas(pagina, { limite: 2 })).resolves.toEqual(filas);
    expect(rangos).toEqual([0, 2, 4]);
    rangos.length = 0;
    await expect(recopilarPaginas(pagina, { limite: 2, vigente: () => rangos.length === 0 })).rejects.toThrow('sesión cambió');
    expect(rangos).toEqual([0]);
});

it('escribe informes XLSX agrupados con fechas y texto protegido en ambos formatos', async () => {
    const { serializarInforme } = await import('../../src/modules/exportacion/serializar.js');
    const columnas = ['Fecha', 'Monto', 'Nombre'].map(titulo => ({ titulo }));
    const datos = [
        { grupo: 'COP', fila: { Fecha: '2026-01-15', Monto: 1000.5, Nombre: '=SUM(1,1)' } },
        { grupo: 'USD', fila: { Fecha: '2026-02-01', Monto: 5, Nombre: 'Sintético' } }
    ];
    const excel = await serializarInforme('xlsx', columnas, datos, true);
    const libro = xlsx.read(await excel.arrayBuffer(), { cellDates: true, cellNF: true, cellFormula: true });
    expect(libro.SheetNames).toEqual(['COP', 'USD']);
    expect(libro.Sheets.COP['!autofilter'].ref).toBe('A1:C2');
    expect(libro.Sheets.COP.A2.v.toISOString()).toBe('2026-01-15T00:00:00.000Z');
    expect(libro.Sheets.COP.B2).toMatchObject({ t: 'n', v: 1000.5, z: '#,##0.00' });
    expect(libro.Sheets.COP.C2.f).toBeUndefined();
    expect(libro.Sheets.COP.C2.v).toBe("'=SUM(1,1)");
    const csv = await serializarInforme('csv', columnas, datos, true);
    expect(await csv.text()).toContain('"\'=SUM(1,1)"');
});
