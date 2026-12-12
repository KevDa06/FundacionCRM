/**
 * Utilidades de validación de datos para donantes, donaciones y contactos.
 */

export const CAMPOS_VALIDOS_DONANTE = {
    tipo: ['Natural', 'Juridica'],
    periodicidad: ['Ocasional', 'Mensual', 'Trimestral', 'Semestral', 'Anual'],
    estado: ['Activo', 'Inactivo', 'Retirado']
};

export const PERIODICIDADES_VALIDAS = ['Ocasional', 'Mensual', 'Trimestral', 'Semestral', 'Anual'];
export const MEDIOS_PAGO_VALIDOS = ['Transferencia', 'Efectivo', 'Tarjeta', 'PSE', 'Cheque', 'Otro'];

// Valida formato de correo electrónico
export function validarEmail(email) {
    if (email === null || email === undefined) return true;
    const trimmed = String(email).trim();
    if (trimmed === '') return true;

    // No permitir espacios internos
    if (/\s/.test(trimmed)) return false;

    // No permitir puntos consecutivos
    if (trimmed.includes('..')) return false;

    // Estructura usuario@dominio.tld con extensión de al menos 2 letras
    const regexEmail = /^[a-zA-Z0-9_%+-]+(?:\.[a-zA-Z0-9_%+-]+)*@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.[a-zA-Z]{2,}$/;
    return regexEmail.test(trimmed);
}

// Valida número de teléfono (admitiendo formatos colombianos e internacionales)
export function validarTelefono(telefono) {
    if (telefono === null || telefono === undefined) return true;
    const trimmed = String(telefono).trim();
    if (trimmed === '') return true;

    // Permitir opcionalmente '+' al inicio, seguido exclusivamente de dígitos, espacios, guiones y paréntesis
    if (!/^\+?[0-9\s\-()]+$/.test(trimmed)) {
        return false;
    }

    // Si tiene paréntesis, validar estructura básica: máximo 1 par y en orden de apertura/cierre
    const openParen = (trimmed.match(/\(/g) || []).length;
    const closeParen = (trimmed.match(/\)/g) || []).length;
    if (openParen !== closeParen || openParen > 1) {
        return false;
    }
    if (openParen === 1 && trimmed.indexOf('(') >= trimmed.indexOf(')')) {
        return false;
    }

    // Contar únicamente los dígitos
    const soloDigitos = trimmed.replace(/\D/g, '');

    // Exigir entre 7 y 15 dígitos según estándar internacional
    if (soloDigitos.length < 7 || soloDigitos.length > 15) {
        return false;
    }

    return true;
}

// Valida documento de identidad colombiano / NIT
export function validarDocumentoIdentidad(documento) {
    if (!documento) return false;
    const limpio = String(documento).trim();
    return limpio.length >= 3 && limpio.length <= 25;
}

// ==================== ENDURECIMIENTO DE IMPORTACIÓN EXCEL / CSV ====================
export const MAX_FILAS_IMPORTACION = 1000;
export const MONEDAS_IMPORTACION_PERMITIDAS = ['COP', 'USD', 'EUR'];
export const MONTO_MAXIMO_IMPORTACION = 100000000000; // 100 mil millones

export const LIMITES_LONGITUD_IMPORTACION = {
    nombre: 150,
    documento: 40,
    correo: 150,
    telefono: 30,
    tipo: 30,
    periodicidad: 30,
    estado: 30,
    medio: 60,
    comprobante: 80,
    destinacion: 100,
    nota: 500
};

/**
 * Sanitiza texto proveniente de archivos CSV/Excel eliminando caracteres de control,
 * delimitadores HTML peligrosos (<, >) y prefijos de inyección de fórmulas en hojas de cálculo.
 */
export function sanitizarTextoImportado(valor, opciones = {}) {
    if (valor === null || valor === undefined) return '';
    const { neutralizarFormula = true, permitirSaltosLinea = false } = opciones;

    let limpio = Array.from(String(valor))
        .filter(ch => {
            const code = ch.charCodeAt(0);
            return code === 9 || code === 10 || code === 13 || (code >= 32 && code !== 127);
        })
        .join('')
        .replace(/[<>]/g, '');

    if (!permitirSaltosLinea) {
        limpio = limpio.replace(/[\r\n]+/g, ' ');
    }

    limpio = limpio.trim();

    if (neutralizarFormula) {
        while (/^[=+\-@\t\r]/.test(limpio)) {
            limpio = limpio.slice(1).trim();
        }
    }

    return limpio;
}

export function validarLongitudMaxima(valor, maxLen) {
    if (valor === null || valor === undefined) return true;
    return String(valor).length <= maxLen;
}

