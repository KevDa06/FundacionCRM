import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    validarEmail,
    validarTelefono,
    validarDocumentoIdentidad,
    validarMontoImportacion,
    validarMonedaImportacion,
    validarFechaImportacion
} from '../../src/utils/validation.js';
import {
    esFechaValida,
    esFechaFutura,
    normalizarFechaNacimiento
} from '../../src/utils/dates.js';
import { sanearDatosDonante } from '../../src/services/donantesService.js';
import { store } from '../../src/state/store.js';
import { setUsuarioActual, limpiarUsuarioActual } from '../../src/services/auth.js';
import { guardarDonante } from '../../src/modules/donantes/index.js';
import { guardarDonacion, poblarSelectDonantes } from '../../src/modules/donaciones/index.js';

function crearMockDom(valores = {}) {
    const elementos = new Map();
    for (const [id, val] of Object.entries(valores)) {
        elementos.set(id, {
            id,
            value: val,
            innerText: '',
            innerHTML: '',
            textContent: '',
            disabled: false,
            required: false,
            noValidate: false,
            dataset: {},
            options: [{ value: 'General', textContent: 'General' }],
            classList: {
                add: vi.fn(),
                remove: vi.fn(),
                toggle: vi.fn(),
                contains: vi.fn(() => false)
            },
            setAttribute: vi.fn(),
            removeAttribute: vi.fn(),
            addEventListener: vi.fn(),
            querySelector: vi.fn(() => null),
            querySelectorAll: vi.fn(() => []),
            appendChild: vi.fn(),
            focus: vi.fn(),
            select: vi.fn()
        });
    }

    const fakeDoc = {
        body: {
            appendChild: vi.fn()
        },
        getElementById: (id) => elementos.get(id) || null,
        createElement: (tag) => ({
            tagName: tag.toUpperCase(),
            value: '',
            textContent: '',
            className: '',
            innerHTML: '',
            style: {},
            classList: {
                add: vi.fn(),
                remove: vi.fn(),
                toggle: vi.fn(),
                contains: vi.fn(() => false)
            },
            setAttribute: vi.fn(),
            addEventListener: vi.fn(),
            querySelector: vi.fn(() => null),
            querySelectorAll: vi.fn(() => []),
            appendChild: vi.fn(),
            remove: vi.fn()
        }),
        addEventListener: vi.fn()
    };

    return { elementos, fakeDoc };
}

