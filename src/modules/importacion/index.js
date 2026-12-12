import { verificarContenedorExcel } from '../../utils/limitesExcel.js';
/**
 * Módulo de Importación y Exportación de Datos (Excel / CSV)
 */
import { store } from '../../state/store.js';
import * as donantesService from '../../services/donantesService.js';
import * as donacionesService from '../../services/donacionesService.js';
import { supabaseClient } from '../../services/supabase.js';
import { consultarIds, guardarFilasImportadas, idImportacion } from './conciliacion.js';
import { clasificarErrorSupabase } from '../../utils/supabaseErrors.js';
import { escaparHTML, construirLibroExcel, descargarExcel, cargarXLSX } from '../../utils/formatters.js';
import { fechaActualColombia, obtenerFechaActualLocal, normalizarFechaNacimiento } from '../../utils/dates.js';
import {
    validarEmail,
    validarTelefono,
    MAX_FILAS_IMPORTACION, MAX_BYTES_IMPORTACION, OPCIONES_LECTURA_EXCEL, validarHojaImportada, csvConErrores,
    LIMITES_LONGITUD_IMPORTACION,
    sanitizarTextoImportado,
    validarLongitudMaxima,
    validarMontoImportacion,
    validarFechaImportacion
} from '../../utils/validation.js';
import { getSesionEpoch, permiteDescargarInforme } from '../../services/auth.js';
import { tienePermiso } from '../../utils/permissions.js';
import { mostrarNotificacion } from '../../components/toast.js';
import { initImportacionDonaciones } from './importacionDonaciones.js';
import { ejecutarVerificacionSegundoPlano } from '../../services/backgroundCheckService.js';
import { normalizarVinculaciones, formatearVinculacionesTexto } from '../../utils/vinculaciones.js';
import { filtrarDonantes, ordenarDonantes } from '../../utils/filtros.js';

let papaCache = null;
let papaLoadPromise = null;

async function cargarPapaParse() {
    if (papaCache && papaCache.parse) return papaCache;
    if (typeof window !== 'undefined' && window.Papa && window.Papa.parse) {
        papaCache = window.Papa;
        return papaCache;
    }
    if (!papaLoadPromise) {
        papaLoadPromise = import('papaparse')
            .then((mod) => {
                const parser = mod?.default || mod;
                if (parser && parser.parse) {
                    papaCache = parser;
                    if (typeof window !== 'undefined' && !window.Papa) {
                        window.Papa = parser;
                    }
                }
                return parser;
            })
            .catch((err) => {
                papaLoadPromise = null;
                throw err;
            });
    }
    return papaLoadPromise;
}

let erroresImportacionActuales = [];
const ventanasReporte = new Set();

export function limpiarReporteImportacion() {
    for (const ventana of ventanasReporte) ventana.close();
    ventanasReporte.clear();
    erroresImportacionActuales = [];
    const preview = globalThis.document?.getElementById('preview-donantes');
    preview?.close?.('cancel');
    preview?.querySelector?.('tbody')?.replaceChildren();
    preview?.querySelector?.('#resumen-preview')?.replaceChildren();
    if (typeof document !== 'undefined') document.getElementById('modal-reporte-errores')?.replaceChildren?.();
}

export function getErroresImportacion() {
    return erroresImportacionActuales;
}

export function obtenerCriteriosExportacion(tipo) {
    if (typeof document === 'undefined') {
        return { criterios: {}, orden: tipo === 'donantes' ? 'nombre_asc' : 'fecha_desc' };
    }
    if (tipo === 'donantes') {
        return {
            criterios: {
                termino: document.getElementById('buscar-donante')?.value || '',
                vinculacion: document.getElementById('filtro-vinculacion-donante')?.value || '',
                estado: document.getElementById('filtro-estado-donante')?.value || '',
                tipo: document.getElementById('filtro-tipo-donante')?.value || '',
                periodicidad: document.getElementById('filtro-periodicidad-donante')?.value || ''
            },
            orden: document.getElementById('orden-donantes')?.value || 'nombre_asc'
        };
    }
    return {
        criterios: {
            termino: document.getElementById('buscar-donacion')?.value || '',
            destinacion: document.getElementById('filtro-destinacion-donacion')?.value || '',
            vinculacion: document.getElementById('filtro-vinculacion-donacion')?.value || '',
            medio: document.getElementById('filtro-medio-donacion')?.value || '',
            moneda: document.getElementById('filtro-moneda-donacion')?.value || '',
            mes: document.getElementById('filtro-mes-tabla-donaciones')?.value || '',
            fechaDesde: document.getElementById('filtro-fecha-desde-donaciones')?.value || '',
            fechaHasta: document.getElementById('filtro-fecha-hasta-donaciones')?.value || ''
        },
        orden: document.getElementById('orden-donaciones')?.value || 'fecha_desc'
    };
}

