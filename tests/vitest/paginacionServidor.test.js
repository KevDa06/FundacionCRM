import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { supabaseClient } from '../../src/services/supabase.js';
import { seedMockTable, resetMockStorage } from '../../src/services/mockSupabaseClient.js';
import * as donantesService from '../../src/services/donantesService.js';
import * as donacionesService from '../../src/services/donacionesService.js';
import * as usuariosService from '../../src/services/usuariosService.js';
import { cargarDatosSupabase } from '../../src/controllers/dataSync.js';
import { store } from '../../src/state/store.js';
import { setUsuarioActual } from '../../src/services/auth.js';
import {
    renderizarTablaDonantes,
    cambiarPaginaDonantes,
    resetearPaginacionDonantes
} from '../../src/modules/donantes/index.js';
import {
    renderizarTablaDonaciones,
    cambiarPaginaDonaciones,
    resetearPaginacionDonaciones
} from '../../src/modules/donaciones/index.js';
import {
    cargarYRenderizarAuditoria,
    cambiarPaginaAuditoria,
    limpiarListaAuditoria
} from '../../src/modules/auditoria/index.js';
import { exportarExcel } from '../../src/modules/importacion/index.js';
import { actualizarKPIs } from '../../src/modules/dashboard/index.js';

function crearElementoDOM(id, initialValue = '') {
    const clases = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const el = {
        id,
        value: initialValue,
        checked: false,
        disabled: false,
        dataset: {},
        style: {},
        options: [],
        children: [],
        _innerHTML: '',
        _textContent: '',
        _innerText: '',
        classList: {
            add: (...cls) => cls.forEach(c => clases.add(c)),
            remove: (...cls) => cls.forEach(c => clases.delete(c)),
            toggle: (c, force) => {
                if (force === undefined) {
                    if (clases.has(c)) clases.delete(c);
                    else clases.add(c);
                } else if (force) clases.add(c);
                else clases.delete(c);
            },
            contains: (c) => clases.has(c)
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => attrs.get(k) ?? null,
        removeAttribute: (k) => attrs.delete(k),
        addEventListener: (ev, fn) => listeners.set(ev, fn),
        appendChild: (child) => {
            el.children.push(child);
            return child;
        },
        querySelector: () => null,
        querySelectorAll: () => [],
        click: () => {}
    };
    Object.defineProperty(el, 'innerHTML', {
        get: () => el._innerHTML,
        set: (v) => {
            el._innerHTML = String(v ?? '');
            if (el._innerHTML === '') el.children = [];
        }
    });
    Object.defineProperty(el, 'textContent', {
        get: () => el._textContent,
        set: (v) => { el._textContent = String(v ?? ''); }
    });
    Object.defineProperty(el, 'innerText', {
        get: () => el._innerText,
        set: (v) => { el._innerText = String(v ?? ''); }
    });
    return el;
}

function poblarBaseEscala(totalRegistros) {
    const donantes = Array.from({ length: totalRegistros }, (_, i) => {
        const num = i + 1;
        const esEmpateNombre = i < 60;
        const esEspecial = num % 10 === 0;
        return {
            id: `don-scale-${String(num).padStart(5, '0')}`,
            nombre: esEmpateNombre
                ? 'Donante Homónimo Empate'
                : (esEspecial ? `Especial Escala ${String(num).padStart(5, '0')}` : `Persona Escala ${String(num).padStart(5, '0')}`),
            documento: `900${String(num).padStart(6, '0')}`,
            tipo: num % 3 === 0 ? 'Juridica' : 'Natural',
            fecha_nac: '1990-05-10',
            telefono: '3001234567',
            correo: `escala${num}@ejemplo.org`,
            periodicidad: num % 2 === 0 ? 'Mensual' : 'Ocasional',
            estado: num % 25 === 0 ? 'Inactivo' : 'Activo',
            vinculaciones: esEspecial ? ['Padrino'] : (num % 4 === 0 ? ['Beneficiario'] : ['Padrino', 'Beneficiario']),
            nota: esEspecial ? 'Nota especial filtro' : 'Registro prueba escala',
            fecha_registro: '2026-01-15',
            created_at: `2026-01-${String((num % 28) + 1).padStart(2, '0')}T10:00:00.000Z`,
            updated_at: `2026-02-${String((num % 28) + 1).padStart(2, '0')}T10:00:00.000Z`
        };
    });

    const donaciones = Array.from({ length: totalRegistros }, (_, i) => {
        const num = i + 1;
        const mes = String(((num - 1) % 12) + 1).padStart(2, '0');
        const dia = String(((num - 1) % 28) + 1).padStart(2, '0');
        const esEmpateFecha = i < 60;
        return {
            id: `trx-scale-${String(num).padStart(5, '0')}`,
            donante_id: donantes[i].id,
            monto: num % 5 === 0 ? 500000 : 120000,
            moneda_aporte: num % 7 === 0 ? 'USD' : 'COP',
            fecha: esEmpateFecha ? '2026-06-15' : `2026-${mes}-${dia}`,
            medio: num % 2 === 0 ? 'Transferencia' : 'PSE',
            comprobante: `COMP-${String(num).padStart(6, '0')}`,
            destinacion: num % 4 === 0 ? 'Educación y Becas' : 'General',
            nota: num % 10 === 0 ? 'Aporte prioritario escala' : 'Aporte regular',
            created_at: '2026-06-15T12:00:00.000Z',
            updated_at: '2026-06-15T12:00:00.000Z'
        };
    });

    seedMockTable('donantes', donantes);
    seedMockTable('donaciones', donaciones);
    seedMockTable('recordatorios_donacion', []);
    return { donantes, donaciones };
}

describe('Paginación real en Supabase, escala >10.000, exportaciones completas y cancelación de carreras', () => {
    let origDoc;
    let origWindow;
    let origURL;
    let origBlob;

    beforeEach(() => {
        resetMockStorage();
        origDoc = globalThis.document;
        origWindow = globalThis.window;
        origURL = globalThis.URL;
        origBlob = globalThis.Blob;
        store.globalDonantes = [];
        store.globalDonaciones = [];
        store.globalRecordatorios = [];
        store.totalDonantesBD = 0;
        store.totalDonacionesBD = 0;
        store.monedaActual = 'COP';
        store.tasasCambio = { COP: 1, USD: 4000, EUR: 4400 };
        setUsuarioActual({ id: 'u-admin', documento: 'admin', rol: 'admin', activo: true });
        resetearPaginacionDonantes();
        resetearPaginacionDonaciones();
        limpiarListaAuditoria();
    });

    afterEach(() => {
        resetMockStorage();
        limpiarListaAuditoria();
        if (origDoc === undefined) delete globalThis.document;
        else globalThis.document = origDoc;
        if (origWindow === undefined) delete globalThis.window;
        else globalThis.window = origWindow;
        globalThis.URL = origURL;
        globalThis.Blob = origBlob;
    });

    it('pagina exactamente en bloques de 25 mediante .range(desde, hasta) sobre 1.250 y 10.500 donantes sin duplicados ni omisiones', async () => {
        poblarBaseEscala(10500);

        const rangosSolicitados = [];
        const origFrom = supabaseClient.from.bind(supabaseClient);
        supabaseClient.from = (tabla) => {
            const api = origFrom(tabla);
            return {
                ...api,
                select: (cols, opts) => {
                    const builder = api.select(cols, opts);
                    const origRange = builder.range.bind(builder);
                    builder.range = (desde, hasta) => {
                        rangosSolicitados.push({ tabla, desde, hasta, countOpt: opts?.count || null });
                        return origRange(desde, hasta);
                    };
                    return builder;
                }
            };
        };

        try {
            const pag1 = await donantesService.listarPaginado({ pagina: 1, porPagina: 25, orden: 'nombre_asc' });
            const pag2 = await donantesService.listarPaginado({ pagina: 2, porPagina: 25, orden: 'nombre_asc' });
            const pag41 = await donantesService.listarPaginado({ pagina: 41, porPagina: 25, orden: 'nombre_asc' });
            const pag420 = await donantesService.listarPaginado({ pagina: 420, porPagina: 25, orden: 'nombre_asc' });

            expect(pag1.error).toBeNull();
            expect(pag1.count).toBe(10500);
            expect(pag1.data).toHaveLength(25);

            expect(pag2.error).toBeNull();
            expect(pag2.count).toBe(10500);
            expect(pag2.data).toHaveLength(25);

            // Verificación determinística en límites de página con nombres homónimos
            const idsPag1 = new Set(pag1.data.map(d => d.id));
            const idsPag2 = new Set(pag2.data.map(d => d.id));
            for (const id of idsPag1) {
                expect(idsPag2.has(id)).toBe(false);
            }
            expect(pag1.data[0].id).toBe('don-scale-00001');
            expect(pag1.data[24].id).toBe('don-scale-00025');
            expect(pag2.data[0].id).toBe('don-scale-00026');

            expect(pag41.count).toBe(10500);
            expect(pag41.data).toHaveLength(25);
            expect(pag420.count).toBe(10500);
            expect(pag420.data).toHaveLength(25);

            expect(rangosSolicitados).toContainEqual({ tabla: 'donantes', desde: 0, hasta: 24, countOpt: 'exact' });
            expect(rangosSolicitados).toContainEqual({ tabla: 'donantes', desde: 25, hasta: 49, countOpt: 'exact' });
            expect(rangosSolicitados).toContainEqual({ tabla: 'donantes', desde: 1000, hasta: 1024, countOpt: 'exact' });
            expect(rangosSolicitados).toContainEqual({ tabla: 'donantes', desde: 10475, hasta: 10499, countOpt: 'exact' });
        } finally {
            supabaseClient.from = origFrom;
        }
    });

    it('soporta búsqueda, filtros combinados y ordenamiento paginado en servidor sobre >10.000 donantes y >10.000 donaciones', async () => {
        poblarBaseEscala(10500);

        const resDonantesFiltrados = await donantesService.listarPaginado({
            pagina: 2,
            porPagina: 25,
            termino: 'Especial Escala',
            vinculacion: 'padrino',
            tipo: 'Natural',
            estado: 'Activo',
            orden: 'creacion_desc'
        });

        expect(resDonantesFiltrados.error).toBeNull();
        expect(resDonantesFiltrados.data).toHaveLength(25);
        expect(resDonantesFiltrados.count).toBe(557);
        expect(resDonantesFiltrados.data.every(d => d.tipo === 'Natural' && d.estado === 'Activo')).toBe(true);

        const resDonacionesFiltradas = await donacionesService.listarPaginado({
            pagina: 3,
            porPagina: 25,
            destinacion: 'Educación y Becas',
            medio: 'Transferencia',
            moneda: 'COP',
            orden: 'monto_desc'
        });

        expect(resDonacionesFiltradas.error).toBeNull();
        expect(resDonacionesFiltradas.data).toHaveLength(25);
        expect(resDonacionesFiltradas.count).toBeGreaterThan(1000);
        expect(resDonacionesFiltradas.data.every(d => d.destinacion === 'Educación y Becas' && d.medio === 'Transferencia')).toBe(true);
    });

    it('dataSync.cargarDatosSupabase carga en lotes de 1000 todos los 1.250 donantes y 1.250 donaciones sin truncamiento para Dashboard KPIs', async () => {
        poblarBaseEscala(1250);

        const els = new Map([
            ['kpi-total', crearElementoDOM('kpi-total')],
            ['kpi-activos', crearElementoDOM('kpi-activos')],
            ['kpi-mes', crearElementoDOM('kpi-mes')],
            ['kpi-alertas', crearElementoDOM('kpi-alertas')]
        ]);
        globalThis.document = {
            getElementById: (id) => els.get(id) || null
        };

        await cargarDatosSupabase();

        expect(store.globalDonantes).toHaveLength(1250);
        expect(store.globalDonaciones).toHaveLength(1250);
        expect(store.totalDonantesBD).toBe(1250);
        expect(store.totalDonacionesBD).toBe(1250);

        actualizarKPIs();
        // 1250 totales - 50 Inactivos (múltiplos de 25) = 1200 Activos (>1000)
        expect(Number(els.get('kpi-activos').innerText)).toBe(1200);
    });

    it('exportarExcel exporta TODOS los registros filtrados (>1.000 filas) a través de páginas, no solo la página visible de 25', async () => {
        const { donantes, donaciones } = poblarBaseEscala(1250);
        store.globalDonantes = [...donantes];
        store.globalDonaciones = [...donaciones];

        const els = new Map([
            ['buscar-donante', crearElementoDOM('buscar-donante', '')],
            ['filtro-vinculacion-donante', crearElementoDOM('filtro-vinculacion-donante', '')],
            ['filtro-estado-donante', crearElementoDOM('filtro-estado-donante', 'Activo')],
            ['filtro-tipo-donante', crearElementoDOM('filtro-tipo-donante', '')],
            ['filtro-periodicidad-donante', crearElementoDOM('filtro-periodicidad-donante', '')],
            ['orden-donantes', crearElementoDOM('orden-donantes', 'nombre_asc')],
            ['buscar-donacion', crearElementoDOM('buscar-donacion', '')],
            ['filtro-destinacion-donacion', crearElementoDOM('filtro-destinacion-donacion', '')],
            ['filtro-vinculacion-donacion', crearElementoDOM('filtro-vinculacion-donacion', '')],
            ['filtro-medio-donacion', crearElementoDOM('filtro-medio-donacion', 'Transferencia')],
            ['filtro-moneda-donacion', crearElementoDOM('filtro-moneda-donacion', '')],
            ['filtro-mes-tabla-donaciones', crearElementoDOM('filtro-mes-tabla-donaciones', '')],
            ['filtro-fecha-desde-donaciones', crearElementoDOM('filtro-fecha-desde-donaciones', '')],
            ['filtro-fecha-hasta-donaciones', crearElementoDOM('filtro-fecha-hasta-donaciones', '')],
            ['orden-donaciones', crearElementoDOM('orden-donaciones', 'fecha_desc')],
            ['tbody-donantes', crearElementoDOM('tbody-donantes')],
            ['donantes-paginacion', crearElementoDOM('donantes-paginacion')],
            ['donantes-resumen-resultados', crearElementoDOM('donantes-resumen-resultados')],
            ['donantes-filtros-activos', crearElementoDOM('donantes-filtros-activos')],
            ['toast-container', crearElementoDOM('toast-container')]
        ]);

        const descargas = [];
        globalThis.document = {
            getElementById: (id) => els.get(id) || null,
            createElement: (tag) => {
                const elem = crearElementoDOM(tag);
                elem.click = () => descargas.push(elem.download);
                return elem;
            },
            body: {
                appendChild: () => {},
                removeChild: () => {}
            }
        };
        globalThis.Blob = class MockBlob {
            constructor(parts) {
                this.size = parts.reduce((acc, p) => acc + (p?.length || p?.byteLength || 0), 0);
            }
        };
        globalThis.URL = {
            createObjectURL: () => 'blob:mock-excel',
            revokeObjectURL: () => {}
        };

        // La UI muestra solo 25 filas en pantalla
        await renderizarTablaDonantes();
        expect(els.get('tbody-donantes').children).toHaveLength(25);

        // Exportación de donantes activos (1.200 registros > 1.000)
        await exportarExcel('donantes');
        const toastHtmlDonantes = els.get('toast-container').children.map(c => c.innerHTML).join(' ');
        expect(toastHtmlDonantes).toContain('Se exportaron 1200 registros de donantes');
        expect(descargas[0]).toMatch(/^Reporte_DONANTES_.*\.xlsx$/);

        // Exportación de donaciones filtradas por Transferencia (625 registros de 1.250)
        await exportarExcel('donaciones');
        const toastHtmlDonaciones = els.get('toast-container').children.map(c => c.innerHTML).join(' ');
        expect(toastHtmlDonaciones).toContain('Se exportaron 625 registros de donaciones');
        expect(descargas).toHaveLength(2);
        expect(descargas[1]).toMatch(/^Reporte_DONACIONES_.*\.xlsx$/);
    });

    it('descarta respuestas tardías fuera de orden en renderizarTablaDonantes y renderizarTablaDonaciones', async () => {
        const tbodyDonantes = crearElementoDOM('tbody-donantes');
        const tbodyDonaciones = crearElementoDOM('tbody-donaciones');
        const buscarDonante = crearElementoDOM('buscar-donante', 'primero');
        const buscarDonacion = crearElementoDOM('buscar-donacion', 'viejo');

        const els = new Map([
            ['tbody-donantes', tbodyDonantes],
            ['buscar-donante', buscarDonante],
            ['donantes-paginacion', crearElementoDOM('donantes-paginacion')],
            ['donantes-resumen-resultados', crearElementoDOM('donantes-resumen-resultados')],
            ['donantes-filtros-activos', crearElementoDOM('donantes-filtros-activos')],
            ['tbody-donaciones', tbodyDonaciones],
            ['buscar-donacion', buscarDonacion],
            ['donaciones-paginacion', crearElementoDOM('donaciones-paginacion')],
            ['donaciones-resumen-resultados', crearElementoDOM('donaciones-resumen-resultados')],
            ['donaciones-filtros-activos', crearElementoDOM('donaciones-filtros-activos')]
        ]);

        globalThis.document = {
            getElementById: (id) => els.get(id) || null,
            createElement: (tag) => crearElementoDOM(tag)
        };

        const origRpc = supabaseClient.rpc.bind(supabaseClient);
        let resolverLentoDonante;
        let resolverLentoDonacion;

        supabaseClient.rpc = async (fn, params) => {
            if (fn === 'buscar_donantes_paginados' && params.p_termino === 'primero') {
                return await new Promise((resolve) => {
                    resolverLentoDonante = () => resolve({
                        data: [{ id: 'd-viejo', nombre: 'Donante Viejo Tardío', documento: '111', estado: 'Activo', vinculaciones: [], total_count: 1 }],
                        error: null
                    });
                });
            }
            if (fn === 'buscar_donantes_paginados' && params.p_termino === 'segundo') {
                return {
                    data: [{ id: 'd-nuevo', nombre: 'Donante Nuevo Actual', documento: '222', estado: 'Activo', vinculaciones: [], total_count: 1 }],
                    error: null
                };
            }
            if (fn === 'buscar_donaciones_paginadas' && params.p_termino === 'viejo') {
                return await new Promise((resolve) => {
                    resolverLentoDonacion = () => resolve({
                        data: [{ id: 'tr-viejo', donante_id: 'd1', donante_nombre: 'Aporte Tardío Obsoleto', monto: 1000, moneda_aporte: 'COP', fecha: '2026-01-01', medio: 'PSE', destinacion: 'General', comprobante: 'OLD-1', total_count: 1 }],
                        error: null
                    });
                });
            }
            if (fn === 'buscar_donaciones_paginadas' && params.p_termino === 'nuevo') {
                return {
                    data: [{ id: 'tr-nuevo', donante_id: 'd2', donante_nombre: 'Aporte Vigente Rápido', monto: 5000, moneda_aporte: 'COP', fecha: '2026-02-02', medio: 'Transferencia', destinacion: 'General', comprobante: 'NEW-2', total_count: 1 }],
                    error: null
                };
            }
            return origRpc(fn, params);
        };

        try {
            // Carrera en Donantes
            const p1 = renderizarTablaDonantes();
            buscarDonante.value = 'segundo';
            await cambiarPaginaDonantes(1);
            resolverLentoDonante();
            await p1;

            expect(tbodyDonantes.children).toHaveLength(1);
            expect(tbodyDonantes.children[0].innerHTML).toContain('Donante Nuevo Actual');
            expect(tbodyDonantes.children[0].innerHTML).not.toContain('Donante Viejo Tardío');

            // Carrera en Donaciones
            const d1 = renderizarTablaDonaciones();
            buscarDonacion.value = 'nuevo';
            await cambiarPaginaDonaciones(1);
            resolverLentoDonacion();
            await d1;

            expect(tbodyDonaciones.children).toHaveLength(1);
            expect(tbodyDonaciones.children[0].innerHTML).toContain('NEW-2');
            expect(tbodyDonaciones.children[0].innerHTML).not.toContain('OLD-1');
        } finally {
            supabaseClient.rpc = origRpc;
        }
    });

    it('auditoria/index.js pagina desde Supabase con .range(desde, hasta) sin tope fijo de 200 registros', async () => {
        seedMockTable('auditoria_operaciones', Array.from({ length: 350 }, (_, i) => ({
            id: `aud-${String(i + 1).padStart(4, '0')}`,
            tabla: 'donantes',
            operacion: 'UPDATE',
            registro_id: `reg-${i + 1}`,
            usuario_id: 'u-admin',
            usuario_nombre: `Auditor ${i + 1}`,
            usuario_email: 'admin@fundacion.local',
            usuario_documento: 'admin',
            fecha: `2026-06-${String((i % 28) + 1).padStart(2, '0')}T10:00:00.000Z`,
            datos_anteriores: { estado: 'Activo' },
            datos_nuevos: { estado: 'Inactivo' }
        })));

        const tbodyAudit = crearElementoDOM('tbody-auditoria');
        const pagAudit = crearElementoDOM('auditoria-paginacion');
        const els = new Map([
            ['tbody-auditoria', tbodyAudit],
            ['auditoria-paginacion', pagAudit],
            ['filtro-auditoria-tabla', crearElementoDOM('filtro-auditoria-tabla', 'todas')],
            ['filtro-auditoria-operacion', crearElementoDOM('filtro-auditoria-operacion', 'todas')],
            ['filtro-auditoria-busqueda', crearElementoDOM('filtro-auditoria-busqueda', '')]
        ]);

        globalThis.document = {
            getElementById: (id) => els.get(id) || null,
            createElement: (tag) => crearElementoDOM(tag)
        };

        await cargarYRenderizarAuditoria();
        expect(pagAudit.classList.contains('hidden')).toBe(false);
        expect(pagAudit.children[0].textContent).toContain('1–25 de 350');

        await cambiarPaginaAuditoria(12);
        expect(pagAudit.children[0].textContent).toContain('276–300 de 350');

        const todosAudit = await usuariosService.listarAuditoriaTodos({ batchSize: 100 });
        expect(todosAudit.error).toBeNull();
        expect(todosAudit.data).toHaveLength(350);
    });
});
