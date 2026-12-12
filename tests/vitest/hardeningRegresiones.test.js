import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
    resolverConfiguracionEntorno,
    esCredencialSupabaseReal,
    esClavePrivilegiadaSupabase,
    supabaseClient
} from '../../src/services/supabase.js';
import { avanzarSesionEpoch, setUsuarioActual, limpiarUsuarioActual } from '../../src/services/auth.js';
import { store } from '../../src/state/store.js';
import { cargarDatosSupabase } from '../../src/controllers/dataSync.js';
import * as donacionesService from '../../src/services/donacionesService.js';
import * as recordatoriosService from '../../src/services/recordatoriosService.js';
import * as donantesService from '../../src/services/donantesService.js';
import {
    finalizarImportacionDonantes,
    getErroresImportacion
} from '../../src/modules/importacion/index.js';
import {
    validateRows,
    importValidRows,
    resetearEstadoImportacionDonaciones
} from '../../src/modules/importacion/importacionDonaciones.js';
import {
    CLAVES_MOCK_LOCALSTORAGE,
    restablecerDatosLocalesDesdeUI
} from '../../src/components/dbConfigModal.js';
import * as usuariosService from '../../src/services/usuariosService.js';
import * as destinacionesService from '../../src/services/destinacionesService.js';
import { cargarDestinaciones } from '../../src/modules/destinaciones/index.js';
import { cargarYRenderizarUsuarios, getListaUsuarios } from '../../src/modules/usuarios/index.js';
import { cargarYRenderizarAuditoria } from '../../src/modules/auditoria/index.js';
import * as toast from '../../src/components/toast.js';
import { cerrarSesion, hayBloqueoLocal, verificarPassword, limpiarDatosSesion } from '../../src/controllers/session.js';
import { renderizarTablaRecordatorios } from '../../src/modules/retencion/recordatorios.js';
import { mostrarModalResumenInicio, cambiarTabResumen } from '../../src/modules/retencion/resumenModal.js';
import { setListaAuditoria, renderizarTablaAuditoria, getListaAuditoria } from '../../src/modules/auditoria/index.js';
import { paginarLista } from '../../src/utils/paginacion.js';

function crearElementoMock(id = '', initialValue = '') {
    const clases = new Set();
    const attrs = new Map();
    const listeners = new Map();
    const el = {
        id,
        value: initialValue,
        innerText: '',
        innerHTML: '',
        textContent: '',
        disabled: false,
        title: '',
        dataset: {},
        children: [],
        style: {},
        classList: {
            add: (...tokens) => tokens.forEach((t) => clases.add(t)),
            remove: (...tokens) => tokens.forEach((t) => clases.delete(t)),
            toggle: (t, force) => {
                if (force === true) clases.add(t);
                else if (force === false) clases.delete(t);
                else if (clases.has(t)) clases.delete(t);
                else clases.add(t);
            },
            contains: (t) => clases.has(t)
        },
        setAttribute: (k, v) => attrs.set(k, String(v)),
        getAttribute: (k) => attrs.get(k) ?? null,
        addEventListener: (ev, cb) => {
            if (!listeners.has(ev)) listeners.set(ev, []);
            listeners.get(ev).push(cb);
        },
        removeEventListener: (ev, cb) => {
            const arr = listeners.get(ev);
            if (!arr) return;
            const idx = arr.indexOf(cb);
            if (idx !== -1) arr.splice(idx, 1);
        },
        dispatchClick: (target) => {
            const arr = listeners.get('click') || [];
            arr.forEach((cb) => cb({ target }));
        },
        appendChild: (child) => {
            el.children.push(child);
            return child;
        },
        focus: vi.fn(),
        reset: vi.fn()
    };
    return el;
}

