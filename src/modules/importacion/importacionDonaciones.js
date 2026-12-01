import { clasificarErrorSupabase } from '../../utils/supabaseErrors.js';
import { cargarXLSX } from '../../utils/formatters.js';
import { mostrarNotificacion } from '../../components/toast.js';
import { store } from '../../state/store.js';
import { ejecutarVerificacionSegundoPlano } from '../../services/backgroundCheckService.js';
import * as donantesService from '../../services/donantesService.js';
import { supabaseClient } from '../../services/supabase.js';
import { tienePermiso } from '../../utils/permissions.js';
import { cargarDatosSupabase } from '../../controllers/dataSync.js';
import {
    MAX_FILAS_IMPORTACION,
    LIMITES_LONGITUD_IMPORTACION,
    sanitizarTextoImportado,
    validarLongitudMaxima,
    validarMontoImportacion,
    validarMonedaImportacion,
    validarFechaImportacion,
    validarEmail
} from '../../utils/validation.js';

const COLUMNAS = {
    donanteId: ['Donante_ID', 'donante_id', 'ID_Donante', 'id_donante'],
    documento: ['Documento_Donante', 'Documento', 'documento', 'Cedula', 'Cédula', 'NIT', 'NIT_Donante', 'Identificacion', 'Identificación'],
    correo: ['Correo_Donante', 'Correo', 'correo', 'Email', 'email'],
    nombre: ['Nombre_Donante', 'Nombre', 'nombre', 'Nombre_Razon_Social', 'Nombre o Razón Social', 'Donante'],
    monto: ['Monto', 'monto', 'Valor', 'valor', 'Importe', 'Total'],
    moneda: ['Moneda', 'moneda', 'Moneda_Aporte', 'moneda_aporte', 'Divisa'],
    fecha: ['Fecha_Donacion', 'Fecha_Donación', 'Fecha_Donación_YYYY_MM_DD', 'Fecha', 'fecha'],
    medio: ['Medio_Pago', 'Medio de Pago', 'Medio', 'medio', 'Metodo', 'Método', 'Forma_Pago'],
    comprobante: ['Comprobante', 'comprobante', 'Referencia', 'referencia', 'No_Recibo', 'Recibo'],
    destinacion: ['Destinacion', 'Destinación', 'destinacion', 'Destino', 'Programa', 'Fondo', 'Proyecto'],
    nota: ['Notas', 'notas', 'Nota', 'nota', 'Descripcion', 'Descripción', 'Concepto', 'Observaciones']
};

function pick(row, aliases) {
    for (const key of aliases) {
        if (Object.prototype.hasOwnProperty.call(row, key) && String(row[key] ?? '').trim() !== '') return String(row[key]).trim();
    }
    const normalized = Object.keys(row).reduce((acc, k) => {
        acc[normalize(k)] = k;
        return acc;
    }, {});
    for (const alias of aliases) {
        const key = normalized[normalize(alias)];
        if (key && String(row[key] ?? '').trim() !== '') return String(row[key]).trim();
    }
    return '';
}

function normalize(value) {
    return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
}

function findDonante(value, donantes) {
    if (!value) return null;
    const needle = normalize(value);
    
    // Prioriza ID, documento o correo estricto primero
    let match = donantes.find(d => 
        [d.id, d.documento, d.correo].filter(Boolean).some(v => normalize(v) === needle)
    );
    if (match) return match;

    // Fallback a coincidencia por nombre
    return donantes.find(d => d.nombre && normalize(d.nombre) === needle) || null;
}

