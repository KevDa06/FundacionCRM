import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import Papa from 'papaparse';
import * as XLSX from 'xlsx';
import { validarYPrepararImportacionDonantes } from '../../src/modules/importacion/index.js';
import { validateRows } from '../../src/modules/importacion/importacionDonaciones.js';
import { MAX_FILAS_IMPORTACION } from '../../src/utils/validation.js';
import { setUsuarioActual, limpiarUsuarioActual } from '../../src/services/auth.js';

describe('Validación y Parsing de Importaciones Excel/CSV (incluyendo errores y payloads maliciosos)', () => {
    beforeEach(() => {
        setUsuarioActual({ id: 'u-admin', documento: '123456', rol: 'admin', activo: true });
    });

    afterEach(() => {
        limpiarUsuarioActual();
    });

    describe('Importación masiva de Donantes (validarYPrepararImportacionDonantes)', () => {
        it('parsea CSV real con PapaParse y prepara filas válidas normalizando cabeceras y fechas', () => {
            const csv = [
                'Nombre_Razon_Social;Documento;Tipo_Persona;Fecha_Nacimiento_YYYY_MM_DD;Telefono;Correo;Periodicidad;Estado;Fecha_Proxima_Donacion_YYYY_MM_DD;Monto_Habitual;Notas',
                'Ana María López;1010202030;Natural;1992-07-14;+57 3001112233;ana.lopez@ejemplo.com;Mensual;Activo;2026-12-10;150000;Aporte mensual',
                'Fundación Aliada SAS;900888777-1;Juridica;;6013456789;contacto@aliada.org;Trimestral;Activo;;;Convenio anual'
            ].join('\n');

            const parsed = Papa.parse(csv, { header: true, skipEmptyLines: true });
            const { payload, recordatoriosAProcesar, errores } = validarYPrepararImportacionDonantes(parsed.data, new Set(['99999999']));

            expect(errores).toHaveLength(0);
            expect(payload).toHaveLength(2);
            expect(payload[0]).toMatchObject({
                nombre: 'Ana María López',
                documento: '1010202030',
                tipo: 'Natural',
                fecha_nac: '1992-07-14',
                periodicidad: 'Mensual',
                estado: 'Activo'
            });
            expect(payload[1]).toMatchObject({
                nombre: 'Fundación Aliada SAS',
                documento: '900888777-1',
                tipo: 'Juridica',
                fecha_nac: null
            });
            expect(recordatoriosAProcesar).toHaveLength(1);
            expect(recordatoriosAProcesar[0]).toMatchObject({
                documento: '1010202030',
                fecha_recordatorio: '2026-12-10',
                monto_recordatorio: 150000
            });
        });

        it('neutraliza cargas maliciosas (XSS e Inyección de Fórmulas Excel/CSV) y rechaza filas inválidas o duplicadas', () => {
            const filasMaliciosasYErroneas = [
                {
                    Nombre_Razon_Social: '=cmd|"/C calc"!A0 <script>alert(1)</script> María',
                    Documento: '+1020304055',
                    Correo: 'maria.segura@ejemplo.com',
                    Telefono: '+57 3102223344',
                    Notas: '@SUM(A1:A10) <b>nota</b>'
                },
                {
                    Nombre_Razon_Social: 'Correo Malo',
                    Documento: '555666777',
                    Correo: 'no-es-correo'
                },
                {
                    Nombre_Razon_Social: 'Teléfono Malo',
                    Documento: '555666778',
                    Telefono: '123'
                },
                {
                    Nombre_Razon_Social: 'Duplicado En BD',
                    Documento: '111222333'
                },
                {
                    Documento: '888999000',
                    Nombre: 'X'.repeat(160)
                }
            ];

            const existentes = new Set(['111222333']);
            const { payload, errores } = validarYPrepararImportacionDonantes(filasMaliciosasYErroneas, existentes);

            expect(payload).toHaveLength(1);
            expect(payload[0].nombre).not.toMatch(/^[=+\-@]/);
            expect(payload[0].nombre).not.toContain('<script>');
            expect(payload[0].documento).toBe('1020304055');
            expect(payload[0].nota).not.toMatch(/^[=+\-@]/);
            expect(payload[0].nota).not.toContain('<b>');

            expect(errores).toHaveLength(4);
            expect(errores.map(e => e.causa)).toEqual([
                'Correo inválido',
                'Teléfono inválido',
                'Documento duplicado',
                'Longitud excedida'
            ]);
        });

        it('rechaza archivos vacíos o que superan MAX_FILAS_IMPORTACION', () => {
            expect(() => validarYPrepararImportacionDonantes([])).toThrow(/vacío/i);

            const demasiadasFilas = Array.from({ length: MAX_FILAS_IMPORTACION + 1 }, (_, i) => ({
                Nombre_Razon_Social: `Donante ${i}`,
                Documento: `${100000 + i}`
            }));
            expect(() => validarYPrepararImportacionDonantes(demasiadasFilas)).toThrow(/límite máximo/i);
        });
    });

    describe('Importación masiva de Donaciones (validateRows + SheetJS Excel)', () => {
        it('lee un libro Excel real con XLSX y valida montos, monedas, fechas y duplicados', () => {
            const ws = XLSX.utils.json_to_sheet([
                {
                    Documento_Donante: '1020304050',
                    Nombre_Donante: 'María Camila',
                    Fecha_Donacion: '2026-11-15',
                    Monto: 120000,
                    Moneda: 'COP',
                    Medio_Pago: 'Transferencia',
                    Destinacion: 'Educación',
                    Comprobante: 'TRX-001',
                    Notas: '=HYPERLINK("http://malicioso.example") Donación válida'
                },
                {
                    Documento_Donante: '1020304050',
                    Fecha_Donacion: '2026-11-16',
                    Monto: -5000,
                    Moneda: 'COP'
                },
                {
                    Documento_Donante: '1020304050',
                    Fecha_Donacion: '2026-11-17',
                    Monto: 100,
                    Moneda: 'BTC'
                },
                {
                    Documento_Donante: '1020304050',
                    Fecha_Donacion: '2026-02-30',
                    Monto: 50000,
                    Moneda: 'USD'
                },
                {
                    Documento_Donante: '1020304050',
                    Fecha_Donacion: '2026-11-15',
                    Monto: 120000,
                    Moneda: 'COP',
                    Medio_Pago: 'Transferencia',
                    Destinacion: 'Educación',
                    Comprobante: 'TRX-001'
                }
            ]);
            const wb = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(wb, ws, 'Donaciones');
            const buffer = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });

            const wbLeido = XLSX.read(buffer, { type: 'array', cellDates: true });
            const rows = XLSX.utils.sheet_to_json(wbLeido.Sheets[wbLeido.SheetNames[0]], { defval: '' });

            const donantesExistentes = [
                { id: 'don-1', nombre: 'María Camila', documento: '1020304050', correo: 'maria@ejemplo.com' }
            ];
            const { valid, errors } = validateRows(rows, donantesExistentes, []);

            expect(valid).toHaveLength(2);
            expect(valid[0].payload).toMatchObject({
                donante_id: 'don-1',
                monto: 120000,
                moneda_aporte: 'COP',
                fecha: '2026-11-15',
                comprobante: 'TRX-001'
            });
            expect(valid[0].payload.nota).not.toMatch(/^=/);

            expect(errors).toHaveLength(3);
            expect(errors[0].messages[0]).toMatch(/mayor a 0/i);
            expect(errors[1].messages[0]).toMatch(/Moneda no permitida/i);
            expect(errors[2].messages[0]).toMatch(/calendario|inválida/i);
            expect(valid[1].warnings).toEqual(expect.arrayContaining([expect.stringMatching(/Coincide/)]));
        });

        it('no vincula por homonimia cuando el documento aportado es distinto', () => {
            const { valid, nuevosDonantesPendientes } = validateRows([
                { Documento_Donante: '90022', Nombre_Donante: 'Persona sintética',
                    Fecha_Donacion: '2025-01-01', Monto: 30, Moneda: 'COP' }
            ], [{ id: 'otra-persona', documento: '90011', nombre: 'Persona sintética' }]);
            expect(valid).toHaveLength(1);
            expect(nuevosDonantesPendientes[0].documento).toBe('90022');
            expect(valid[0].payload.donante_id).toBe(nuevosDonantesPendientes[0].id);
        });

        it('rechaza archivos de donaciones que superan MAX_FILAS_IMPORTACION', () => {
            const filasExcedidas = Array.from({ length: MAX_FILAS_IMPORTACION + 1 }, (_, i) => ({
                Documento_Donante: '1020304050',
                Fecha_Donacion: '2026-11-15',
                Monto: 1000 + i,
                Moneda: 'COP'
            }));

            expect(() => validateRows(filasExcedidas, [], [])).toThrow(/límite máximo/i);
        });
    });
});
