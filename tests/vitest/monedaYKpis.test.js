import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
    TASAS_CAMBIO_DEFAULT,
    LOC_MONEDA_DEFAULT,
    normalizarACOP,
    formatearMoneda,
    formatearMonedaEstatica
} from '../../src/utils/formatters.js';
import { store } from '../../src/state/store.js';
import { actualizarKPIs } from '../../src/modules/dashboard/index.js';
import { calcularMetricasSeguimiento } from '../../src/modules/seguimiento/index.js';

function fechaRelativa(diasDelta) {
    const base = new Date();
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + diasDelta, 0, 0, 0, 0);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
}

describe('Conversión de Moneda y Cálculos de KPIs', () => {
    let origDocument;
    let origDonantes;
    let origDonaciones;
    let origRecordatorios;
    let origMoneda;

    beforeEach(() => {
        origDocument = globalThis.document;
        origDonantes = store.globalDonantes;
        origDonaciones = store.globalDonaciones;
        origRecordatorios = store.globalRecordatorios;
        origMoneda = store.monedaActual;
    });

    afterEach(() => {
        if (origDocument === undefined) delete globalThis.document;
        else globalThis.document = origDocument;
        store.globalDonantes = origDonantes;
        store.globalDonaciones = origDonaciones;
        store.globalRecordatorios = origRecordatorios;
        store.monedaActual = origMoneda;
    });

    describe('Conversión multi-moneda (COP, USD, EUR)', () => {
        it('convierte correctamente montos desde USD, EUR y COP hacia COP', () => {
            expect(normalizarACOP(100, 'USD', TASAS_CAMBIO_DEFAULT)).toBe(400000);
            expect(normalizarACOP(50, 'EUR', TASAS_CAMBIO_DEFAULT)).toBe(220000);
            expect(normalizarACOP(75000, 'COP', TASAS_CAMBIO_DEFAULT)).toBe(75000);
            expect(normalizarACOP('invalid', 'USD', TASAS_CAMBIO_DEFAULT)).toBe(0);
            expect(normalizarACOP(10, 'MONEDA_DESCONOCIDA', TASAS_CAMBIO_DEFAULT)).toBe(10);
        });

        it('formatea valores expresados en COP a moneda visual COP, USD o EUR', () => {
            const enUSD = formatearMoneda(800000, 'USD', TASAS_CAMBIO_DEFAULT, LOC_MONEDA_DEFAULT);
            expect(enUSD).toContain('200.00');

            const enEUR = formatearMoneda(440000, 'EUR', TASAS_CAMBIO_DEFAULT, LOC_MONEDA_DEFAULT);
            expect(enEUR).toContain('100');

            const estatico = formatearMonedaEstatica(150.5, 'USD', LOC_MONEDA_DEFAULT);
            expect(estatico).toContain('150.50');
        });
    });

    describe('actualizarKPIs del Dashboard', () => {
        it('calcula totales históricos, recaudo del mes filtrado, donantes activos, alertas y recordatorios en moneda activa', () => {
            const hoyISO = fechaRelativa(0);
            const ayerISO = fechaRelativa(-1);
            const mananaISO = fechaRelativa(1);
            const hace70DiasISO = fechaRelativa(-70);
            const [anioActual, mesActual] = hoyISO.split('-').map(n => parseInt(n, 10));

            store.monedaActual = 'USD';
            store.globalDonantes = [
                { id: 'd1', nombre: 'Activo Al Día', tipo: 'Natural', periodicidad: 'Mensual', estado: 'Activo' },
                { id: 'd2', nombre: 'Activo En Riesgo', tipo: 'Natural', periodicidad: 'Mensual', estado: 'Activo' },
                { id: 'd3', nombre: 'Retirado', tipo: 'Natural', periodicidad: 'Mensual', estado: 'Retirado' }
            ];
            store.globalDonaciones = [
                { id: 'a1', donante_id: 'd1', monto: 400000, moneda_aporte: 'COP', fecha: hoyISO }, // 400k COP = 100 USD
                { id: 'a2', donante_id: 'd2', monto: 100, moneda_aporte: 'USD', fecha: hace70DiasISO }, // 400k COP = 100 USD
                { id: 'a3', donante_id: 'd1', monto: 100, moneda_aporte: 'EUR', fecha: `${anioActual - 1}-05-10` } // 440k COP = 110 USD
            ];
            store.globalRecordatorios = [
                { id: 'r1', donante_id: 'd1', fecha_recordatorio: hoyISO, estado_recordatorio: 'Pendiente' },
                { id: 'r2', donante_id: 'd2', fecha_recordatorio: ayerISO, estado_recordatorio: 'Pendiente' },
                { id: 'r3', donante_id: 'd1', fecha_recordatorio: mananaISO, estado_recordatorio: 'Pendiente' },
                { id: 'r4', donante_id: 'd1', fecha_recordatorio: hoyISO, estado_recordatorio: 'Gestionado' }
            ];

            const crearEl = (val = '') => {
                const classes = new Set();
                return {
                    value: String(val),
                    innerText: '',
                    classList: {
                        add: (c) => classes.add(c),
                        remove: (c) => classes.delete(c),
                        contains: (c) => classes.has(c)
                    }
                };
            };

            const dom = {
                'kpi-total': crearEl(),
                'kpi-activos': crearEl(),
                'filtro-anio': crearEl(anioActual),
                'filtro-mes-select': crearEl(mesActual),
                'label-kpi-mes': crearEl(),
                'kpi-mes': crearEl(),
                'selector-umbral-alertas': crearEl('30'),
                'kpi-alertas': crearEl(),
                'kpi-rec-total': crearEl(),
                'kpi-rec-hoy': crearEl(),
                'kpi-rec-vencidos': crearEl(),
                'kpi-rec-proximos': crearEl(),
                'kpi-rec-gestionados': crearEl(),
                'badge-count-subtab-alertas': crearEl(),
                'badge-count-subtab-recordatorios': crearEl(),
                'badge-resumen-header': crearEl(),
                'badge-alertas-sidebar': crearEl(),
                'badge-cumpleanos-sidebar': crearEl()
            };

            globalThis.document = {
                getElementById: (id) => dom[id] || null
            };

            actualizarKPIs();

            // Total histórico: 400k + 400k + 440k = 1.240.000 COP = 310.00 USD
            expect(dom['kpi-total'].innerText).toContain('310.00');
            expect(dom['kpi-activos'].innerText).toBe(2);
            expect(dom['kpi-alertas'].innerText).toBe(1);
            expect(dom['kpi-rec-total'].innerText).toBe(4);
            expect(dom['kpi-rec-hoy'].innerText).toBe(2);
            expect(dom['kpi-rec-vencidos'].innerText).toBe(1);
            expect(dom['kpi-rec-proximos'].innerText).toBe(1);
            expect(dom['kpi-rec-gestionados'].innerText).toBe(1);
            expect(dom['badge-alertas-sidebar'].innerText).toBe(4);
        });
    });

    describe('Métricas consolidadas de seguimiento multi-moneda', () => {
        it('suma aportes en COP, USD y EUR convirtiendo correctamente al acumulado total del período', () => {
            store.globalDonantes = [
                { id: '1', nombre: 'Donante Mensual', tipo: 'Natural', periodicidad: 'Mensual', estado: 'Activo' },
                { id: '2', nombre: 'Donante Trimestral', tipo: 'Natural', periodicidad: 'Trimestral', estado: 'Activo' }
            ];
            store.globalDonaciones = [
                { id: '10', donante_id: '1', fecha: '2026-11-05', monto: 50, moneda_aporte: 'USD' }, // 200,000 COP
                { id: '11', donante_id: '2', fecha: '2026-11-12', monto: 25, moneda_aporte: 'EUR' }  // 110,000 COP
            ];

            const metricas = calcularMetricasSeguimiento('mensual', 2026, 11, 11);
            expect(metricas.totalMontoRecaudadoCOP).toBe(310000);
            expect(metricas.pctDonaron).toBe('100.0');
            expect(metricas.totalDonaron).toBe(2);
        });
    });
});
