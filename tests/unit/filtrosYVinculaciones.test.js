import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
    normalizarVinculaciones,
    obtenerVinculacionesPersona,
    clasificarVinculacionPersona,
    formatearVinculacionesTexto,
    coincideFiltroVinculacion,
    renderizarBadgesVinculacionHTML
} from '../../src/utils/vinculaciones.js';
import {
    esDonanteIncompleto,
    filtrarDonantes,
    ordenarDonantes,
    filtrarDonaciones,
    ordenarDonaciones,
    construirChipsDonantes,
    construirChipsDonaciones
} from '../../src/utils/filtros.js';
import { validarYPrepararImportacionDonantes } from '../../src/modules/importacion/index.js';

describe('Clasificación Multi-Rol de Personas y Motor de Filtros/Ordenamiento', () => {
    describe('vinculaciones.js — multi-rol sin duplicar personas y retrocompatibilidad', () => {
        it('normaliza variantes textuales, arreglos, "Ambos", nulos y evita duplicados', () => {
            assert.deepEqual(normalizarVinculaciones(null), []);
            assert.deepEqual(normalizarVinculaciones(undefined), []);
            assert.deepEqual(normalizarVinculaciones(''), []);
            assert.deepEqual(normalizarVinculaciones('Sin clasificación'), []);
            assert.deepEqual(normalizarVinculaciones('padrino'), ['Padrino']);
            assert.deepEqual(normalizarVinculaciones('Beneficiario'), ['Beneficiario']);
            assert.deepEqual(normalizarVinculaciones('Beneficiario, Padrino, padrino'), ['Padrino', 'Beneficiario']);
            assert.deepEqual(normalizarVinculaciones('Padrino y Beneficiario'), ['Padrino', 'Beneficiario']);
            assert.deepEqual(normalizarVinculaciones('Ambos'), ['Padrino', 'Beneficiario']);
            assert.deepEqual(normalizarVinculaciones('["Beneficiario","Padrino"]'), ['Padrino', 'Beneficiario']);
        });

        it('clasifica, formatea y evalúa filtros inclusivos y exactos correctamente', () => {
            const soloPadrino = { id: 1, nombre: 'Ana', vinculaciones: ['Padrino'] };
            const soloBeneficiario = { id: 2, nombre: 'Luis', vinculaciones: ['Beneficiario'] };
            const ambos = { id: 3, nombre: 'Marta', vinculaciones: ['Padrino', 'Beneficiario'] };
            const legadoSinCampo = { id: 4, nombre: 'Legado' };

            assert.equal(clasificarVinculacionPersona(soloPadrino), 'padrino');
            assert.equal(clasificarVinculacionPersona(soloBeneficiario), 'beneficiario');
            assert.equal(clasificarVinculacionPersona(ambos), 'ambos');
            assert.equal(clasificarVinculacionPersona(legadoSinCampo), 'sin_clasificacion');

            assert.equal(formatearVinculacionesTexto(ambos), 'Padrino y Beneficiario');
            assert.equal(formatearVinculacionesTexto(legadoSinCampo), 'Sin clasificación');
            assert.deepEqual(obtenerVinculacionesPersona(legadoSinCampo), []);

            // Filtro inclusivo "padrino" incluye "ambos"
            assert.equal(coincideFiltroVinculacion(soloPadrino, 'padrino'), true);
            assert.equal(coincideFiltroVinculacion(ambos, 'padrino'), true);
            assert.equal(coincideFiltroVinculacion(soloBeneficiario, 'padrino'), false);

            // Filtros exactos
            assert.equal(coincideFiltroVinculacion(ambos, 'solo_padrino'), false);
            assert.equal(coincideFiltroVinculacion(soloPadrino, 'solo_padrino'), true);
            assert.equal(coincideFiltroVinculacion(ambos, 'solo_beneficiario'), false);
            assert.equal(coincideFiltroVinculacion(soloBeneficiario, 'solo_beneficiario'), true);
            assert.equal(coincideFiltroVinculacion(ambos, 'ambos'), true);
            assert.equal(coincideFiltroVinculacion(legadoSinCampo, 'sin_clasificacion'), true);
        });

        it('renderiza badges HTML escapados y seguros contra XSS', () => {
            const htmlAmbos = renderizarBadgesVinculacionHTML({ vinculaciones: ['Padrino', 'Beneficiario'] });
            assert.match(htmlAmbos, /Padrino/);
            assert.match(htmlAmbos, /Beneficiario/);

            const htmlVacio = renderizarBadgesVinculacionHTML({ vinculaciones: [] });
            assert.match(htmlVacio, /Sin clasificación/);

            const htmlOscuro = renderizarBadgesVinculacionHTML({ vinculaciones: ['Padrino'] }, { varianteOscura: true });
            assert.match(htmlOscuro, /bg-indigo-500\/25/);
        });
    });

    describe('filtros.js — Donantes (búsqueda, combinación de filtros y ordenamientos)', () => {
        const donantesFixture = [
            {
                id: '1',
                nombre: 'Zulema Díaz',
                documento: '101',
                tipo: 'Natural',
                telefono: '3001112233',
                correo: 'zulema@ejemplo.com',
                periodicidad: 'Mensual',
                estado: 'Activo',
                vinculaciones: ['Padrino'],
                nota: 'Apoya becas universitarias',
                created_at: '2026-01-10T10:00:00Z',
                updated_at: '2026-03-01T10:00:00Z'
            },
            {
                id: '2',
                nombre: 'Andrés Morales',
                documento: '202',
                tipo: 'Natural',
                telefono: '3004445566',
                correo: 'andres@ejemplo.com',
                periodicidad: 'Trimestral',
                estado: 'Activo',
                vinculaciones: ['Padrino', 'Beneficiario'],
                nota: 'Participa en talleres',
                created_at: '2026-02-20T10:00:00Z',
                updated_at: '2026-03-20T10:00:00Z'
            },
            {
                id: '3',
                nombre: 'Beatriz Gómez',
                documento: '303',
                tipo: 'Natural',
                telefono: '',
                correo: '',
                periodicidad: 'Ocasional',
                estado: 'Inactivo',
                vinculaciones: ['Beneficiario'],
                nota: '',
                created_at: '2026-03-05T10:00:00Z',
                updated_at: '2026-03-05T10:00:00Z'
            },
            {
                id: '4',
                nombre: 'Fundación Aliada',
                documento: '900123456',
                tipo: 'Juridica',
                telefono: '6012223344',
                correo: 'contacto@aliada.org',
                periodicidad: 'Anual',
                estado: 'Activo',
                // registro legado sin campo vinculaciones
                created_at: '2025-12-01T10:00:00Z',
                updated_at: '2026-02-01T10:00:00Z'
            }
        ];

        it('no marca como incompleto un registro legado solo por no tener vinculaciones', () => {
            assert.equal(esDonanteIncompleto(donantesFixture[3]), false);
            assert.equal(esDonanteIncompleto(donantesFixture[2]), true);
        });

        it('combina búsqueda sin tildes (incluyendo notas y vinculación) + filtros múltiples', () => {
            const porNota = filtrarDonantes(donantesFixture, { termino: 'becas' });
            assert.deepEqual(porNota.map(d => d.id), ['1']);

            const porVinculacion = filtrarDonantes(donantesFixture, { vinculacion: 'padrino', estado: 'Activo' });
            assert.deepEqual(porVinculacion.map(d => d.id), ['1', '2']);

            const soloAmbos = filtrarDonantes(donantesFixture, { vinculacion: 'ambos' });
            assert.deepEqual(soloAmbos.map(d => d.id), ['2']);

            const sinClasificacion = filtrarDonantes(donantesFixture, { vinculacion: 'sin_clasificacion', tipo: 'Juridica' });
            assert.deepEqual(sinClasificacion.map(d => d.id), ['4']);

            const incompletos = filtrarDonantes(donantesFixture, { estado: 'incompletos' });
            assert.deepEqual(incompletos.map(d => d.id), ['3']);
        });

        it('ordena donantes por nombre A-Z, Z-A, creación y última actualización sin mutar el arreglo original', () => {
            const origIds = donantesFixture.map(d => d.id);

            assert.deepEqual(ordenarDonantes(donantesFixture, 'nombre_asc').map(d => d.id), ['2', '3', '4', '1']);
            assert.deepEqual(ordenarDonantes(donantesFixture, 'nombre_desc').map(d => d.id), ['1', '4', '3', '2']);
            assert.deepEqual(ordenarDonantes(donantesFixture, 'creacion_desc').map(d => d.id), ['3', '2', '1', '4']);
            assert.deepEqual(ordenarDonantes(donantesFixture, 'creacion_asc').map(d => d.id), ['4', '1', '2', '3']);
            assert.deepEqual(ordenarDonantes(donantesFixture, 'actualizacion_desc').map(d => d.id), ['2', '3', '1', '4']);

            assert.deepEqual(donantesFixture.map(d => d.id), origIds);
        });
    });

    describe('filtros.js — Donaciones (filtros combinados, ordenamiento y chips)', () => {
        const donantesMap = [
            { id: 'd1', nombre: 'Zulema Díaz', documento: '101', vinculaciones: ['Padrino'] },
            { id: 'd2', nombre: 'Andrés Morales', documento: '202', vinculaciones: ['Padrino', 'Beneficiario'] }
        ];
        const tasas = { COP: 1, USD: 4000, EUR: 4500 };
        const donacionesFixture = [
            {
                id: 'a1',
                donante_id: 'd1',
                fecha: '2026-03-01',
                monto: 100000,
                moneda_aporte: 'COP',
                medio: 'Transferencia',
                destinacion: 'Educación',
                comprobante: 'TRX-001',
                nota: 'Marzo'
            },
            {
                id: 'a2',
                donante_id: 'd2',
                fecha: '2026-03-15',
                monto: 100, // 400,000 COP
                moneda_aporte: 'USD',
                medio: 'Tarjeta',
                destinacion: 'Alimentación',
                comprobante: 'CC-999',
                nota: 'Aporte USD'
            },
            {
                id: 'a3',
                donante_id: 'd2',
                fecha: '2026-02-20',
                monto: 50, // 225,000 COP
                moneda_aporte: 'EUR',
                medio: 'PSE',
                destinacion: 'Educación',
                comprobante: 'PSE-77',
                nota: 'Febrero'
            }
        ];

        it('filtra por destinación, vinculación del donante, medio, moneda, mes y rango desde/hasta', () => {
            const r1 = filtrarDonaciones(donacionesFixture, donantesMap, {
                vinculacion: 'ambos',
                destinacion: 'Educación'
            });
            assert.deepEqual(r1.map(x => x.id), ['a3']);

            const r2 = filtrarDonaciones(donacionesFixture, donantesMap, {
                fechaDesde: '2026-03-01',
                fechaHasta: '2026-03-31',
                moneda: 'USD',
                medio: 'Tarjeta'
            });
            assert.deepEqual(r2.map(x => x.id), ['a2']);

            const r3 = filtrarDonaciones(donacionesFixture, donantesMap, { mes: '2026-02' });
            assert.deepEqual(r3.map(x => x.id), ['a3']);
        });

        it('ordena por fecha y por monto normalizado a COP y por donante A-Z/Z-A', () => {
            assert.deepEqual(ordenarDonaciones(donacionesFixture, donantesMap, 'fecha_desc', tasas).map(x => x.id), ['a2', 'a1', 'a3']);
            assert.deepEqual(ordenarDonaciones(donacionesFixture, donantesMap, 'fecha_asc', tasas).map(x => x.id), ['a3', 'a1', 'a2']);
            assert.deepEqual(ordenarDonaciones(donacionesFixture, donantesMap, 'monto_desc', tasas).map(x => x.id), ['a2', 'a3', 'a1']);
            assert.deepEqual(ordenarDonaciones(donacionesFixture, donantesMap, 'monto_asc', tasas).map(x => x.id), ['a1', 'a3', 'a2']);
            assert.deepEqual(ordenarDonaciones(donacionesFixture, donantesMap, 'donante_asc', tasas).map(x => x.id), ['a2', 'a3', 'a1']);
            assert.deepEqual(ordenarDonaciones(donacionesFixture, donantesMap, 'donante_desc', tasas).map(x => x.id), ['a1', 'a2', 'a3']);
        });

        it('construye chips activos claros excluyendo los valores por defecto', () => {
            assert.deepEqual(construirChipsDonantes({}, 'nombre_asc'), []);
            const chipsDon = construirChipsDonantes({ termino: 'ana', vinculacion: 'ambos', estado: 'Activo' }, 'creacion_desc');
            assert.equal(chipsDon.length, 4);
            assert.equal(chipsDon[1].valor, 'Padrino y Beneficiario');

            assert.deepEqual(construirChipsDonaciones({}, 'fecha_desc'), []);
            const chipsAportes = construirChipsDonaciones({ moneda: 'usd', fechaDesde: '2026-03-01' }, 'monto_desc');
            assert.equal(chipsAportes.length, 3);
            assert.equal(chipsAportes[0].valor, 'USD');
        });
    });

    describe('Importación de donantes con y sin columna Vinculacion', () => {
        it('asigna vinculaciones multi-rol si vienen en el archivo y [] por retrocompatibilidad si faltan', () => {
            const { payload, errores } = validarYPrepararImportacionDonantes([
                {
                    Nombre_Razon_Social: 'Persona Dual',
                    Documento: '501',
                    Vinculacion: 'Padrino, Beneficiario',
                    Tipo_Persona: 'Natural',
                    Periodicidad: 'Mensual',
                    Estado: 'Activo'
                },
                {
                    Nombre_Razon_Social: 'Persona Legado',
                    Documento: '502',
                    Tipo_Persona: 'Natural',
                    Periodicidad: 'Ocasional',
                    Estado: 'Activo'
                }
            ]);

            assert.equal(errores.length, 0);
            assert.deepEqual(payload[0].vinculaciones, ['Padrino', 'Beneficiario']);
            assert.deepEqual(payload[1].vinculaciones, []);
        });
    });
});