function rowToPayload(row, donantes, existing, seen, donantesNuevosPendientes) {
    // Si la fila no contiene ningún dato, se descarta
    const tieneDatos = Object.values(row).some(v => v !== null && v !== undefined && String(v).trim() !== '');
    if (!tieneDatos) return { payload: null, errors: ['Fila vacía'], warnings: [] };

    const rawDonanteId = sanitizarTextoImportado(pick(row, COLUMNAS.donanteId), { neutralizarFormula: true });
    const rawDocumento = sanitizarTextoImportado(pick(row, COLUMNAS.documento), { neutralizarFormula: true });
    const rawCorreo = sanitizarTextoImportado(pick(row, COLUMNAS.correo), { neutralizarFormula: true });
    const rawNombre = sanitizarTextoImportado(pick(row, COLUMNAS.nombre), { neutralizarFormula: true });

    const medio = sanitizarTextoImportado(pick(row, COLUMNAS.medio), { neutralizarFormula: true });
    const comprobante = sanitizarTextoImportado(pick(row, COLUMNAS.comprobante), { neutralizarFormula: true });
    const destinacion = sanitizarTextoImportado(pick(row, COLUMNAS.destinacion), { neutralizarFormula: true });
    const nota = sanitizarTextoImportado(pick(row, COLUMNAS.nota), { neutralizarFormula: true });

    const errors = [];

    if (!validarLongitudMaxima(rawNombre, LIMITES_LONGITUD_IMPORTACION.nombre)) {
        errors.push(`Nombre supera el máximo de ${LIMITES_LONGITUD_IMPORTACION.nombre} caracteres.`);
    }
    if (!validarLongitudMaxima(rawDocumento, LIMITES_LONGITUD_IMPORTACION.documento)) {
        errors.push(`Documento supera el máximo de ${LIMITES_LONGITUD_IMPORTACION.documento} caracteres.`);
    }
    if (!validarLongitudMaxima(rawCorreo, LIMITES_LONGITUD_IMPORTACION.correo)) {
        errors.push(`Correo supera el máximo de ${LIMITES_LONGITUD_IMPORTACION.correo} caracteres.`);
    }
    if (!validarLongitudMaxima(medio, LIMITES_LONGITUD_IMPORTACION.medio)) {
        errors.push(`Medio de pago supera el máximo de ${LIMITES_LONGITUD_IMPORTACION.medio} caracteres.`);
    }
    if (!validarLongitudMaxima(comprobante, LIMITES_LONGITUD_IMPORTACION.comprobante)) {
        errors.push(`Comprobante supera el máximo de ${LIMITES_LONGITUD_IMPORTACION.comprobante} caracteres.`);
    }
    if (!validarLongitudMaxima(destinacion, LIMITES_LONGITUD_IMPORTACION.destinacion)) {
        errors.push(`Destinación supera el máximo de ${LIMITES_LONGITUD_IMPORTACION.destinacion} caracteres.`);
    }
    if (!validarLongitudMaxima(nota, LIMITES_LONGITUD_IMPORTACION.nota)) {
        errors.push(`Notas superan el máximo de ${LIMITES_LONGITUD_IMPORTACION.nota} caracteres.`);
    }

    if (rawCorreo && !validarEmail(rawCorreo)) {
        errors.push(`Correo del donante inválido ("${rawCorreo}").`);
    }

    const resFecha = validarFechaImportacion(pick(row, COLUMNAS.fecha));
    if (!resFecha.valido) {
        errors.push(resFecha.motivo);
    }

    const resMonto = validarMontoImportacion(pick(row, COLUMNAS.monto));
    if (!resMonto.valido) {
        errors.push(resMonto.motivo);
    }

    const resMoneda = validarMonedaImportacion(pick(row, COLUMNAS.moneda));
    if (!resMoneda.valido) {
        errors.push(resMoneda.motivo);
    }

    if (errors.length > 0) {
        return { payload: null, errors, warnings: [] };
    }

    const rawDonante = rawDonanteId || rawDocumento || rawCorreo || rawNombre;
    let donante = findDonante(rawDonante, donantes);
    let nuevoDonanteProvisional = null;

    if (!donante) {
        const docExtraidoRaw = rawDocumento || (rawDonante && /^\d+[\w-]*$/.test(rawDonante) ? rawDonante : '');
        const docExtraido = (docExtraidoRaw && docExtraidoRaw.trim() !== '') ? docExtraidoRaw.trim() : null;
        const nombreExtraido = rawNombre || (!docExtraido ? rawDonante : '') || 'Donante sin vincular';

        donante = donantesNuevosPendientes.find(d =>
            (docExtraido && d.documento === docExtraido) ||
            (nombreExtraido && d.nombre.toLowerCase() === nombreExtraido.toLowerCase())
        );

        if (!donante) {
            const uuidVal = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : undefined;
            nuevoDonanteProvisional = {
                ...(uuidVal ? { id: uuidVal } : {}),
                nombre: nombreExtraido,
                documento: docExtraido,
                tipo: '',
                periodicidad: '',
                estado: 'Activo',
                telefono: '',
                correo: rawCorreo || '',
                fecha_registro: new Date().toISOString().slice(0, 10),
                nota: 'Creado automáticamente durante importación de donaciones (campos incompletos)'
            };
            donante = nuevoDonanteProvisional;
        }
    }

    const fecha = resFecha.fecha;
    const monto = resMonto.monto;
    const moneda = resMoneda.moneda;

    const warnings = [];
    if (!donante || donante.nombre === 'Donante sin vincular' || !donante.documento) warnings.push('Donante incompleto');
    if (!medio) warnings.push('Sin medio');
    if (!destinacion) warnings.push('Sin destinación');
    if (!comprobante) warnings.push('Sin comprobante');

    const payload = {
        donante_id: donante.id,
        monto,
        moneda_aporte: moneda,
        fecha,
        medio,
        comprobante: comprobante || 'S/N',
        destinacion,
        nota
    };

    const fingerprint = [payload.donante_id, payload.fecha, payload.monto, payload.moneda_aporte, payload.medio, payload.comprobante, payload.destinacion].join('|');
    const duplicate = existing.has(fingerprint) || seen.has(fingerprint);
    if (duplicate) {
        return { payload: null, errors: ['Posible donación duplicada.'], warnings };
    }
    seen.add(fingerprint);

    if (nuevoDonanteProvisional) {
        donantesNuevosPendientes.push(nuevoDonanteProvisional);
        donantes.push(nuevoDonanteProvisional);
    }

    return { payload, errors: [], warnings };
}