describe('Validaciones de Donantes y Donaciones', () => {
    let origDocument;
    let origWindow;
    let origDonantes;
    let origDonaciones;

    beforeEach(() => {
        origDocument = globalThis.document;
        origWindow = globalThis.window;
        origDonantes = store.globalDonantes;
        origDonaciones = store.globalDonaciones;
        store.editandoDonanteId = null;
        store.editandoDonacionId = null;
        store.guardandoDonante = false;
        store.guardandoDonacion = false;
    });

    afterEach(() => {
        if (origDocument === undefined) delete globalThis.document;
        else globalThis.document = origDocument;
        if (origWindow === undefined) delete globalThis.window;
        else globalThis.window = origWindow;
        store.globalDonantes = origDonantes;
        store.globalDonaciones = origDonaciones;
        limpiarUsuarioActual();
    });

    describe('Reglas unitarias de donantes', () => {
        it('valida correos válidos y rechaza formatos malformados o con espacios', () => {
            expect(validarEmail('contacto@fundacion.org')).toBe(true);
            expect(validarEmail('nombre.apellido+tag@sub.dominio.co')).toBe(true);
            expect(validarEmail('')).toBe(true);
            expect(validarEmail('sin-arroba.com')).toBe(false);
            expect(validarEmail('correo..doble@dominio.com')).toBe(false);
            expect(validarEmail('con espacio@dominio.com')).toBe(false);
            expect(validarEmail('usuario@dominio')).toBe(false);
        });

        it('valida teléfonos colombianos e internacionales y rechaza caracteres ilegales o longitudes fuera de rango', () => {
            expect(validarTelefono('+57 310 555 1234')).toBe(true);
            expect(validarTelefono('(601) 456-7890')).toBe(true);
            expect(validarTelefono('3001234567')).toBe(true);
            expect(validarTelefono('12345')).toBe(false);
            expect(validarTelefono('1234567890123456')).toBe(false);
            expect(validarTelefono('310-ABC-1234')).toBe(false);
            expect(validarTelefono('(601) (234)')).toBe(false);
            expect(validarTelefono(')601(2345678')).toBe(false);
        });

        it('valida documentos de identidad y sanea documentos vacíos a null para PostgreSQL', () => {
            expect(validarDocumentoIdentidad('1020304050')).toBe(true);
            expect(validarDocumentoIdentidad('900.123.456-1')).toBe(true);
            expect(validarDocumentoIdentidad('12')).toBe(false);
            expect(validarDocumentoIdentidad('')).toBe(false);
            expect(validarDocumentoIdentidad('A'.repeat(26))).toBe(false);

            const saneado = sanearDatosDonante({
                nombre: '  ',
                documento: '   ',
                telefono: '  +57 3001112233  ',
                correo: '  test@fundacion.org  ',
                campoNoPermitido: 'hack'
            });
            expect(saneado.nombre).toBe('Sin registrar');
            expect(saneado.documento).toBeNull();
            expect(saneado.telefono).toBe('+57 3001112233');
            expect(saneado.correo).toBe('test@fundacion.org');
            expect(saneado.campoNoPermitido).toBeUndefined();
        });

        it('valida fechas de nacimiento normales y sin año y rechaza fechas inexistentes o futuras', () => {
            expect(esFechaValida('2024-02-29')).toBe(true);
            expect(esFechaValida('2025-02-29')).toBe(false);
            expect(normalizarFechaNacimiento('----01-18')).toBe('1904-01-18');
            expect(normalizarFechaNacimiento('2999-01-01')).toBeNull();
            expect(esFechaFutura('2999-12-31')).toBe(true);
            expect(esFechaFutura('2020-01-01')).toBe(false);
        });
    });

    describe('Reglas unitarias de donaciones', () => {
        it('valida montos finitos positivos y rechaza cero, negativos, NaN y textos inválidos', () => {
            expect(validarMontoImportacion(250000)).toEqual({ valido: true, monto: 250000, motivo: '' });
            expect(validarMontoImportacion('$ 1.500.000')).toEqual({ valido: true, monto: 1500000, motivo: '' });
            expect(validarMontoImportacion('1,250.50')).toEqual({ valido: true, monto: 1250.5, motivo: '' });

            expect(validarMontoImportacion(0).valido).toBe(false);
            expect(validarMontoImportacion(-500).valido).toBe(false);
            expect(validarMontoImportacion(Infinity).valido).toBe(false);
            expect(validarMontoImportacion(NaN).valido).toBe(false);
            expect(validarMontoImportacion('=100+200').valido).toBe(false);
        });

        it('valida monedas permitidas COP, USD y EUR y fechas válidas de donación', () => {
            expect(validarMonedaImportacion('')).toEqual({ valido: true, moneda: 'COP', motivo: '' });
            expect(validarMonedaImportacion('usd')).toEqual({ valido: true, moneda: 'USD', motivo: '' });
            expect(validarMonedaImportacion('EUR')).toEqual({ valido: true, moneda: 'EUR', motivo: '' });
            expect(validarMonedaImportacion('BTC').valido).toBe(false);

            expect(validarFechaImportacion('15/03/2026')).toEqual({ valido: true, fecha: '2026-03-15', motivo: '' });
            expect(validarFechaImportacion('2026-02-30').valido).toBe(false);
        });
    });

    describe('Flujos de validación en guardarDonante y guardarDonacion', () => {
        it('guardarDonante bloquea documentos duplicados en memoria antes de persistir', async () => {
            setUsuarioActual({ id: 'u-op', rol: 'operador', activo: true });
            store.globalDonantes = [
                { id: 'd-1', nombre: 'Donante Existente', documento: '1020304050', estado: 'Activo' }
            ];

            const { elementos, fakeDoc } = crearMockDom({
                'form-donante': '',
                'donante-nombre': 'Nuevo Donante',
                'donante-documento': '1.020.304.050',
                'donante-fecha-nac': '1990-05-10',
                'donante-telefono': '3001234567',
                'donante-correo': 'nuevo@ejemplo.com'
            });
            globalThis.document = fakeDoc;

            await guardarDonante();
            expect(elementos.get('donante-documento').focus).toHaveBeenCalledTimes(1);
            expect(store.guardandoDonante).toBe(false);
        });

        it('guardarDonacion rechaza montos <= 0 y fechas futuras', async () => {
            setUsuarioActual({ id: 'u-op', rol: 'operador', activo: true });
            store.globalDonantes = [
                { id: 'd-1', nombre: 'Donante Activo', documento: '111222', estado: 'Activo' }
            ];

            const { elementos, fakeDoc } = crearMockDom({
                'form-donacion': '',
                'donacion-donante': 'd-1',
                'donacion-donante-buscar': 'Donante Activo (111222)',
                'donacion-donante-lista': '',
                'btn-toggle-donacion-donante': '',
                'btn-limpiar-donacion-donante': '',
                'donacion-monto': '-100',
                'donacion-fecha': '2099-01-01',
                'donacion-destinacion': 'General'
            });
            globalThis.document = fakeDoc;
            poblarSelectDonantes('d-1');

            await guardarDonacion();
            expect(store.guardandoDonacion).toBe(false);

            elementos.get('donacion-monto').value = '50000';
            await guardarDonacion();
            expect(elementos.get('donacion-fecha').focus).toHaveBeenCalledTimes(1);
            expect(store.guardandoDonacion).toBe(false);
        });
    });
});
