import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { store } from '../../src/state/store.js';
import * as donantesService from '../../src/services/donantesService.js';
import * as donacionesService from '../../src/services/donacionesService.js';
import * as recordatoriosService from '../../src/services/recordatoriosService.js';
import * as destinacionesService from '../../src/services/destinacionesService.js';
import * as usuariosService from '../../src/services/usuariosService.js';
import { supabaseClient } from '../../src/services/supabase.js';
import { cargarDatosSupabase } from '../../src/controllers/dataSync.js';
import { cargarXLSX } from '../../src/utils/formatters.js';
import { initImportacionDonaciones } from '../../src/modules/importacion/importacionDonaciones.js';
import {
    iniciarSistemaVerificacionSegundoPlano,
    detenerSistemaVerificacionSegundoPlano
} from '../../src/services/backgroundCheckService.js';

function listarArchivosJS(dir) {
    const resultados = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            resultados.push(...listarArchivosJS(full));
        } else if (entry.isFile() && /\.(js|ts)$/.test(entry.name)) {
            resultados.push(full);
        }
    }
    return resultados;
}

describe('Optimización de Rendimiento y Ciclo de Vida', () => {
    let origDonantes;
    let origDonaciones;
    let origRecordatorios;
    let origDocument;

    beforeEach(() => {
        origDonantes = store.globalDonantes;
        origDonaciones = store.globalDonaciones;
        origRecordatorios = store.globalRecordatorios;
        origDocument = globalThis.document;
    });

    afterEach(() => {
        store.globalDonantes = origDonantes;
        store.globalDonaciones = origDonaciones;
        store.globalRecordatorios = origRecordatorios;
        detenerSistemaVerificacionSegundoPlano();
        if (origDocument === undefined) delete globalThis.document;
        else globalThis.document = origDocument;
    });

    it('dataSync.js debe ejecutar las consultas independientes en paralelo con Promise.all', async () => {
        const dataSyncSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'controllers', 'dataSync.js'), 'utf8');
        assert.ok(dataSyncSrc.includes('Promise.all(['));

        let enVuelo = 0;
        let maxConcurrencia = 0;
        const origFrom = supabaseClient.from.bind(supabaseClient);

        supabaseClient.from = (tabla) => {
            const tableApi = origFrom(tabla);
            return {
                ...tableApi,
                select: (cols) => {
                    const builder = tableApi.select(cols);
                    const origThen = builder.then.bind(builder);
                    builder.then = (resolve, reject) => {
                        enVuelo++;
                        maxConcurrencia = Math.max(maxConcurrencia, enVuelo);
                        return new Promise((r) => setTimeout(r, 20))
                            .then(() => origThen(
                                (val) => {
                                    enVuelo--;
                                    return resolve ? resolve(val) : val;
                                },
                                (err) => {
                                    enVuelo--;
                                    if (reject) return reject(err);
                                    throw err;
                                }
                            ));
                    };
                    return builder;
                }
            };
        };

        try {
            await cargarDatosSupabase();
        } finally {
            supabaseClient.from = origFrom;
        }

        assert.equal(enVuelo, 0);
        assert.equal(maxConcurrencia, 3);
        assert.ok(Array.isArray(store.globalDonantes) && store.globalDonantes.length > 0);
        assert.ok(Array.isArray(store.globalDonaciones) && store.globalDonaciones.length > 0);
        assert.ok(Array.isArray(store.globalRecordatorios));
    });

    it('src/services/ no debe usar select("*") y debe soportar ordenamiento y paginación .range(desde, hasta)', async () => {
        const archivosServicios = listarArchivosJS(path.join(process.cwd(), 'src', 'services'));
        for (const archivo of archivosServicios) {
            if (archivo.endsWith('mockSupabaseClient.js')) continue;
            const contenido = fs.readFileSync(archivo, 'utf8');
            assert.equal(
                /\.select\(\s*['"`]\*/.test(contenido),
                false,
                `Se encontró select('*') en ${path.relative(process.cwd(), archivo)}`
            );
        }

        const page1Donantes = await donantesService.listar({ desde: 0, hasta: 1 });
        assert.equal(page1Donantes.error, null);
        assert.ok(page1Donantes.data.length <= 2);

        const page1Donaciones = await donacionesService.listar({ desde: 0, hasta: 1 });
        assert.equal(page1Donaciones.error, null);
        assert.ok(page1Donaciones.data.length <= 2);

        const page1Recs = await recordatoriosService.obtenerRecordatorios({ desde: 0, hasta: 0 });
        assert.equal(page1Recs.error, null);
        assert.ok(page1Recs.data.length <= 1);

        const page1Dest = await destinacionesService.listar({ desde: 0, hasta: 1 });
        assert.equal(page1Dest.error, null);
        assert.ok(page1Dest.data.length <= 2);

        const page1Users = await usuariosService.listarUsuarios({ desde: 0, hasta: 1 });
        assert.equal(page1Users.error, null);
        assert.ok(page1Users.data.length <= 2);

        const page1Audit = await usuariosService.listarAuditoria({ desde: 0, hasta: 0 });
        assert.equal(page1Audit.error, null);
        assert.ok(page1Audit.data.length <= 1);
    });

    it('xlsx y papaparse no deben importarse estáticamente en src/ y deben cargarse de forma diferida', async () => {
        const archivosSrc = listarArchivosJS(path.join(process.cwd(), 'src'));
        for (const archivo of archivosSrc) {
            const contenido = fs.readFileSync(archivo, 'utf8');
            assert.equal(
                /^\s*import\s+[\s\S]*?\s+from\s+['"](xlsx|papaparse)['"]/m.test(contenido),
                false,
                `Importación estática prohibida de xlsx/papaparse en ${path.relative(process.cwd(), archivo)}`
            );
        }

        const x = await cargarXLSX();
        assert.ok(x && x.utils && typeof x.utils.book_new === 'function');
    });

    it('no debe duplicar event listeners en initImportacionDonaciones ni en backgroundCheckService', () => {
        const dashboardSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'modules', 'dashboard', 'index.js'), 'utf8');
        assert.ok(dashboardSrc.includes('destruirGraficoExistente'));
        assert.ok(dashboardSrc.includes('.destroy()'));
        assert.ok(dashboardSrc.includes('Chart.getChart'));

        const listenersPorElemento = new Map();
        const crearFakeEl = (id) => ({
            id,
            dataset: {},
            value: '',
            addEventListener(tipo, fn) {
                const clave = `${id}:${tipo}`;
                if (!listenersPorElemento.has(clave)) listenersPorElemento.set(clave, []);
                listenersPorElemento.get(clave).push(fn);
            }
        });

        const elementos = {
            'input-importar-donaciones': crearFakeEl('input-importar-donaciones'),
            'btn-cancelar-importacion-donaciones': crearFakeEl('btn-cancelar-importacion-donaciones'),
            'btn-cancelar-importacion-donaciones-x': crearFakeEl('btn-cancelar-importacion-donaciones-x'),
            'btn-confirmar-importacion-donaciones': crearFakeEl('btn-confirmar-importacion-donaciones'),
            'btn-seleccionar-importacion-donaciones': crearFakeEl('btn-seleccionar-importacion-donaciones')
        };

        const docListeners = [];
        globalThis.document = {
            getElementById: (id) => elementos[id] || null,
            addEventListener: (tipo, fn) => docListeners.push({ tipo, fn }),
            removeEventListener: (tipo, fn) => {
                const idx = docListeners.findIndex(l => l.tipo === tipo && l.fn === fn);
                if (idx !== -1) docListeners.splice(idx, 1);
            },
            visibilityState: 'hidden'
        };

        const cfg = {
            supabaseClient: {},
            getDonantes: () => [],
            getDonaciones: () => [],
            getDestinaciones: () => [],
            mostrarNotificacion: () => {},
            cargarDatosSupabase: async () => {}
        };

        initImportacionDonaciones(cfg);
        initImportacionDonaciones(cfg);
        initImportacionDonaciones(cfg);

        assert.equal(listenersPorElemento.get('input-importar-donaciones:change')?.length, 1);
        assert.equal(listenersPorElemento.get('btn-confirmar-importacion-donaciones:click')?.length, 1);
        assert.equal(listenersPorElemento.get('btn-seleccionar-importacion-donaciones:click')?.length, 1);

        iniciarSistemaVerificacionSegundoPlano(60000);
        iniciarSistemaVerificacionSegundoPlano(60000);
        assert.equal(docListeners.filter(l => l.tipo === 'visibilitychange').length, 1);
        detenerSistemaVerificacionSegundoPlano();
        assert.equal(docListeners.filter(l => l.tipo === 'visibilitychange').length, 0);
    });
});