export async function exportarExcel(tipo) {
    const epoch = getSesionEpoch();
    if (!['donantes', 'donaciones'].includes(tipo)) return;
    if (!tienePermiso('exportar_excel')) {
        return mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para exportar información a Excel.');
    }

    const { criterios, orden } = obtenerCriteriosExportacion(tipo);
    let datos;

    if (tipo === 'donantes') {
        if (criterios.periodicidad === 'proximas3dias') {
            datos = ordenarDonantes(filtrarDonantes(store.globalDonantes || [], criterios), orden);
        } else {
            const res = await donantesService.listarFiltradosCompletos(criterios, orden);
            if (epoch !== getSesionEpoch()) return;
            if (res?.error) {
                const info = clasificarErrorSupabase(res.error);
                return mostrarNotificacion('peligro', info.titulo, info.mensaje);
            }
            datos = Array.isArray(res?.data) ? res.data : [];
        }
    } else {
        const res = await donacionesService.listarFiltradosCompletos(
            criterios,
            orden,
            store.tasasCambio,
            store.globalDonantes
        );
        if (epoch !== getSesionEpoch()) return;
        if (res?.error) {
            const info = clasificarErrorSupabase(res.error);
            return mostrarNotificacion('peligro', info.titulo, info.mensaje);
        }
        datos = Array.isArray(res?.data) ? res.data : [];
    }

    if (!datos || datos.length === 0) {
        return mostrarNotificacion('alerta', 'Datos Vacíos', `No hay registros de ${tipo} para exportar.`);
    }

    let filas, anchos, nombreHoja;

    if (tipo === 'donantes') {
        nombreHoja = 'Donantes';
        anchos = [28, 18, 22, 16, 26, 18, 28, 16, 14, 18, 32];
        filas = datos.map(d => ({
            'Nombre_Razon_Social': d.nombre || '',
            'Documento': d.documento || '',
            'Vinculacion': formatearVinculacionesTexto(d),
            'Tipo_Persona': d.tipo || 'Natural',
            'Fecha_Nacimiento_YYYY_MM_DD': d.fecha_nac || '',
            'Telefono': d.telefono || '',
            'Correo': d.correo || '',
            'Periodicidad': d.periodicidad || 'Ocasional',
            'Estado': d.estado || 'Activo',
            'Fecha_Registro': d.fecha_registro || '',
            'Notas': d.nota || ''
        }));
    } else {
        nombreHoja = 'Donaciones';
        anchos = [20, 28, 16, 14, 10, 18, 24, 18, 32];
        const donantesPorId = new Map((store.globalDonantes || []).map(x => [String(x.id), x]));
        filas = datos.map(d => {
            const donante = (d.donante_id !== null && d.donante_id !== undefined ? donantesPorId.get(String(d.donante_id)) : null) || d.donantes || null;
            return {
                'Documento_Donante': donante ? (donante.documento || donante.correo || donante.id) : '',
                'Nombre_Donante': donante ? donante.nombre : 'Desvinculado',
                'Fecha_Donacion': d.fecha || '',
                'Monto': Number(d.monto) || 0,
                'Moneda': d.moneda_aporte || 'COP',
                'Medio_Pago': d.medio || '',
                'Destinacion': d.destinacion || '',
                'Comprobante': d.comprobante || '',
                'Notas': d.nota || ''
            };
        });
    }

    try {
        const x = await cargarXLSX();
        if (epoch !== getSesionEpoch()) return;
        const libro = construirLibroExcel(nombreHoja, filas, anchos, x);
        if (!libro) {
            mostrarNotificacion('peligro', 'Error de Exportación', 'No se pudo generar el libro de Excel.');
            return;
        }
        if (!await permiteDescargarInforme(epoch)) {
            if (epoch !== getSesionEpoch()) return false;
            mostrarNotificacion('peligro', 'Acceso denegado', 'Verifica tu sesión y los permisos de exportación.');
            return false;
        }
        const ok = descargarExcel(`Reporte_${tipo.toUpperCase()}_${obtenerFechaActualLocal()}.xlsx`, libro, x);
        if (ok) {
            mostrarNotificacion('exito', 'Exportación Completa', `Se exportaron ${filas.length} registros de ${tipo} correctamente.`);
        }
    } catch (err) {
        if (epoch !== getSesionEpoch()) return;
        console.error('Error al cargar librería Excel para exportar:', err);
        mostrarNotificacion('peligro', 'Error de Exportación', 'No se pudo cargar la librería de exportación a Excel.');
    }
}