function crearStorageMock(initial = {}) {
    const map = new Map(Object.entries(initial));
    return {
        getItem: (k) => (map.has(k) ? map.get(k) : null),
        setItem: (k, v) => map.set(k, String(v)),
        removeItem: (k) => map.delete(k),
        clear: () => map.clear(),
        _map: map
    };
}

describe('Regresiones de Endurecimiento, Integridad y Rendimiento', () => {
    let origWindow;
    let origDocument;
    let origLocalStorage;
    let origSessionStorage;

    beforeEach(() => {
        origWindow = globalThis.window;
        origDocument = globalThis.document;
        origLocalStorage = globalThis.localStorage;
        origSessionStorage = globalThis.sessionStorage;
        limpiarUsuarioActual();
        resetearEstadoImportacionDonaciones();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        limpiarUsuarioActual();
        resetearEstadoImportacionDonaciones();
        if (origWindow === undefined) delete globalThis.window;
        else globalThis.window = origWindow;
        if (origDocument === undefined) delete globalThis.document;
        else globalThis.document = origDocument;
        if (origLocalStorage === undefined) delete globalThis.localStorage;
        else globalThis.localStorage = origLocalStorage;
        if (origSessionStorage === undefined) delete globalThis.sessionStorage;
        else globalThis.sessionStorage = origSessionStorage;
    });

    describe('1. Separación estricta producción vs Mock y rechazo de llaves privilegiadas', () => {
        it('rechaza activación automática del Mock e ignora overrides locales en producción estricta', () => {
            const cfg = resolverConfiguracionEntorno({
                isProd: true,
                isDev: false,
                isTest: false,
                envUrl: '',
                envKey: '',
                envEnableMock: 'false',
                customUrl: 'https://override-proyecto.supabase.co',
                customKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.publicAnonKeyTestToken123',
                forceMock: true
            });

            expect(cfg.isReal).toBe(false);
            expect(cfg.allowMock).toBe(false);
            expect(cfg.source).toBe('none');
            expect(cfg.initError).toBeTruthy();
        });

        it('acepta Mock en producción únicamente con VITE_ENABLE_MOCK="true" explícito', () => {
            const cfg = resolverConfiguracionEntorno({
                isProd: true,
                isDev: false,
                isTest: false,
                envUrl: '',
                envKey: '',
                envEnableMock: 'true'
            });

            expect(cfg.allowMock).toBe(true);
            expect(cfg.source).toBe('env_mock');
            expect(cfg.initError).toBeNull();
        });

        it('rechaza llaves service_role y sb_secret_ tanto en JWT como por prefijo', () => {
            const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
            const servicePayloadB64 = Buffer.from(JSON.stringify({ role: 'service_role', iss: 'supabase' })).toString('base64url');
            const serviceJwt = `${headerB64}.${servicePayloadB64}.firma_invalida`;
            const anonPayloadB64 = Buffer.from(JSON.stringify({ role: 'anon', iss: 'supabase' })).toString('base64url');
            const anonJwt = `${headerB64}.${anonPayloadB64}.firma_publica`;

            expect(esClavePrivilegiadaSupabase(serviceJwt)).toBe(true);
            expect(esClavePrivilegiadaSupabase('sb_secret_' + 'abcdef1234567890')).toBe(true);
            expect(esCredencialSupabaseReal('https://mi-proyecto.supabase.co', serviceJwt)).toBe(false);
            expect(esCredencialSupabaseReal('https://mi-proyecto.supabase.co', 'sb_secret_' + 'abcdef1234567890')).toBe(false);
            expect(esCredencialSupabaseReal('https://mi-proyecto.supabase.co', anonJwt)).toBe(true);
        });
    });

    describe('2. Autenticación, contraseñas sin trim, bloqueo concurrente y reset de almacenamiento', () => {
        it('preserva espacios iniciales y finales de la contraseña y evita llamadas concurrentes en verificarPassword()', async () => {
            const elementos = new Map([
                ['input-documento', crearElementoMock('input-documento', 'admin')],
                ['input-password', crearElementoMock('input-password', '  claveConEspacios  ')],
                ['btn-desbloquear-crm', crearElementoMock('btn-desbloquear-crm')],
                ['login-error-msg', crearElementoMock('login-error-msg')]
            ]);
            globalThis.document = {
                getElementById: (id) => elementos.get(id) || null
            };

            let resolverAuth;
            const signInSpy = vi.spyOn(supabaseClient.auth, 'signInWithPassword').mockImplementation(
                () => new Promise((resolve) => { resolverAuth = resolve; })
            );

            const p1 = verificarPassword();
            const p2 = verificarPassword();

            expect(signInSpy).toHaveBeenCalledTimes(1);
            expect(signInSpy).toHaveBeenCalledWith({
                email: 'admin@fundacion.local',
                password: '  claveConEspacios  '
            });

            resolverAuth({ data: { user: null, session: null }, error: { message: 'Invalid login credentials' } });
            await Promise.all([p1, p2]);
        });

        it('restablecerDatosLocalesDesdeUI elimina todas las claves fundacion_db_* y fundacion_mock_session reales', () => {
            const storage = crearStorageMock({
                fundacion_db_donantes: '[]',
                fundacion_db_donaciones: '[]',
                fundacion_db_recordatorios_donacion: '[]',
                fundacion_db_destinaciones: '[]',
                fundacion_db_profiles: '[]',
                fundacion_db_auditoria_operaciones: '[]',
                fundacion_mock_session: '{}',
                otra_clave_no_relacionada: 'conservar'
            });
            const reloadMock = vi.fn();
            globalThis.localStorage = storage;
            globalThis.window = { localStorage: storage, location: { reload: reloadMock } };

            restablecerDatosLocalesDesdeUI();

            for (const clave of CLAVES_MOCK_LOCALSTORAGE) {
                expect(storage.getItem(clave)).toBeNull();
            }
            expect(storage.getItem('otra_clave_no_relacionada')).toBe('conservar');
            expect(reloadMock).toHaveBeenCalledTimes(1);
        });

        it('bloquea antes de la respuesta de Auth y conserva el bloqueo si falla la red', async () => {
            const lock = crearElementoMock('lock-screen');
            lock.classList.add('hidden');
            const documento = crearElementoMock('input-documento', 'sintetico');
            const boton = crearElementoMock('btn-desbloquear-crm');
            const elementos = [lock, documento, boton];
            globalThis.document = {
                getElementById: id => elementos.find(el => el.id === id) || null,
                querySelectorAll: () => []
            };
            globalThis.localStorage = crearStorageMock();
            const aviso = vi.spyOn(toast, 'mostrarNotificacion').mockImplementation(() => {});
            const red = Promise.withResolvers();
            const salir = vi.spyOn(supabaseClient.auth, 'signOut').mockReturnValue(red.promise);
            const inicio = vi.spyOn(supabaseClient.auth, 'signInWithPassword');
            store.globalDonantes = [{ id: 'sintetico' }];
            const cierre = cerrarSesion();
            expect(lock.classList.contains('hidden')).toBe(false);
            expect(documento.value).toBe('');
            expect(documento.focus).toHaveBeenCalled();
            expect(store.globalDonantes).toEqual([]);
            expect(boton.disabled).toBe(true);
            await cerrarSesion();
            await verificarPassword();
            expect(inicio).not.toHaveBeenCalled();
            expect(salir).toHaveBeenCalledTimes(1);
            red.resolve({ error: new Error('fallo sintético') });
            await cierre;
            expect(hayBloqueoLocal()).toBe(true);
            expect(boton.disabled).toBe(false);
            expect(aviso).toHaveBeenCalledWith('alerta', 'CRM bloqueado', expect.stringContaining('cierre remoto'));
        });

        it('descarta respuestas de usuarios, auditoría y destinaciones tras cambiar de sesión', async () => {
            const tablas = ['tbody-auditoria', 'tbody-usuarios'].map(id => crearElementoMock(id));
            globalThis.document = {
                getElementById: id => tablas.find(el => el.id === id) || null,
                querySelectorAll: () => []
            };
            setUsuarioActual({ id: 'primero', rol: 'admin', activo: true });
            const red = Promise.withResolvers();
            vi.spyOn(usuariosService, 'listarUsuarios').mockReturnValue(red.promise);
            vi.spyOn(usuariosService, 'listarAuditoria').mockReturnValue(red.promise);
            vi.spyOn(destinacionesService, 'listar').mockReturnValue(red.promise);
            const consultas = [cargarYRenderizarUsuarios(), cargarYRenderizarAuditoria(), cargarDestinaciones()];
            avanzarSesionEpoch();
            limpiarDatosSesion();
            setUsuarioActual({ id: 'segundo', rol: 'lector', activo: true });
            red.resolve({ data: [{ id: 'tardio', nombre: 'Dato sintético' }] });
            await Promise.all(consultas);
            expect(getListaUsuarios()).toEqual([]);
            expect(getListaAuditoria()).toEqual([]);
            expect(store.globalDestinaciones).toEqual([]);
            for (const tabla of tablas) expect(tabla.innerHTML).toBe('');
        });

        it('limpiarDatosSesion limpia paginación, formularios, filtros, contadores y memoria global', () => {
            const ids = [
                'tbody-donantes', 'tbody-donaciones', 'tbody-auditoria',
                'donantes-paginacion', 'donaciones-paginacion', 'auditoria-paginacion',
                'buscar-donante', 'filtro-vinculacion-donante', 'kpi-total', 'kpi-activos',
                'badge-alertas-sidebar', 'form-donante'
            ];
            const elementos = new Map(ids.map((id) => [id, crearElementoMock(id, 'valor-previo')]));
            elementos.get('kpi-total').innerText = '$500.000';
            elementos.get('kpi-activos').innerText = '18';
            elementos.get('donantes-paginacion').innerHTML = '<button>2</button>';

            globalThis.document = {
                getElementById: (id) => elementos.get(id) || null,
                querySelectorAll: () => [],
                querySelector: () => null,
                removeEventListener: vi.fn()
            };
            globalThis.localStorage = crearStorageMock({ activeView: 'donantes', currentView: 'donantes' });
            globalThis.sessionStorage = crearStorageMock({ activeView: 'donantes' });
            globalThis.window = {
                localStorage: globalThis.localStorage,
                sessionStorage: globalThis.sessionStorage,
                removeEventListener: vi.fn()
            };

            store.globalDonantes = [{ id: 'd1', nombre: 'Prueba' }];
            store.globalDonaciones = [{ id: 'dn1', monto: 100 }];

            limpiarDatosSesion();

            expect(store.globalDonantes).toEqual([]);
            expect(store.globalDonaciones).toEqual([]);
            expect(elementos.get('kpi-total').innerText).toBe('$0');
            expect(elementos.get('kpi-activos').innerText).toBe('0');
            expect(elementos.get('buscar-donante').value).toBe('');
            expect(elementos.get('donantes-paginacion').innerHTML).toBe('');
            expect(elementos.get('donantes-paginacion').classList.contains('hidden')).toBe(true);
            expect(elementos.get('donaciones-paginacion').classList.contains('hidden')).toBe(true);
            expect(elementos.get('auditoria-paginacion').classList.contains('hidden')).toBe(true);
            expect(elementos.get('form-donante').reset).toHaveBeenCalledTimes(1);
        });
    });

    describe('3. Endurecimiento de importación masiva y remapeo de donantes duplicados', () => {
        it('donantesService.insertar devuelve fallidos[] y error cuando todos los donantes individuales fallan por duplicado o error', async () => {
            const insertSpy = vi.spyOn(supabaseClient, 'from').mockImplementation(() => ({
                insert: () => ({
                    select: async () => ({
                        data: null,
                        error: { code: '23505', message: 'duplicate key value violates unique constraint' }
                    })
                })
            }));

            const res = await donantesService.insertar([
                { nombre: 'A', documento: '111' },
                { nombre: 'B', documento: '222' }
            ]);

            expect(insertSpy).toHaveBeenCalled();
            expect(res.data).toEqual([]);
            expect(res.error).toBeTruthy();
            expect(res.duplicadosOmitidos).toHaveLength(2);
        });

        it('finalizarImportacionDonantes reporta fallo y no éxito cuando insertar() retorna 0 registros válidos', async () => {
            setUsuarioActual({ id: 'u-admin', documento: 'admin', rol: 'admin', activo: true });
            const modalDiv = crearElementoMock('modal-reporte-errores');
            const tbodyErr = crearElementoMock('tbody-reporte-errores');
            globalThis.document = {
                getElementById: (id) => {
                    if (id === 'modal-reporte-errores') return modalDiv;
                    if (id === 'tbody-reporte-errores') return tbodyErr;
                    return null;
                },
                createElement: () => crearElementoMock(),
                createDocumentFragment: () => {
                    const f = { items: [], appendChild: (c) => f.items.push(c) };
                    return f;
                }
            };

            vi.spyOn(donantesService, 'listar').mockResolvedValue({ data: [], error: null });
            vi.spyOn(donantesService, 'insertar').mockResolvedValue({
                data: [],
                error: { message: 'Error controlado' },
                duplicadosOmitidos: [],
                fallidos: [{ item: { nombre: 'Ana', documento: '555666777' }, motivo: 'Restricción violada' }]
            });

            await finalizarImportacionDonantes([
                { Nombre_Razon_Social: 'Ana', Documento: '555666777' }
            ]);

            expect(getErroresImportacion().some((e) => e.causa === 'Error al registrar donante')).toBe(true);
            expect(modalDiv.innerHTML).toContain('No se pudo insertar ningún donante nuevo');
        });

        it('importValidRows remapea el donante_id real vía buscarPorDocumento cuando el provisional ya existía en BD', async () => {
            setUsuarioActual({ id: 'u-op', documento: '123456', rol: 'operador', activo: true });
            const notif = vi.fn();

            const { valid } = validateRows([
                {
                    Documento_Donante: '900111222',
                    Nombre_Donante: 'Donante Existente en BD',
                    Fecha_Donacion: '2026-11-20',
                    Monto: 80000,
                    Moneda: 'COP',
                    Medio_Pago: 'Transferencia',
                    Destinacion: 'General',
                    Comprobante: 'TRX-80'
                }
            ], [], []);

            expect(valid).toHaveLength(1);

            vi.spyOn(donantesService, 'insertar').mockResolvedValue({
                data: [],
                error: null,
                duplicadosOmitidos: [{ item: { nombre: 'Donante Existente en BD', documento: '900111222' } }],
                fallidos: []
            });
            vi.spyOn(donantesService, 'buscarPorDocumento').mockResolvedValue({
                data: [{ id: 'uuid-real-bd-900', documento: '900111222', nombre: 'Donante Existente en BD' }],
                error: null
            });

            let payloadsInsertados = null;
            const fakeSupabase = {
                from: () => ({
                    select: () => ({ in: async () => ({ data: [], error: null }) }),
                    insert: async (payloads) => {
                        payloadsInsertados = payloads;
                        return { error: null };
                    }
                })
            };

            await importValidRows({
                supabaseClient: fakeSupabase,
                mostrarNotificacion: notif,
                cargarDatosSupabase: vi.fn()
            });

            expect(payloadsInsertados).toHaveLength(1);
            expect(payloadsInsertados[0].donante_id).toBe('uuid-real-bd-900');
            expect(notif).toHaveBeenCalledWith('exito', 'Importación confirmada', expect.stringContaining('1 donación(es)'));
        });
    });

    it('descarta una sincronización tardía cuando se invalida la sesión en curso', async () => {
        let completar;
        const donantes = vi.spyOn(donantesService, 'listarTodos').mockReturnValue(new Promise(resolve => {
            completar = resolve;
        }));
        vi.spyOn(donacionesService, 'listarTodos').mockResolvedValue({ data: [] });
        vi.spyOn(recordatoriosService, 'listarTodos').mockResolvedValue({ data: [] });
        store.globalDonantes = [];
        const carga = cargarDatosSupabase();
        expect(donantes).toHaveBeenCalledOnce();
        avanzarSesionEpoch();
        completar({ data: [{ id: 'fixture-sesion-anterior' }] });
        await carga;
        expect(store.globalDonantes).toEqual([]);
    });

    describe('4. Correcciones de UI (recordatorios, modal resumen, auditoría y paginación)', () => {
        it('recordatorios.js lee #filtro-recordatorios-busqueda para filtrar la tabla', () => {
            setUsuarioActual({ id: 'u-admin', documento: 'admin', rol: 'admin', activo: true });
            const hoy = new Date().toISOString().slice(0, 10);
            store.globalDonantes = [
                { id: 'd-1', nombre: 'Lucía Fernández', documento: '1111', telefono: '3001112233', periodicidad: 'Mensual' },
                { id: 'd-2', nombre: 'Pedro Gómez', documento: '2222', telefono: '3004445566', periodicidad: 'Mensual' }
            ];
            store.globalRecordatorios = [
                { id: 'r-1', donante_id: 'd-1', fecha_recordatorio: hoy, estado_recordatorio: 'Pendiente' },
                { id: 'r-2', donante_id: 'd-2', fecha_recordatorio: hoy, estado_recordatorio: 'Pendiente' }
            ];
            store.globalDonaciones = [];

            const tbody = crearElementoMock('tbody-recordatorios');
            const inputBusqueda = crearElementoMock('filtro-recordatorios-busqueda', 'lucía');
            const kpiTotal = crearElementoMock('kpi-rec-total');
            globalThis.document = {
                getElementById: (id) => {
                    if (id === 'tbody-recordatorios') return tbody;
                    if (id === 'filtro-recordatorios-busqueda') return inputBusqueda;
                    if (id === 'kpi-rec-total') return kpiTotal;
                    return null;
                },
                createElement: () => crearElementoMock()
            };

            renderizarTablaRecordatorios();

            expect(kpiTotal.innerText).toBe(2);
            expect(tbody.children).toHaveLength(1);
            expect(tbody.children[0].innerHTML).toContain('Lucía Fernández');
            expect(tbody.children[0].innerHTML).not.toContain('Pedro Gómez');
        });

        it('resumenModal.js conmuta #tab-resumen-contenido-operativo / historial y actualiza contadores reales', ({ onTestFinished }) => {
            // El resumen usa el día civil local, incluso si UTC ya pasó de medianoche.
            vi.useFakeTimers({ toFake: ['Date'] });
            onTestFinished(() => vi.useRealTimers());
            vi.setSystemTime(new Date(2025, 0, 15, 21, 0));
            const hoy = '2025-01-15';
            store.globalDonantes = [
                { id: 'd-1', nombre: 'Camila', estado: 'Activo', periodicidad: 'Mensual', fecha_nac: hoy }
            ];
            store.globalDonaciones = [];
            store.globalRecordatorios = [
                { id: 'r-1', donante_id: 'd-1', fecha_recordatorio: hoy, estado_recordatorio: 'Pendiente', nota_recordatorio: 'Llamar hoy' }
            ];
            store.notificacionesRecientes = [];

            const ids = [
                'modal-resumen-inicio', 'tab-resumen-contenido-operativo', 'tab-resumen-contenido-historial',
                'btn-tab-resumen-operativo', 'btn-tab-resumen-historial',
                'resumen-prox-don-total', 'resumen-prox-don-hoy', 'resumen-prox-don-1a3d',
                'resumen-rec-7d-hoy', 'resumen-rec-7d-proximos',
                'resumen-cumple-7d-hoy', 'resumen-cumple-7d-proximos',
                'resumen-lista-notificaciones'
            ];
            const els = new Map(ids.map((id) => [id, crearElementoMock(id)]));
            globalThis.document = {
                getElementById: (id) => els.get(id) || null
            };

            mostrarModalResumenInicio();
            expect(els.get('resumen-rec-7d-hoy').innerText).toBe('1');
            expect(els.get('resumen-cumple-7d-hoy').innerText).toBe('1');
            expect(els.get('resumen-prox-don-hoy').innerText).toBe('1');

            cambiarTabResumen('historial');
            expect(els.get('tab-resumen-contenido-operativo').classList.contains('hidden')).toBe(true);
            expect(els.get('tab-resumen-contenido-historial').classList.contains('hidden')).toBe(false);

            cambiarTabResumen('operativo');
            expect(els.get('tab-resumen-contenido-operativo').classList.contains('hidden')).toBe(false);
            expect(els.get('tab-resumen-contenido-historial').classList.contains('hidden')).toBe(true);
        });

        it('auditoria/index.js resuelve el detalle por data-audit-id aun con filtro activo y paginarLista divide en bloques de 25', () => {
            setUsuarioActual({ id: 'u-admin', documento: 'admin', rol: 'admin', activo: true });
            const registros = Array.from({ length: 30 }, (_, i) => ({
                id: `audit-${i + 1}`,
                tabla: 'donantes',
                operacion: i === 27 ? 'DELETE' : 'INSERT',
                registro_id: `reg-${i + 1}`,
                usuario_nombre: i === 27 ? 'ObjetivoBuscado' : 'UsuarioGeneral',
                created_at: '2026-12-01T10:00:00.000Z',
                datos_anteriores: i === 27 ? { nombre: 'Borrado' } : null,
                datos_nuevos: i === 27 ? null : { nombre: 'Creado' }
            }));

            setListaAuditoria(registros);
            expect(getListaAuditoria()).toHaveLength(30);

            const pag2 = paginarLista(registros, 2, 25);
            expect(pag2.totalPaginas).toBe(2);
            expect(pag2.itemsPagina).toHaveLength(5);
            expect(pag2.desdeIndice).toBe(26);
            expect(pag2.hastaIndice).toBe(30);

            const tbody = crearElementoMock('tbody-auditoria');
            const inputBusqueda = crearElementoMock('filtro-auditoria-busqueda', 'objetivobuscado');
            const modalDetalle = crearElementoMock('modal-detalle-auditoria');
            const detTabla = crearElementoMock('det-audit-tabla');
            const detRegInfo = crearElementoMock('det-audit-registro-info');

            globalThis.document = {
                getElementById: (id) => {
                    if (id === 'tbody-auditoria') return tbody;
                    if (id === 'filtro-auditoria-busqueda') return inputBusqueda;
                    if (id === 'modal-detalle-auditoria') return modalDetalle;
                    if (id === 'det-audit-tabla') return detTabla;
                    if (id === 'det-audit-registro-info') return detRegInfo;
                    return null;
                }
            };

            renderizarTablaAuditoria();
            expect(tbody.innerHTML).toContain('data-audit-id="audit-28"');

            const fakeBtn = {
                getAttribute: (attr) => (attr === 'data-audit-id' ? 'audit-28' : '0'),
                closest: () => fakeBtn
            };
            tbody.dispatchClick(fakeBtn);

            expect(detRegInfo.innerText).toContain('reg-28');
            expect(modalDetalle.classList.contains('hidden')).toBe(false);
        });
    });
});
