import { describe, expect, it, vi } from 'vitest';
import * as xlsx from 'xlsx';
import { leerHojasModulo } from '../../src/modules/exportacion/informes.js';
import { serializarHojas } from '../../src/modules/exportacion/serializar.js';

const periodo = { desde: '2026-12-01', hasta: '2026-12-13' };
const columnas = [{ titulo: 'Nombre', valor: persona => persona.nombre }];

describe('Excel por módulo', () => {
    it('conserva el directorio y aplica la fecha de registro solo a la hoja de nuevos', async () => {
        const personas = [
            { nombre: 'Anterior', registro: '2026-11-30', primera: '2026-12-02' },
            { nombre: 'Primera fecha', registro: periodo.desde },
            { nombre: 'Última fecha', registro: periodo.hasta },
            { nombre: 'Posterior', registro: '2026-12-14' },
            { nombre: 'Sin fecha' }
        ];
        const cargar = vi.fn().mockResolvedValue(personas);
        const hojas = await leerHojasModulo('donantes', { ...periodo, columnas, cargar });
        expect(cargar.mock.calls).toEqual([['donantes', {}]]);
        expect(hojas.map(h => h.nombre)).toEqual(['Directorio', 'Nuevos en el período']);
        expect(hojas.map(h => h.filas)).toEqual([personas, [personas[1], personas[2]]]);

        cargar.mockClear();
        await leerHojasModulo('donantes', { ...periodo, columnas, cargar, hojaCsv: 'nuevos' });
        expect(cargar.mock.calls).toEqual([['nuevos', periodo]]);
    });

    it('incluye padrinos, personas con aportes y personas sin aportes en hojas del mismo corte', async () => {
        const personas = [
            { nombre: 'Ana', vinculaciones: ['Padrino'], cantidad: 1 },
            { nombre: 'Luis', vinculaciones: ['Padrino'], cantidad: 0 },
            { nombre: 'Marta', vinculaciones: [], cantidad: 2 }
        ];
        const cargar = vi.fn().mockResolvedValue(personas);
        const hojas = await leerHojasModulo('seguimiento', { ...periodo, columnas, cargar });
        expect(cargar.mock.calls).toEqual([['seguimiento', periodo]]);
        expect(hojas.map(h => h.filas.map(d => d.nombre))).toEqual([
            ['Ana', 'Luis', 'Marta'], ['Ana', 'Luis'], ['Ana', 'Marta'], ['Luis']
        ]);
    });

    it('conserva los totales junto al detalle separado por moneda y mantiene encabezados en hojas vacías', async () => {
        const cargar = vi.fn().mockImplementation(tipo => tipo === 'historial'
            ? [{ nombre: '=SUM(1,1)', moneda_aporte: 'COP' }, { nombre: 'Ejemplo', moneda_aporte: 'USD' }]
            : []);
        const hojas = await leerHojasModulo('donaciones', { ...periodo, columnas, cargar, agrupar: true });
        expect(cargar.mock.calls).toEqual([['historial', periodo], ['destinaciones', periodo]]);

        const blob = await serializarHojas('xlsx', hojas.map(({ filas, columnas, ...hoja }) => ({
            ...hoja, columnas: columnas.map(({ titulo }) => ({ titulo })),
            datos: filas.map(fila => ({
                grupo: fila.moneda_aporte,
                fila: Object.fromEntries(columnas.map(c => [c.titulo, c.valor(fila)]))
            }))
        })));
        const libro = xlsx.read(await blob.arrayBuffer(), { cellFormula: true });
        expect(libro.SheetNames).toEqual([
            'Detalle de donaciones COP', 'Detalle de donaciones USD', 'Totales por destinación'
        ]);
        expect(libro.Sheets['Detalle de donaciones COP'].A2).toMatchObject({ t: 's', v: "'=SUM(1,1)" });
        expect(libro.Sheets['Detalle de donaciones COP'].A2.f).toBeUndefined();
        expect(xlsx.utils.sheet_to_json(libro.Sheets['Totales por destinación'], { header: 1 }))
            .toEqual([['Destinación', 'Moneda', 'Donaciones', 'Monto']]);
    });
});