// Generador de fallback en CSV con codificación UTF-8 con BOM para apertura perfecta en Excel
export function descargarPlantillaCSV(nombre, filasEjemplo) {
    if (!tienePermiso('importar_donaciones')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para descargar plantillas de importación.');
        return false;
    }
    try {
        const filas = Array.isArray(filasEjemplo) ? filasEjemplo : [filasEjemplo];
        if (!filas.length) return false;
        const cabeceras = Object.keys(filas[0]).join(';');
        const filasCsv = filas.map(fila =>
            Object.values(fila).map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(';')
        ).join('\r\n');
        const csvContenido = '\uFEFF' + cabeceras + '\r\n' + filasCsv + '\r\n';
        const blob = new Blob([csvContenido], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `Plantilla_Importacion_${nombre}.csv`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
        mostrarNotificacion('exito', 'Plantilla Descargada', `Se descargó la plantilla de ${nombre} en formato CSV.`);
        return true;
    } catch (err) {
        console.error('Error al generar plantilla CSV:', err);
        mostrarNotificacion('peligro', 'Error de Descarga', 'No se pudo generar la plantilla CSV.');
        return false;
    }
}

export async function descargarPlantillaImportacion() {
    if (!tienePermiso('importar_donaciones')) {
        return mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para descargar plantillas de importación.');
    }
    const filasEjemplo = [
        {
            'Nombre_Razon_Social': 'Juan Pérez Restrepo',
            'Documento': '100200300',
            'Vinculacion': 'Padrino',
            'Tipo_Persona': 'Natural',
            'Fecha_Nacimiento_YYYY_MM_DD': '1990-05-15',
            'Telefono': '+57 3001234567',
            'Correo': 'juan.perez@ejemplo.com',
            'Periodicidad': 'Mensual',
            'Estado': 'Activo',
            'Notas': 'Donante comprometido con programas de educación'
        },
        {
            'Nombre_Razon_Social': 'Inversiones y Alimentos SAS',
            'Documento': '900555444-1',
            'Vinculacion': 'Padrino',
            'Tipo_Persona': 'Juridica',
            'Fecha_Nacimiento_YYYY_MM_DD': '',
            'Telefono': '6012345678',
            'Correo': 'donaciones@alimentos.com',
            'Periodicidad': 'Trimestral',
            'Estado': 'Activo',
            'Notas': 'Donación corporativa para comedor comunitario'
        },
        {
            'Nombre_Razon_Social': 'Carlos Eduardo Gómez',
            'Documento': '1088776655',
            'Vinculacion': 'Padrino, Beneficiario',
            'Tipo_Persona': 'Natural',
            'Fecha_Nacimiento_YYYY_MM_DD': '----01-18',
            'Telefono': '+57 3119876543',
            'Correo': 'carlos.gomez@ejemplo.com',
            'Periodicidad': 'Ocasional',
            'Estado': 'Activo',
            'Notas': 'Ejemplo con doble vinculación y cumpleaños sin año (18 de Enero)'
        }
    ];

    try {
        const x = await cargarXLSX();
        const anchos = [28, 18, 22, 16, 26, 18, 28, 16, 14, 36];
        const libro = construirLibroExcel('Plantilla Donantes', filasEjemplo, anchos, x);
        if (libro) {
            const ok = descargarExcel('Plantilla_Importacion_Donantes.xlsx', libro, x);
            if (ok) {
                mostrarNotificacion('exito', 'Plantilla Descargada', 'Se ha descargado la plantilla completa para importación de donantes (.xlsx).');
                return;
            }
        }
        descargarPlantillaCSV('Donantes', filasEjemplo);
    } catch (e) {
        console.error('Error al descargar plantilla donantes:', e);
        descargarPlantillaCSV('Donantes', filasEjemplo);
    }
}

export async function descargarPlantillaDonaciones() {
    if (!tienePermiso('importar_donaciones')) {
        return mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para descargar plantillas de importación.');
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
        const anchos = [22, 28, 16, 14, 10, 18, 24, 18, 36];
        const libro = construirLibroExcel('Plantilla Donaciones', filasEjemplo, anchos, x);
        if (libro) {
            const ok = descargarExcel('Plantilla_Importacion_Donaciones.xlsx', libro, x);
            if (ok) {
                mostrarNotificacion('exito', 'Plantilla Descargada', 'Se ha descargado la plantilla completa para importación de donaciones (.xlsx).');
                return;
            }
        }
        descargarPlantillaCSV('Donaciones', filasEjemplo);
    } catch (e) {
        console.error('Error al descargar plantilla donaciones:', e);
        descargarPlantillaCSV('Donaciones', filasEjemplo);
    }
}

function revisarFilasDonantes({ numerosFila, errores, recordatoriosAProcesar }) {
    const dialog = document.getElementById('preview-donantes');
    if (dialog.open) return Promise.resolve(false);
    const body = dialog.querySelector('tbody');
    const filas = numerosFila.map(fila => ({ fila, causa: 'Válida' })).concat(errores);
    const validas = numerosFila.length === 1 ? '1 fila válida' : `${numerosFila.length} filas válidas`;
    const avisos = errores.length === 1 ? '1 fila con observaciones' : `${errores.length} filas con observaciones`;
    const agenda = recordatoriosAProcesar.length === 1 ? '1 recordatorio' : `${recordatoriosAProcesar.length} recordatorios`;
    dialog.querySelector('#resumen-preview').textContent = [validas, avisos, agenda].join(' · ');
    filas.sort((a, b) => a.fila - b.fila).slice(0, 100).forEach(({ fila, causa }) => {
        const row = body.insertRow();
        row.insertCell().textContent = fila;
        row.insertCell().textContent = causa;
    });
    dialog.returnValue = 'cancel';
    return new Promise(resolve => {
        dialog.addEventListener('close', () => {
            body.replaceChildren();
            dialog.querySelector('#resumen-preview').textContent = '';
            resolve(dialog.returnValue === 'save');
        }, { once: true });
        dialog.showModal();
    });
}

export async function procesarImportacionArchivo(event, onCompletado) {
    if (!tienePermiso('importar_donaciones')) {
        if (event?.target) event.target.value = '';
        return mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para importar donantes.');
    }
    const archivo = event.target.files[0];
    if (!archivo) return;
    const sesion = getSesionEpoch();
    const vigente = () => sesion === getSesionEpoch() && tienePermiso('importar_donaciones');

    if (archivo.size > MAX_BYTES_IMPORTACION) {
        event.target.value = '';
        return mostrarNotificacion('peligro', 'Archivo demasiado grande', 'El tamaño máximo de importación es 10 MiB.');
    }
    const nombreLower = archivo.name.toLowerCase();
    const esCSV = nombreLower.endsWith('.csv');
    const esExcel = nombreLower.endsWith('.xlsx') || nombreLower.endsWith('.xls');

    if (!esCSV && !esExcel) {
        mostrarNotificacion('peligro', 'Formato Inválido', 'Solo se aceptan archivos .xlsx, .xls o .csv.');
        event.target.value = '';
        return;
    }

    const statusEl = document.getElementById('estado-importar-donantes');
    if (statusEl) statusEl.innerText = 'Leyendo el archivo…';

    if (esCSV) {
        try {
            const parser = await cargarPapaParse();
            if (!vigente()) return;
            if (!parser || !parser.parse) {
                mostrarNotificacion('peligro', 'Error', 'La librería CSV (PapaParse) no está disponible.');
                if (statusEl) statusEl.innerText = '';
                event.target.value = '';
                return;
            }
            parser.parse(archivo, {
                header: true, preview: MAX_FILAS_IMPORTACION * 2 + 1,
                skipEmptyLines: true,
                transformHeader: h => h.trim(),
                complete: (resultados) => {
                    if (!vigente()) return;
                    if (csvConErrores(resultados)) manejarErrorLecturaArchivo(event);
                    else finalizarImportacionDonantes(resultados.data, event, onCompletado, revisarFilasDonantes);
                },
                error: () => { if (vigente()) manejarErrorLecturaArchivo(event); }
            });
        } catch (err) {
            console.error('Error cargando PapaParse:', err);
            manejarErrorLecturaArchivo(event);
        }
    } else {
        try {
            const x = await cargarXLSX();
            if (!x || !x.read) {
                mostrarNotificacion('peligro', 'Error', 'La librería Excel no está disponible.');
                if (statusEl) statusEl.innerText = '';
                event.target.value = '';
                return;
            }
            const lector = new FileReader();
            lector.onload = async (e) => {
                try {
                    await verificarContenedorExcel(e.target.result, archivo.name);
                    if (!vigente()) return;
                    const libro = x.read(e.target.result, { ...OPCIONES_LECTURA_EXCEL });
                    const hoja = libro.Sheets[libro.SheetNames[0]];
                    validarHojaImportada(hoja, x);
                    const filas = x.utils.sheet_to_json(hoja, { defval: '', raw: false });
                    finalizarImportacionDonantes(filas, event, onCompletado, revisarFilasDonantes);
                } catch (_err) {
                    if (vigente()) manejarErrorLecturaArchivo(event);
                }
            };
            lector.onerror = () => { if (vigente()) manejarErrorLecturaArchivo(event); };
            lector.readAsArrayBuffer(archivo);
        } catch (err) {
            console.error('Error cargando XLSX:', err);
            manejarErrorLecturaArchivo(event);
        }
    }
}

export function manejarErrorLecturaArchivo(event) {
    mostrarNotificacion('peligro', 'Archivo Inválido', 'No se pudo leer el archivo. Verifica que el formato y las columnas sean correctos.');
    const statusEl = document.getElementById('estado-importar-donantes');
    if (statusEl) statusEl.innerText = '';
    if (event?.target) event.target.value = '';
}

export function validarYPrepararImportacionDonantes(filas, documentosExistentes = new Set()) {
    if (!Array.isArray(filas) || filas.length === 0) {
        throw new Error('El archivo está vacío o no tiene el formato esperado.');
    }

    if (filas.length > MAX_FILAS_IMPORTACION * 2) {
        throw new Error(`El archivo supera el límite máximo permitido de ${MAX_FILAS_IMPORTACION} filas por carga.`);
    }

    const filasConIndice = [];
    filas.forEach((fila, i) => {
        if (!fila || typeof fila !== 'object') return;
        const tieneContenido = Object.values(fila).some(v => v !== null && v !== undefined && String(v).trim() !== '');
        if (tieneContenido) {
            filasConIndice.push({ fila, numFila: i + 2 });
        }
    });

    if (filasConIndice.length === 0) {
        throw new Error('El archivo no contiene filas con datos válidos para importar.');
    }

    if (filasConIndice.length > MAX_FILAS_IMPORTACION) {
        throw new Error(`El archivo contiene ${filasConIndice.length} filas. El límite máximo permitido por carga es de ${MAX_FILAS_IMPORTACION} filas.`);
    }

    const documentosEnArchivo = new Set();
    const payload = [];
    const recordatoriosAProcesar = [];
    const numerosFila = [];
    const errores = [];

    const obtenerValor = (row, keys) => {
        for (const key of keys) {
            if (Object.prototype.hasOwnProperty.call(row, key) && String(row[key] ?? '').trim() !== '') {
                return String(row[key]).trim();
            }
        }
        const normalizedRow = {};
        for (const k of Object.keys(row)) {
            const cleanK = String(k).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
            normalizedRow[cleanK] = row[k];
        }
        for (const key of keys) {
            const cleanKey = String(key).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]/g, '').toLowerCase();
            if (normalizedRow[cleanKey] !== undefined && String(normalizedRow[cleanKey] ?? '').trim() !== '') {
                return String(normalizedRow[cleanKey]).trim();
            }
        }
        return '';
    };

    const normalizarTipoPersona = (val) => {
        const v = String(val || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (v.includes('jurid')) return 'Juridica';
        return 'Natural';
    };

    const normalizarPeriodicidad = (val) => {
        const v = String(val || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (v.includes('mensual')) return 'Mensual';
        if (v.includes('trimestral')) return 'Trimestral';
        if (v.includes('semestral')) return 'Semestral';
        if (v.includes('anual')) return 'Anual';
        return 'Ocasional';
    };

    const normalizarEstado = (val) => {
        const v = String(val || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
        if (v.includes('inactiv')) return 'Inactivo';
        if (v.includes('retirad')) return 'Retirado';
        return 'Activo';
    };

    filasConIndice.forEach(({ fila, numFila }) => {
        const nombre = sanitizarTextoImportado(
            obtenerValor(fila, ['Nombre_Razon_Social', 'Nombre o Razón Social', 'Nombre', 'nombre', 'Razon_Social']),
            { neutralizarFormula: true }
        );
        const documento = sanitizarTextoImportado(
            obtenerValor(fila, ['Documento', 'Documento (CC o NIT)', 'documento', 'Cedula', 'Cédula', 'NIT']),
            { neutralizarFormula: true }
        );
        const rawTipo = sanitizarTextoImportado(
            obtenerValor(fila, ['Tipo_Persona', 'Tipo_Natural_Juridica', 'Tipo de Persona', 'tipo', 'Tipo']),
            { neutralizarFormula: true }
        );
        const rawPeriodicidad = sanitizarTextoImportado(
            obtenerValor(fila, ['Periodicidad', 'Periodicidad_Aporte', 'Periodicidad_Ocasional_Mensual_Anual', 'periodicidad']),
            { neutralizarFormula: true }
        );
        const rawEstado = sanitizarTextoImportado(
            obtenerValor(fila, ['Estado', 'Estado_Donante', 'Estado_Activo_Inactivo_Retirado', 'estado']),
            { neutralizarFormula: true }
        );
        const rawVinculacion = sanitizarTextoImportado(
            obtenerValor(fila, ['Vinculacion', 'Vinculación', 'vinculacion', 'vinculaciones', 'Vinculaciones', 'Clasificacion', 'Clasificación', 'Rol_Vinculacion']),
            { neutralizarFormula: true }
        );
        const fechaNacRaw = sanitizarTextoImportado(
            obtenerValor(fila, ['Fecha_Nacimiento_YYYY_MM_DD', 'Fecha de Nacimiento', 'fecha_nac', 'Fecha_Nacimiento']),
            { neutralizarFormula: false }
        );
        const telefono = sanitizarTextoImportado(
            obtenerValor(fila, ['Telefono', 'Teléfono', 'telefono', 'Celular', 'Movil']),
            { neutralizarFormula: false }
        );
        const correo = sanitizarTextoImportado(
            obtenerValor(fila, ['Correo', 'Correo Electrónico', 'correo', 'Email', 'email']),
            { neutralizarFormula: true }
        );
        const fechaProximaRaw = sanitizarTextoImportado(
            obtenerValor(fila, ['Fecha_Proxima_Donacion_YYYY_MM_DD', 'Fecha_Proxima_Donacion', 'Proxima_Donacion', 'Fecha_Recordatorio', 'fecha_recordatorio']),
            { neutralizarFormula: false }
        );
        const montoEsperadoStr = obtenerValor(fila, ['Monto_Habitual_Opcional', 'Monto_Habitual', 'Monto_Esperado_Opcional', 'Monto_Esperado', 'Monto_Recordatorio', 'monto_habitual', 'monto_esperado', 'monto_recordatorio']);
        const notas = sanitizarTextoImportado(
            obtenerValor(fila, ['Notas', 'nota', 'Observaciones', 'descripcion', 'Detalle']),
            { neutralizarFormula: true }
        );

        // Validar longitudes máximas
        if (!validarLongitudMaxima(nombre, LIMITES_LONGITUD_IMPORTACION.nombre)) {
            errores.push({ fila: numFila, causa: 'Longitud excedida', detalle: `El nombre supera el máximo de ${LIMITES_LONGITUD_IMPORTACION.nombre} caracteres.` });
            return;
        }
        if (!validarLongitudMaxima(documento, LIMITES_LONGITUD_IMPORTACION.documento)) {
            errores.push({ fila: numFila, causa: 'Longitud excedida', detalle: `El documento supera el máximo de ${LIMITES_LONGITUD_IMPORTACION.documento} caracteres.` });
            return;
        }
        if (!validarLongitudMaxima(telefono, LIMITES_LONGITUD_IMPORTACION.telefono)) {
            errores.push({ fila: numFila, causa: 'Longitud excedida', detalle: `El teléfono supera el máximo de ${LIMITES_LONGITUD_IMPORTACION.telefono} caracteres.` });
            return;
        }
        if (!validarLongitudMaxima(correo, LIMITES_LONGITUD_IMPORTACION.correo)) {
            errores.push({ fila: numFila, causa: 'Longitud excedida', detalle: `El correo supera el máximo de ${LIMITES_LONGITUD_IMPORTACION.correo} caracteres.` });
            return;
        }
        if (!validarLongitudMaxima(notas, LIMITES_LONGITUD_IMPORTACION.nota)) {
            errores.push({ fila: numFila, causa: 'Longitud excedida', detalle: `Las notas superan el máximo de ${LIMITES_LONGITUD_IMPORTACION.nota} caracteres.` });
            return;
        }

        // Validaciones estrictas de formato/tipo cuando se provee el dato
        if (correo && !validarEmail(correo)) {
            errores.push({ fila: numFila, causa: 'Correo inválido', detalle: `El correo no tiene un formato válido.` });
            return;
        }
        if (telefono && !validarTelefono(telefono)) {
            errores.push({ fila: numFila, causa: 'Teléfono inválido', detalle: `El teléfono no tiene un formato válido (7 a 15 dígitos).` });
            return;
        }

        let fechaNacValida = null;
        if (fechaNacRaw) {
            fechaNacValida = normalizarFechaNacimiento(fechaNacRaw);
            if (!fechaNacValida) {
                errores.push({ fila: numFila, causa: 'Fecha de nacimiento inválida', detalle: `La fecha no es válida o está en el futuro.` });
                return;
            }
        }

        let fechaProximaValida = null;
        if (fechaProximaRaw) {
            const resFechaProx = validarFechaImportacion(fechaProximaRaw);
            if (!resFechaProx.valido) {
                errores.push({ fila: numFila, causa: 'Fecha de recordatorio inválida', detalle: resFechaProx.motivo });
                return;
            }
            fechaProximaValida = resFechaProx.fecha;
        }

        let montoEsperadoNum = null;
        if (montoEsperadoStr) {
            const resMonto = validarMontoImportacion(montoEsperadoStr);
            if (!resMonto.valido) {
                errores.push({ fila: numFila, causa: 'Monto habitual inválido', detalle: resMonto.motivo });
                return;
            }
            montoEsperadoNum = resMonto.monto;
        }

        const nombreFinal = nombre || 'Sin nombre registrado';
        const documentoFinal = (documento && documento.trim() !== '') ? documento.trim() : null;

        if (documentoFinal !== null) {
            const docLimpioLower = documentoFinal.toLowerCase();
            if (documentosExistentes.has(docLimpioLower) || documentosEnArchivo.has(docLimpioLower)) {
                errores.push({
                    fila: numFila,
                    causa: 'Documento duplicado',
                    detalle: `El documento ya existe en el sistema o en el archivo. Se omitió esta fila para evitar errores de clave única.`
                });
                return;
            }
            documentosEnArchivo.add(docLimpioLower);
        }

        const registroDonante = {
            nombre: nombreFinal,
            documento: documentoFinal,
            fecha_nac: fechaNacValida,
            telefono: telefono || '',
            correo: correo || '',
            tipo: rawTipo ? normalizarTipoPersona(rawTipo) : '',
            periodicidad: rawPeriodicidad ? normalizarPeriodicidad(rawPeriodicidad) : '',
            estado: rawEstado ? normalizarEstado(rawEstado) : 'Activo',
            vinculaciones: rawVinculacion ? normalizarVinculaciones(rawVinculacion) : [],
            nota: notas || '',
            fecha_registro: fechaActualColombia()
        };

        payload.push(registroDonante);
        numerosFila.push(numFila);

        if (fechaProximaValida) {
            recordatoriosAProcesar.push({
                fila: numFila,
                documento: documentoFinal,
                fecha_recordatorio: fechaProximaValida,
                monto_recordatorio: montoEsperadoNum,
                nota_recordatorio: `Aporte programado importado (${registroDonante.periodicidad || 'Periódico'})`
            });
        }
    });

    return { payload, recordatoriosAProcesar, errores, numerosFila };
}

let importacionDonantesEnCurso = false;

export async function finalizarImportacionDonantes(filas, event, onCompletado, revisar) {
    if (!tienePermiso('importar_donaciones')) {
        if (event?.target) event.target.value = '';
        return mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para importar donantes.');
    }
    if (importacionDonantesEnCurso) {
        if (event?.target) event.target.value = '';
        return mostrarNotificacion('alerta', 'Importación en curso', 'Espera a que termine la importación actual.');
    }
    importacionDonantesEnCurso = true;
    const sesion = getSesionEpoch();
    const verificarSesion = () => {
        if (sesion !== getSesionEpoch() || !tienePermiso('importar_donaciones')) {
            throw new Error('La sesión cambió durante la importación.');
        }
    };
    try {
        if (!filas || filas.length === 0) throw new Error('El archivo está vacío o no tiene el formato esperado.');
        const { payload, recordatoriosAProcesar, errores, numerosFila } = validarYPrepararImportacionDonantes(filas);
        const origen = await idImportacion('archivo-registro-donantes-v1', JSON.stringify(filas));
        const porFila = new Map();
        const candidatos = await Promise.all(payload.map(async (donante, i) => {
            const fila = numerosFila[i];
            const id = await idImportacion('registro-donante-v1', [origen, fila]);
            porFila.set(fila, id);
            return { ...donante, id };
        }));

        verificarSesion();
        erroresImportacionActuales = errores;

        if (payload.length === 0) {
            mostrarModalReporteErrores(`No se importó ningún registro nuevo (${errores.length} registros con error, duplicados u omitidos).`);
            return;
        }

        verificarSesion();
        if (revisar) {
            const estado = document.getElementById('estado-importar-donantes');
            if (estado) estado.innerText = 'Esperando confirmación…';
            if (!await revisar({ numerosFila, errores, recordatoriosAProcesar })) return;
            verificarSesion();
            if (estado) estado.innerText = 'Guardando y verificando los registros…';
        }
        const ids = candidatos.map(donante => donante.id);
        const previos = await consultarIds(supabaseClient, 'donantes', ids);
        const pendientes = candidatos.filter(donante => !previos.has(donante.id));
        verificarSesion();
        const resInsert = pendientes.length ? await donantesService.insertar(pendientes) : null;
        verificarSesion();
        const confirmados = await consultarIds(supabaseClient, 'donantes', ids);
        verificarSesion();
        const donantesInsertados = Array.isArray(resInsert?.data) ? resInsert.data : (resInsert?.data ? [resInsert.data] : []);

        if (resInsert?.duplicadosOmitidos?.length) {
            resInsert.duplicadosOmitidos.forEach(_dup => {
                errores.push({
                    fila: '-',
                    causa: 'Documento ya existente en BD',
                    detalle: 'Ya existe un donante para ese documento.'
                });
            });
        }

        if (resInsert?.fallidos?.length) {
            resInsert.fallidos.forEach(_f => {
                errores.push({
                    fila: '-',
                    causa: 'Error al registrar donante',
                    detalle: 'No se pudo guardar el registro. Verifica los campos.'
                });
            });
        }

        if (resInsert?.error && confirmados.size === 0) {
            if (errores.length > 0) {
                erroresImportacionActuales = errores;
                mostrarModalReporteErrores(`No se pudo insertar ningún donante nuevo (${errores.length} registro(s) con error o duplicados).`);
                return;
            }
            throw resInsert.error;
        }

        if (recordatoriosAProcesar.length) {
            const recordatorios = [];
            for (const { fila, fecha_recordatorio, monto_recordatorio, nota_recordatorio } of recordatoriosAProcesar) {
                const donante_id = porFila.get(fila);
                if (!confirmados.has(donante_id)) continue;
                recordatorios.push({
                    id: await idImportacion('recordatorio-importado-v1', [origen, fila]),
                    donante_id, fecha_recordatorio, monto_recordatorio, nota_recordatorio,
                    estado_recordatorio: 'Pendiente'
                });
            }
            try {
                await guardarFilasImportadas(supabaseClient, 'recordatorios_donacion', recordatorios, verificarSesion);
            } catch {
                verificarSesion();
                errores.push({ fila: '-', causa: 'Recordatorios sin confirmar',
                    detalle: 'Vuelve a cargar el mismo archivo sin modificarlo para confirmar los recordatorios pendientes.' });
            }
        }

        // Actualizar datos globales y refrescar UI
        if (typeof onCompletado === 'function') {
            await onCompletado();
        } else if (typeof window !== 'undefined' && typeof window.cargarDatosSupabase === 'function') {
            await window.cargarDatosSupabase();
        }

        // Ejecutar chequeo en segundo plano inmediatamente
        try {
            await ejecutarVerificacionSegundoPlano();
        } catch (_errCheck) { /* ignore */ }

        verificarSesion();
        const totalInsertados = donantesInsertados.length;
        const incompletos = donantesInsertados.filter(d => !d.nombre || d.nombre === 'Sin nombre registrado' || !d.documento || !d.telefono || !d.correo).length;

        if (errores.length > 0) {
            mostrarModalReporteErrores(`Importación completada: Se ingresaron ${totalInsertados} donante(s) al sistema (${incompletos} con campos faltantes señalados en rojo en la tabla), y se omitieron o rechazaron ${errores.length} fila(s).`);
        } else {
            const extraMsg = incompletos > 0 ? ` (${incompletos} registro(s) con campos vacíos marcados en rojo para completar)` : '';
            mostrarNotificacion('exito', 'Importación Exitosa', `Donantes confirmados: ${confirmados.size}. Nuevos en este intento: ${totalInsertados}.${extraMsg}`);
        }

    } catch (err) {
        if (sesion !== getSesionEpoch()) return;
        console.error('Error al importar donantes:', err);
        const infoError = clasificarErrorSupabase(err);
        mostrarNotificacion('peligro', infoError.titulo || 'Error de Importación', infoError.mensaje || 'No se pudo completar la importación.');
    } finally {
        importacionDonantesEnCurso = false;
        const statusEl = document.getElementById('estado-importar-donantes');
        if (statusEl) statusEl.innerText = '';
        if (event && event.target) event.target.value = '';
    }
}

export function mostrarModalReporteErrores(mensajeResumen) {
    let modal = document.getElementById('modal-reporte-errores');

    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-reporte-errores';
        document.body.appendChild(modal);
    }

    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-modal', 'true');
    modal.setAttribute('aria-label', 'Revisar errores de importación');
    modal.className = 'fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[50] flex items-center justify-center p-4 transition-all';
    modal.innerHTML = `
        <div class="bg-surface rounded-2xl max-w-2xl w-full shadow-2xl border border-line flex flex-col overflow-hidden" style="max-height: 90vh;">
            <div class="p-6 border-b border-line flex items-center justify-between bg-canvas shrink-0">
                <div>
                    <h3 class="font-bold text-lg text-ink">Reporte de Errores / Observaciones</h3>
                    <p class="text-xs text-muted mt-1">${escaparHTML(mensajeResumen)}</p>
                </div>
                <button type="button" data-reporte="cerrar" class="ui-icon-btn" aria-label="Cerrar reporte de errores">
                    <i class="fa-solid fa-xmark text-sm" aria-hidden="true"></i>
                </button>
            </div>

            <div class="p-6 flex flex-col bg-surface gap-4">
                <div class="shrink-0 flex gap-2">
                    <input type="text" id="buscar-error-reporte" aria-label="Buscar en el reporte" placeholder="Buscar por fila, motivo o detalle..." class="w-full px-4 py-2.5 border border-line rounded-xl text-sm focus:outline-none focus:border-line shadow-sm">
                    <button data-reporte="abrir" class="px-3 py-2 bg-subtle hover:bg-subtle text-ink text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap shadow-sm border border-line transition-colors" title="Abrir en pantalla completa">
                        <i class="fa-solid fa-arrow-up-right-from-square"></i> Nueva ventana
                    </button>
                    <button data-reporte="descargar" class="px-3 py-2 bg-subtle hover:bg-subtle text-ink text-xs font-semibold rounded-xl flex items-center gap-1.5 whitespace-nowrap shadow-sm border border-line transition-colors" title="Guardar como TXT">
                        <i class="fa-solid fa-download"></i> TXT
                    </button>
                </div>

                <div class="border border-line rounded-xl shadow-inner bg-surface relative block" style="height: 350px; overflow-y: auto; display: block;">
                    <table class="w-full text-left border-collapse">
                        <thead class="sticky top-0 bg-canvas border-b border-line text-xs text-muted uppercase font-bold z-10 shadow-sm">
                            <tr>
                                <th class="py-3 px-4 whitespace-nowrap w-28">FILA</th>
                                <th class="py-3 px-4">MOTIVO</th>
                                <th class="py-3 px-4">DETALLE</th>
                            </tr>
                        </thead>
                        <tbody id="tbody-reporte-errores" class="text-xs divide-y divide-line">
                        </tbody>
                    </table>
                </div>
            </div>

            <div class="p-5 border-t border-line flex justify-end bg-canvas shrink-0">
                <button data-reporte="cerrar" class="px-6 py-2.5 bg-slate-800 hover:bg-slate-900 text-white font-semibold text-sm rounded-xl transition-colors shadow-md">
                    Cerrar Reporte
                </button>
            </div>
        </div>
    `;

    modal.querySelector?.('#buscar-error-reporte')?.addEventListener('input', filtrarErroresReporte);
    const acciones = { cerrar: cerrarModalReporteErrores, abrir: abrirReporteEnNuevaVentana, descargar: descargarReporteErroresTXT };
    modal.querySelectorAll?.('[data-reporte]').forEach(boton => {
        boton.addEventListener('click', acciones[boton.dataset.reporte]);
    });
    renderizarFilasErrores(erroresImportacionActuales);
    modal.classList.remove('hidden');
}

export function renderizarFilasErrores(lista) {
    const tbody = document.getElementById('tbody-reporte-errores');
    if (!tbody) return;
    tbody.innerHTML = '';

    if (lista.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 3;
        td.className = 'py-6 text-center text-muted';
        td.textContent = 'No se encontraron errores o la lista está vacía.';
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
    }

    const fragment = document.createDocumentFragment();
    lista.forEach(err => {
        const tr = document.createElement('tr');
        tr.className = 'hover:bg-canvas';

        const tdFila = document.createElement('td');
        tdFila.className = 'py-2.5 px-4 font-mono font-bold text-danger';
        tdFila.textContent = `#${err.fila}`;

        const tdCausa = document.createElement('td');
        tdCausa.className = 'py-2.5 px-4 font-semibold text-ink';
        tdCausa.textContent = err.causa || '';

        const tdDetalle = document.createElement('td');
        tdDetalle.className = 'py-2.5 px-4 text-muted';
        tdDetalle.textContent = err.detalle || '';

        tr.appendChild(tdFila);
        tr.appendChild(tdCausa);
        tr.appendChild(tdDetalle);
        fragment.appendChild(tr);
    });
    tbody.appendChild(fragment);
}

export function filtrarErroresReporte() {
    const q = document.getElementById('buscar-error-reporte')?.value.toLowerCase() || '';
    const filtrados = erroresImportacionActuales.filter(e =>
        String(e.fila).includes(q) ||
        e.causa.toLowerCase().includes(q) ||
        e.detalle.toLowerCase().includes(q)
    );
    renderizarFilasErrores(filtrados);
}

export function cerrarModalReporteErrores() {
    const modal = document.getElementById('modal-reporte-errores');
    if (modal) modal.classList.add('hidden');
}

export async function descargarReporteErroresTXT() {
    if (!await permiteDescargarInforme()) return;
    if (!tienePermiso('exportar_excel') || !erroresImportacionActuales.length) return;
    const contenido = erroresImportacionActuales.map(e => `[Fila ${e.fila}] ${e.causa}: ${e.detalle}`).join('\n');
    const blob = new Blob([contenido], { type: 'text/plain;charset=utf-8' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `Reporte_Errores_Importacion_${obtenerFechaActualLocal()}.txt`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export async function abrirReporteEnNuevaVentana() {
    if (!tienePermiso('exportar_excel') || !erroresImportacionActuales.length) return;
    const win = window.open('', '_blank', 'width=800,height=600');
    if (!win) {
        mostrarNotificacion('alerta', 'Ventana Bloqueada', 'El navegador bloqueó la ventana emergente. Puedes revisar el reporte en el modal o descargarlo en TXT.');
        return;
    }

    win.opener = null;
    ventanasReporte.add(win);
    win.addEventListener('pagehide', () => ventanasReporte.delete(win), { once: true });
    if (!await permiteDescargarInforme() || win.closed) {
        win.close();
        return;
    }
    const doc = win.document;
    doc.title = 'Reporte de Errores de Importación';
    doc.head.innerHTML = '';
    doc.body.innerHTML = '';

    const metaCharset = doc.createElement('meta');
    metaCharset.setAttribute('charset', 'UTF-8');
    const style = doc.createElement('style');
    doc.documentElement.lang = 'es-CO';
    const tema = getComputedStyle(document.documentElement);
    for (const token of ['bg-canvas', 'bg-surface', 'text-primary', 'text-muted', 'border-subtle', 'status-danger']) {
        doc.documentElement.style.setProperty('--' + token, tema.getPropertyValue('--' + token));
    }
    style.textContent = `
        body { font: 1rem system-ui, sans-serif; padding: 1rem; color: var(--text-primary); background: var(--bg-canvas) }
        table { width: 100%; border-collapse: collapse; background: var(--bg-surface); overflow-wrap: anywhere }
        th, td { padding: .875rem; text-align: left; border-bottom: 1px solid var(--border-subtle) }
        th { color: var(--text-muted) }
        .fila { color: var(--status-danger); font-variant-numeric: tabular-nums }
    `;
    doc.head.appendChild(metaCharset);
    doc.head.appendChild(style);

    const h2 = doc.createElement('h2');
    h2.textContent = 'Detalle de Observaciones de Importación';

    const p = doc.createElement('p');
    p.style.fontSize = '14px';
    p.style.color = '#4A6480';
    p.textContent = `Total de filas omitidas o con error: ${erroresImportacionActuales.length}`;

    const table = doc.createElement('table');
    const thead = doc.createElement('thead');
    const trHead = doc.createElement('tr');
    ['Fila', 'Motivo', 'Detalle'].forEach(col => {
        const th = doc.createElement('th');
        th.textContent = col;
        trHead.appendChild(th);
    });
    thead.appendChild(trHead);

    const tbody = doc.createElement('tbody');
    erroresImportacionActuales.forEach(e => {
        const tr = doc.createElement('tr');

        const tdFila = doc.createElement('td');
        tdFila.className = 'fila';
        tdFila.textContent = `#${e.fila}`;

        const tdMotivo = doc.createElement('td');
        const strong = doc.createElement('strong');
        strong.textContent = e.causa || '';
        tdMotivo.appendChild(strong);

        const tdDetalle = doc.createElement('td');
        tdDetalle.textContent = e.detalle || '';

        tr.appendChild(tdFila);
        tr.appendChild(tdMotivo);
        tr.appendChild(tdDetalle);
        tbody.appendChild(tr);
    });

    table.appendChild(thead);
    table.appendChild(tbody);

    doc.body.appendChild(h2);
    doc.body.appendChild(p);
    doc.body.appendChild(table);
}

export { initImportacionDonaciones };