export function validarMontoImportacion(valor) {
    if (valor === null || valor === undefined || String(valor).trim() === '') {
        return { valido: false, monto: 0, motivo: 'Monto obligatorio: debe ser un número finito mayor a 0.' };
    }

    if (typeof valor === 'number') {
        if (!Number.isFinite(valor) || valor <= 0 || valor > MONTO_MAXIMO_IMPORTACION) {
            return { valido: false, monto: 0, motivo: 'Monto inválido: debe ser un número finito mayor a 0.' };
        }
        return { valido: true, monto: valor, motivo: '' };
    }

    let raw = String(valor).trim().replace(/\s/g, '').replace(/\$/g, '');
    if (!raw || !/^-?[\d.,]+$/.test(raw)) {
        return { valido: false, monto: 0, motivo: 'Monto inválido: contiene caracteres no numéricos.' };
    }

    if (raw.includes(',') && raw.includes('.')) {
        if (raw.lastIndexOf(',') > raw.lastIndexOf('.')) {
            raw = raw.replace(/\./g, '').replace(',', '.');
        } else {
            raw = raw.replace(/,/g, '');
        }
    } else if (raw.includes(',')) {
        const parts = raw.split(',');
        raw = parts[parts.length - 1].length === 2 ? raw.replace(',', '.') : raw.replace(/,/g, '');
    } else if ((raw.match(/\./g) || []).length > 1) {
        if (/^-?\d{1,3}(\.\d{3})+$/.test(raw)) {
            raw = raw.replace(/\./g, '');
        } else {
            return { valido: false, monto: 0, motivo: 'Monto inválido: formato de separadores incorrecto.' };
        }
    }

    const n = Number(raw);
    if (!Number.isFinite(n) || n <= 0 || n > MONTO_MAXIMO_IMPORTACION) {
        return { valido: false, monto: 0, motivo: 'Monto inválido: debe ser un número finito mayor a 0.' };
    }

    return { valido: true, monto: n, motivo: '' };
}

export function validarMonedaImportacion(valor) {
    const raw = sanitizarTextoImportado(valor, { neutralizarFormula: true }).toUpperCase();
    if (!raw) {
        return { valido: true, moneda: 'COP', motivo: '' };
    }
    if (!MONEDAS_IMPORTACION_PERMITIDAS.includes(raw)) {
        return {
            valido: false,
            moneda: '',
            motivo: `Moneda no permitida ("${raw}"). Valores válidos: ${MONEDAS_IMPORTACION_PERMITIDAS.join(', ')}.`
        };
    }
    return { valido: true, moneda: raw, motivo: '' };
}

export function validarFechaImportacion(valor) {
    if (valor === null || valor === undefined || String(valor).trim() === '') {
        return { valido: false, fecha: '', motivo: 'Fecha obligatoria (formato YYYY-MM-DD).' };
    }

    let iso = '';
    if (valor instanceof Date) {
        if (Number.isNaN(valor.getTime())) {
            return { valido: false, fecha: '', motivo: 'Fecha inválida.' };
        }
        const yyyy = valor.getUTCFullYear();
        const mm = String(valor.getUTCMonth() + 1).padStart(2, '0');
        const dd = String(valor.getUTCDate()).padStart(2, '0');
        iso = `${yyyy}-${mm}-${dd}`;
    } else {
        const raw = sanitizarTextoImportado(valor, { neutralizarFormula: false });
        if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
            iso = raw;
        } else {
            const matchLatam = raw.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
            if (matchLatam) {
                iso = `${matchLatam[3]}-${matchLatam[2].padStart(2, '0')}-${matchLatam[1].padStart(2, '0')}`;
            } else {
                const matchIsoSlash = raw.match(/^(\d{4})\/(\d{1,2})\/(\d{1,2})$/);
                if (matchIsoSlash) {
                    iso = `${matchIsoSlash[1]}-${matchIsoSlash[2].padStart(2, '0')}-${matchIsoSlash[3].padStart(2, '0')}`;
                }
            }
        }
    }

    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
        return { valido: false, fecha: '', motivo: 'Fecha inválida (usa formato YYYY-MM-DD o DD/MM/YYYY).' };
    }

    const [y, m, d] = iso.split('-').map(n => parseInt(n, 10));
    const maxYear = new Date().getFullYear() + 1;
    if (y < 1900 || y > maxYear || m < 1 || m > 12 || d < 1 || d > 31) {
        return { valido: false, fecha: '', motivo: 'Fecha fuera de rango válido.' };
    }

    const fechaObj = new Date(y, m - 1, d, 0, 0, 0, 0);
    if (fechaObj.getFullYear() !== y || fechaObj.getMonth() !== m - 1 || fechaObj.getDate() !== d) {
        return { valido: false, fecha: '', motivo: 'Fecha inexistente en el calendario.' };
    }

    return { valido: true, fecha: iso, motivo: '' };
}

// Límites técnicos anteriores a la conversión a objetos. Leer una fila extra
// permite detectar excesos sin importar un prefijo truncado como carga válida.
export const MAX_BYTES_IMPORTACION = 10 * 1024 * 1024;
export const OPCIONES_LECTURA_EXCEL = {
    type: 'array', cellDates: true, cellHTML: false, cellFormula: true,
    sheets: 0, sheetRows: MAX_FILAS_IMPORTACION * 2 + 2
};

export function validarHojaImportada(hoja, xlsx) {
    if (!hoja?.['!ref']) throw new Error('Hoja vacía.');
    const rango = xlsx.utils.decode_range(hoja['!fullref'] || hoja['!ref']);
    if (rango.e.r > MAX_FILAS_IMPORTACION * 2 || rango.e.c >= 128) {
        throw new Error('Hoja demasiado extensa.');
    }
    if (Object.values(hoja).some(celda => celda?.f || celda?.F)) {
        throw new Error('Importa solo valores, sin fórmulas.');
    }
}

export function csvConErrores(resultado) {
    return Boolean(resultado.meta?.fields?.length > 128 || resultado.meta?.truncated || resultado.errors?.length ||
        Object.keys(resultado.meta?.renamedHeaders || {}).length);
}