export async function descargarPlantillaDonaciones() {
    if (!tienePermiso('importar_donaciones')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para descargar plantillas de importación.');
        return;
    }
    const filasEjemplo = [
        {
            'Documento_Donante': '1020304050',
            'Nombre_Donante': 'María Camila Restrepo',
            'Fecha_Donacion': '2026-03-15',
            'Monto': 250000,
            'Moneda': 'COP',
            'Medio_Pago': 'Transferencia',
            'Destinacion': 'Educación y Becas',
            'Comprobante': 'TRX-982341',
            'Notas': 'Aporte mensual programa de educación'
        },
        {
            'Documento_Donante': '900555444-1',
            'Nombre_Donante': 'Inversiones y Alimentos SAS',
            'Fecha_Donacion': '2026-03-20',
            'Monto': 1500000,
            'Moneda': 'COP',
            'Medio_Pago': 'PSE',
            'Destinacion': 'General',
            'Comprobante': 'PSE-871234',
            'Notas': 'Donación corporativa comedor comunitario'
        },
        {
            'Documento_Donante': '79888999',
            'Nombre_Donante': 'Andrés Felipe Gómez',
            'Fecha_Donacion': '2026-03-25',
            'Monto': 100,
            'Moneda': 'USD',
            'Medio_Pago': 'Tarjeta',
            'Destinacion': 'Fondo de Emergencia',
            'Comprobante': 'CC-8821',
            'Notas': 'Donación internacional en línea'
        }
    ];

    try {
        const x = await cargarXLSX();
        if (x && x.utils) {
            const ws = x.utils.json_to_sheet(filasEjemplo);
            ws['!cols'] = [
                { wch: 22 }, // Documento_Donante
                { wch: 28 }, // Nombre_Donante
                { wch: 16 }, // Fecha_Donacion
                { wch: 14 }, // Monto
                { wch: 10 }, // Moneda
                { wch: 18 }, // Medio_Pago
                { wch: 24 }, // Destinacion
                { wch: 18 }, // Comprobante
                { wch: 36 }  // Notas
            ];

            const wb = x.utils.book_new();
            x.utils.book_append_sheet(wb, ws, 'Plantilla Donaciones');
            try {
                x.writeFile(wb, 'Plantilla_Importacion_Donaciones.xlsx');
                mostrarNotificacion('exito', 'Plantilla Descargada', 'Se descargó la plantilla de donaciones (.xlsx).');
                return;
            } catch (writeErr) {
                console.warn('writeFile falló, intentando blob fallback:', writeErr);
                const wbout = x.write(wb, { bookType: 'xlsx', type: 'array' });
                const blob = new Blob([wbout], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = 'Plantilla_Importacion_Donaciones.xlsx';
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                URL.revokeObjectURL(url);
                mostrarNotificacion('exito', 'Plantilla Descargada', 'Se descargó la plantilla de donaciones (.xlsx).');
                return;
            }
        }

        // CSV Fallback
        const cabeceras = Object.keys(filasEjemplo[0]).join(';');
        const filasCsv = filasEjemplo.map(fila =>
            Object.values(fila).map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')
        ).join('\r\n');
        const blob = new Blob(['\uFEFF' + cabeceras + '\r\n' + filasCsv + '\r\n'], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'Plantilla_Importacion_Donaciones.csv';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        mostrarNotificacion('exito', 'Plantilla Descargada', 'Se descargó la plantilla de donaciones en formato CSV.');
    } catch (error) {
        console.error('Error al generar la plantilla:', error);
        mostrarNotificacion('peligro', 'Error de Descarga', error.message || 'No se pudo descargar la plantilla.');
    }
}

if (typeof window !== 'undefined') {
    window.descargarPlantillaDonaciones = descargarPlantillaDonaciones;
}

let importacionDonacionesConfig = null;

export function initImportacionDonaciones(config) {
    importacionDonacionesConfig = config;
    const input = document.getElementById('input-importar-donaciones');
    if (!input) return;

    if (input.dataset.inicializado === '1') {
        return;
    }
    input.dataset.inicializado = '1';

    input.addEventListener('change', async (event) => {
        const cfg = importacionDonacionesConfig || {};
        if (!tienePermiso('importar_donaciones')) {
            input.value = '';
            cfg.mostrarNotificacion?.('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para importar donaciones.');
            return;
        }
        const file = event.target.files?.[0];
        if (!file) return;
        try {
            const rows = await readFile(file);
            const { valid, errors, missing } = validateRows(rows, cfg.getDonantes?.(), cfg.getDonaciones?.());
            if (missing.length) throw new Error(`Faltan columnas obligatorias: ${missing.join(', ')}`);
            renderPreview(valid, errors);
        } catch (error) {
            cfg.mostrarNotificacion?.('peligro', 'Archivo inválido', error.message || 'No se pudo procesar el archivo.');
        } finally {
            input.value = '';
        }
    });

    // Eventos para cerrar el modal (botón Cancelar y la 'X' superior)
    document.getElementById('btn-cancelar-importacion-donaciones')?.addEventListener('click', () => closeModal());
    document.getElementById('btn-cancelar-importacion-donaciones-x')?.addEventListener('click', () => closeModal());

    document.getElementById('btn-confirmar-importacion-donaciones')?.addEventListener('click', async () => {
        const cfg = importacionDonacionesConfig || {};
        if (!tienePermiso('importar_donaciones')) {
            cfg.mostrarNotificacion?.('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para importar donaciones.');
            return;
        }
        await importValidRows({
            supabaseClient: cfg.supabaseClient,
            getDonaciones: cfg.getDonaciones,
            mostrarNotificacion: cfg.mostrarNotificacion,
            cargarDatosSupabase: cfg.cargarDatosSupabase
        });
    });
    document.getElementById('btn-seleccionar-importacion-donaciones')?.addEventListener('click', () => {
        const cfg = importacionDonacionesConfig || {};
        if (!tienePermiso('importar_donaciones')) {
            cfg.mostrarNotificacion?.('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para importar donaciones.');
            return;
        }
        input.click();
    });
}

let current = { valid: [], errors: [] };

async function readFile(file) {
    const ext = file.name.toLowerCase().split('.').pop();
    if (ext === 'csv') {
        let parser = typeof window !== 'undefined' && window.Papa ? window.Papa : null;
        if (!parser || !parser.parse) {
            const mod = await import('papaparse');
            parser = mod?.default || mod;
            if (typeof window !== 'undefined' && parser && !window.Papa) {
                window.Papa = parser;
            }
        }
        return await new Promise((resolve, reject) => {
            parser.parse(file, { header: true, skipEmptyLines: true, complete: r => resolve(r.data), error: reject });
        });
    }
    if (['xlsx','xls'].includes(ext)) {
        const buffer = await file.arrayBuffer();
        const x = await cargarXLSX();
        const book = x.read(buffer, { type: 'array', cellDates: true });
        const sheet = book.Sheets[book.SheetNames[0]];
        return x.utils.sheet_to_json(sheet, { defval: '' });
    }
    throw new Error('Formato no compatible. Usa CSV, XLSX o XLS.');
}

let nuevosDonantesPendientes = [];

export function validateRows(rows, donantes = [], donaciones = []) {
    if (!Array.isArray(rows) || !rows.length) throw new Error('El archivo está vacío.');
    if (rows.length > MAX_FILAS_IMPORTACION * 2) {
        throw new Error(`El archivo supera el límite máximo permitido de ${MAX_FILAS_IMPORTACION} filas por carga.`);
    }

    const filasConDatos = rows.filter(row => row && typeof row === 'object' && Object.values(row).some(v => v !== null && v !== undefined && String(v).trim() !== ''));
    if (filasConDatos.length === 0) throw new Error('El archivo no contiene filas con datos válidos.');
    if (filasConDatos.length > MAX_FILAS_IMPORTACION) {
        throw new Error(`El archivo contiene ${filasConDatos.length} filas. El límite máximo permitido por carga es de ${MAX_FILAS_IMPORTACION} filas.`);
    }

    nuevosDonantesPendientes = [];
    const donantesCopia = [...donantes];
    const existing = new Set(donaciones.map(d => [d.donante_id, d.fecha, d.monto, d.moneda_aporte, d.medio, d.comprobante || 'S/N', d.destinacion].join('|')));
    const seen = new Set();
    const valid = [], errors = [];
    rows.forEach((row, index) => {
        const result = rowToPayload(row, donantesCopia, existing, seen, nuevosDonantesPendientes);
        if (result.errors.length) errors.push({ row: index + 2, messages: result.errors, raw: row });
        else valid.push({ row: index + 2, payload: result.payload, warnings: result.warnings || [] });
    });
    return { valid, errors, missing: [], nuevosDonantesPendientes: [...nuevosDonantesPendientes] };
}

function renderPreview(valid, errors) {
    current = { valid, errors };
    document.getElementById('import-donaciones-total').textContent = valid.length + errors.length;
    document.getElementById('import-donaciones-validas').textContent = valid.length;
    document.getElementById('import-donaciones-errores').textContent = errors.length;
    const body = document.getElementById('tbody-preview-import-donaciones');
    body.innerHTML = '';
    const listaDonantes = Array.isArray(store.globalDonantes) ? store.globalDonantes : [];

    const crearCeldaTexto = (texto, className = 'px-4 py-3') => {
        const td = document.createElement('td');
        td.className = className;
        td.textContent = texto ?? '';
        return td;
    };

    const crearSpanAlerta = (texto) => {
        const span = document.createElement('span');
        span.className = 'text-rose-600 font-bold';
        span.textContent = texto;
        return span;
    };

    [...valid.slice(0, 50).map(v => ({ ...v, ok: true })), ...errors.slice(0, 50).map(e => ({ ...e, ok: false }))].forEach(item => {
        const tr = document.createElement('tr');
        tr.className = 'border-b border-slate-100';

        if (!item.ok) {
            tr.appendChild(crearCeldaTexto(String(item.row)));
            const tdErr = crearCeldaTexto(item.messages.join(' '), 'px-4 py-3 text-rose-600');
            tdErr.colSpan = 4;
            tr.appendChild(tdErr);

            const tdBadge = document.createElement('td');
            tdBadge.className = 'px-4 py-3';
            const spanBadge = document.createElement('span');
            spanBadge.className = 'px-2 py-1 rounded-full bg-rose-50 text-rose-700 text-xs font-bold';
            spanBadge.textContent = 'Error';
            tdBadge.appendChild(spanBadge);
            tr.appendChild(tdBadge);

            body.appendChild(tr);
            return;
        }

        const p = item.payload;
        const donante = p ? (listaDonantes.find(d => d && d.id === p.donante_id) || nuevosDonantesPendientes.find(d => d && d.id === p.donante_id)) : null;
        const nombreMostrar = donante ? `${donante.nombre}${donante.documento ? ` (${donante.documento})` : ' (Sin doc)'}` : (p ? p.donante_id : '');

        tr.appendChild(crearCeldaTexto(String(item.row)));

        const tdFecha = document.createElement('td');
        tdFecha.className = 'px-4 py-3';
        if (p && p.fecha) tdFecha.textContent = p.fecha;
        else tdFecha.appendChild(crearSpanAlerta('Sin fecha'));
        tr.appendChild(tdFecha);

        tr.appendChild(crearCeldaTexto(nombreMostrar, 'px-4 py-3 font-medium text-slate-800'));

        const tdMonto = document.createElement('td');
        tdMonto.className = 'px-4 py-3 font-bold text-emerald-600';
        if (p && p.monto > 0) tdMonto.textContent = `${p.monto.toLocaleString('es-CO')} ${p.moneda_aporte}`;
        else tdMonto.appendChild(crearSpanAlerta('$0 (Sin monto)'));
        tr.appendChild(tdMonto);

        const tdMedio = document.createElement('td');
        tdMedio.className = 'px-4 py-3';
        if (p && p.medio) tdMedio.textContent = p.medio;
        else tdMedio.appendChild(crearSpanAlerta('Sin medio'));
        tr.appendChild(tdMedio);

        const tdEstado = document.createElement('td');
        tdEstado.className = 'px-4 py-3';
        const spanEstado = document.createElement('span');
        if (item.warnings && item.warnings.length > 0) {
            spanEstado.className = 'px-2 py-1 rounded-full bg-amber-50 text-amber-700 text-xs font-bold border border-amber-200';
            spanEstado.title = `Campos vacíos: ${item.warnings.join(', ')}`;
            spanEstado.textContent = `Campos vacíos (${item.warnings.length})`;
        } else {
            spanEstado.className = 'px-2 py-1 rounded-full bg-emerald-50 text-emerald-700 text-xs font-bold';
            spanEstado.textContent = 'Válida';
        }
        tdEstado.appendChild(spanEstado);
        tr.appendChild(tdEstado);

        body.appendChild(tr);
    });
    document.getElementById('import-donaciones-limitada').textContent = (valid.length + errors.length > 100) ? 'Mostrando las primeras 100 filas en la vista previa.' : '';
    document.getElementById('modal-importar-donaciones').classList.remove('hidden');
}

async function importValidRows({ supabaseClient, getDonaciones, mostrarNotificacion, cargarDatosSupabase }) {
    if (!tienePermiso('importar_donaciones')) {
        return mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para importar donaciones.');
    }
    if (!current.valid.length) return mostrarNotificacion('alerta', 'Sin registros válidos', 'Corrige el archivo antes de importar.');
    if (current.valid.length > MAX_FILAS_IMPORTACION) {
        return mostrarNotificacion('peligro', 'Límite Excedido', `No se pueden importar más de ${MAX_FILAS_IMPORTACION} filas por carga.`);
    }
    const button = document.getElementById('btn-confirmar-importacion-donaciones');
    button.disabled = true;
    button.textContent = 'Importando...';
    const progress = document.getElementById('progreso-import-donaciones');
    progress.classList.remove('hidden');
    const textoProgreso = document.getElementById('texto-progreso-import-donaciones');
    if (textoProgreso) textoProgreso.textContent = `Procesando ${current.valid.length} donación(es)...`;

    try {
        // 1. Insertar primero cualquier nuevo donante provisional generado por datos incompletos
        if (nuevosDonantesPendientes.length > 0) {
            try {
                await donantesService.insertar(nuevosDonantesPendientes);
            } catch (errDon) {
                console.warn('Advertencia al insertar donantes provisionales:', errDon);
            }
        }

        const allPayloads = current.valid.map(x => x.payload);
        let inserted = 0;

        // 2. Insertar donaciones directamente para admitir campos vacíos sin bloqueos de RPC
        const { error: insertError } = await supabaseClient.from('donaciones').insert(allPayloads);
        if (!insertError) {
            inserted = allPayloads.length;
        } else {
            // Intento alternativo por RPC si la política de la base lo exige
            const { data: rpcData, error: rpcError } = await supabaseClient.rpc('importar_donaciones_batch', {
                donaciones_json: allPayloads
            });
            if (rpcError) throw insertError;
            inserted = (rpcData && typeof rpcData.insertadas === 'number') ? rpcData.insertadas : allPayloads.length;
        }

        if (textoProgreso) textoProgreso.textContent = `${inserted} de ${current.valid.length}`;
        const rejected = current.errors.length;
        const conVacios = current.valid.filter(v => v.warnings && v.warnings.length > 0).length;
        closeModal();
        const msgExtra = conVacios > 0 ? ` (${conVacios} con campos vacíos señalados en rojo en la lista).` : '.';
        mostrarNotificacion('exito', 'Importación completada', `${inserted} donación(es) importada(s) correctamente${msgExtra}${rejected > 0 ? ` ${rejected} fila(s) vacías o duplicadas fueron omitidas.` : ''}`);
        await cargarDatosSupabase();

        // Ejecutar chequeo en segundo plano inmediatamente
        try {
            await ejecutarVerificacionSegundoPlano();
        } catch (_errCheck) { /* ignore */ }
    } catch (error) {
        console.error('Error en importación de donaciones:', error);
        const infoError = clasificarErrorSupabase(error);
        mostrarNotificacion('peligro', infoError.titulo || 'Error de Importación', infoError.mensaje || error.message || 'No se pudo completar la importación.');
    } finally {
        button.disabled = false;
        button.textContent = 'Importar donaciones válidas';
        progress.classList.add('hidden');
        const input = document.getElementById('input-importar-donaciones');
        if (input) input.value = '';
    }
}

function closeModal() {
    document.getElementById('modal-importar-donaciones')?.classList.add('hidden');
    const input = document.getElementById('input-importar-donaciones');
    if (input) input.value = '';
    current = { valid: [], errors: [] };
    nuevosDonantesPendientes = [];
}