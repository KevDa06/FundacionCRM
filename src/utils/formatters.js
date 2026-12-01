/**
 * Utilidades para formateo de texto, moneda, números y sanitización.
 */

// Función auxiliar para sanitizar e impedir inyecciones XSS
export function escaparHTML(texto) {
    if (texto === null || texto === undefined) return '';
    return String(texto)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

export const escapeHTML = escaparHTML;

// Escapa valores que serán interpolados en un string JS de comilla simple dentro de un atributo HTML
export function escaparAtributoJS(valor) {
    if (valor === null || valor === undefined) return '';
    const jsSeguro = String(valor)
        .replace(/\\/g, '\\\\')
        .replace(/'/g, "\\'")
        .replace(/"/g, '\\"')
        .replace(/[\r\n\u2028\u2029]/g, '');
    return escaparHTML(jsSeguro);
}

// Valida que una URL dinámica use un protocolo permitido (bloquea javascript:, data:, vbscript:, etc.)
export function sanitizarUrlSegura(url, protocolosPermitidos = ['https:', 'http:', 'mailto:', 'tel:']) {
    if (url === null || url === undefined) return '#';
    const raw = Array.from(String(url))
        .filter(ch => {
            const code = ch.charCodeAt(0);
            return code > 31 && code !== 127;
        })
        .join('')
        .trim();
    if (!raw || raw === '#') return '#';
    const lower = raw.toLowerCase();
    const protocoloMatch = lower.match(/^([a-z][a-z0-9+.-]*:)/);
    if (!protocoloMatch) return '#';
    return protocolosPermitidos.includes(protocoloMatch[1]) ? raw : '#';
}

// Normaliza documentos para búsqueda y comparación evitando diferencias de formato o tildes
export function normalizarDocumento(doc) {
    if (!doc) return '';
    const str = String(doc).trim();
    if (str.includes('@')) {
        return str.toLowerCase();
    }
    return str
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^a-zA-Z0-9]/g, '')
        .toLowerCase();
}

// Tasas de cambio predeterminadas
export const TASAS_CAMBIO_DEFAULT = { 'COP': 1, 'USD': 4000, 'EUR': 4400 };
export const LOC_MONEDA_DEFAULT = { 'COP': 'es-CO', 'USD': 'en-US', 'EUR': 'es-ES' };

// Formatea un monto expresado en COP a la moneda actualmente seleccionada
export function formatearMoneda(montoEnCop, monedaActual = 'COP', tasas = TASAS_CAMBIO_DEFAULT, locales = LOC_MONEDA_DEFAULT) {
    const tasa = tasas[monedaActual] || 1;
    const valorConvertido = (Number(montoEnCop) || 0) / tasa;
    const loc = locales[monedaActual] || 'es-CO';
    return new Intl.NumberFormat(loc, {
        style: 'currency',
        currency: monedaActual,
        minimumFractionDigits: (monedaActual === 'COP') ? 0 : 2
    }).format(valorConvertido);
}

// Formatea un monto con su moneda estática respectiva
export function formatearMonedaEstatica(monto, moneda = 'COP', locales = LOC_MONEDA_DEFAULT) {
    const loc = locales[moneda] || 'es-CO';
    return new Intl.NumberFormat(loc, {
        style: 'currency',
        currency: moneda || 'COP',
        minimumFractionDigits: (moneda === 'COP') ? 0 : 2
    }).format(Number(monto) || 0);
}

// Convierte un aporte en moneda extranjera a COP
export function normalizarACOP(montoOriginal, monedaAporte = 'COP', tasas = TASAS_CAMBIO_DEFAULT) {
    return (parseFloat(montoOriginal) || 0) * (tasas[monedaAporte] || 1);
}

// Sanitización de fórmulas para exportaciones a Excel (evita Formula Injection)
export function sanitizarValorExcel(valor) {
    if (valor === null || valor === undefined) return '';
    if (typeof valor === 'number' || typeof valor === 'boolean') return valor;
    const str = String(valor);
    if (str.length > 0) {
        const primerChar = str.charAt(0);
        if (primerChar === '=' || primerChar === '+' || primerChar === '-' || primerChar === '@' || primerChar === '\t' || primerChar === '\r') {
            return `'${str}`;
        }
    }
    return str;
}

let xlsxCache = null;
let xlsxLoadPromise = null;

function resolverModuloXLSX(mod) {
    if (mod && mod.utils) return mod;
    if (mod && mod.default && mod.default.utils) return mod.default;
    return null;
}

export function obtenerLibreriaXLSXSync() {
    if (xlsxCache && xlsxCache.utils) return xlsxCache;
    if (typeof globalThis !== 'undefined' && globalThis.XLSX && globalThis.XLSX.utils) {
        xlsxCache = globalThis.XLSX;
        return xlsxCache;
    }
    if (typeof window !== 'undefined' && window.XLSX && window.XLSX.utils) {
        xlsxCache = window.XLSX;
        return xlsxCache;
    }
    return null;
}

export async function cargarXLSX() {
    const existente = obtenerLibreriaXLSXSync();
    if (existente) return existente;

    if (!xlsxLoadPromise) {
        xlsxLoadPromise = import('xlsx')
            .then((mod) => {
                const resuelto = resolverModuloXLSX(mod);
                if (resuelto) {
                    xlsxCache = resuelto;
                    if (typeof window !== 'undefined' && !window.XLSX) {
                        window.XLSX = resuelto;
                    }
                }
                return resuelto;
            })
            .catch((err) => {
                xlsxLoadPromise = null;
                throw err;
            });
    }

    return xlsxLoadPromise;
}

export function sanitizarFilaExcel(fila) {
    if (!fila || typeof fila !== 'object') return fila;
    if (Array.isArray(fila)) {
        return fila.map(sanitizarValorExcel);
    }
    const filaLimpia = {};
    for (const [clave, valor] of Object.entries(fila)) {
        filaLimpia[clave] = sanitizarValorExcel(valor);
    }
    return filaLimpia;
}

export function construirLibroExcel(nombreHoja, filas, anchos = [], xlsxLib = null) {
    const x = resolverModuloXLSX(xlsxLib) || obtenerLibreriaXLSXSync();
    if (!x || !x.utils) return null;
    const filasSeguras = Array.isArray(filas) ? filas.map(sanitizarFilaExcel) : [];
    const hoja = x.utils.json_to_sheet(filasSeguras);
    if (anchos.length) hoja['!cols'] = anchos.map(w => ({ wch: w }));
    const libro = x.utils.book_new();
    x.utils.book_append_sheet(libro, hoja, nombreHoja);
    return libro;
}

export function descargarExcel(nombreArchivo, libro, xlsxLib = null) {
    const x = resolverModuloXLSX(xlsxLib) || obtenerLibreriaXLSXSync();
    if (!x || !libro || !nombreArchivo) {
        console.error('Librería XLSX o libro no disponible para descargar Excel:', nombreArchivo);
        return false;
    }
    if (typeof document === 'undefined') {
        return false;
    }

    // Método primario vía Blob + enlace temporal con revocación diferida para máxima compatibilidad en iframes y Chromium
    if (typeof Blob !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        try {
            const wbout = x.write(libro, { bookType: 'xlsx', type: 'array', compression: true });
            const blob = new Blob([wbout], {
                type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
            });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = nombreArchivo;
            a.rel = 'noopener';
            a.style.display = 'none';
            const contenedor = document.body || document.documentElement;
            if (contenedor) {
                contenedor.appendChild(a);
                a.click();
                setTimeout(() => {
                    try {
                        a.remove();
                    } catch (_errRemove) { /* noop */ }
                    try {
                        URL.revokeObjectURL(url);
                    } catch (_errRevoke) { /* noop */ }
                }, 1500);
                return true;
            }
            URL.revokeObjectURL(url);
        } catch (blobErr) {
            console.warn('Error en descarga Blob de Excel, intentando fallback writeFile:', blobErr);
        }
    }

    try {
        x.writeFile(libro, nombreArchivo, { compression: true });
        return true;
    } catch (err) {
        console.error('Error en XLSX.writeFile:', err);
        return false;
    }
}

// Formatea valores de auditoría para comparativas
export function formatearValorAuditoria(campo, valor) {
    if (valor === null || valor === undefined || valor === '') return '<em class="text-slate-400 font-normal">vacío</em>';
    if (campo === 'monto') {
        const num = Number(valor);
        return isNaN(num) ? escaparHTML(String(valor)) : escaparHTML(formatearMonedaEstatica(num, 'COP'));
    }
    if (campo === 'activo') {
        return valor ? '<span class="text-emerald-600 font-semibold">Activo</span>' : '<span class="text-rose-600 font-semibold">Inactivo</span>';
    }
    return escaparHTML(String(valor));
}
