import { MAX_BYTES_IMPORTACION, MAX_FILAS_IMPORTACION, OPCIONES_LECTURA_EXCEL, validarHojaImportada } from '../../utils/validation.js';
import { verificarContenedorExcel } from '../../utils/limitesExcel.js';

function tablaImportada(datos) {
    const [cabeceras, ...filas] = datos;
    if (!cabeceras?.some(Boolean) || !filas.some(f => f.some(Boolean))) throw new Error('El archivo no contiene registros.');
    if (cabeceras.length > 128 || filas.length > MAX_FILAS_IMPORTACION ||
        filas.some(f => f.length > cabeceras.length)) throw new Error('El archivo supera los límites de filas o columnas.');
    const presentes = cabeceras.map(s => String(s).trim().toLowerCase()).filter(Boolean);
    if (new Set(presentes).size !== presentes.length) throw new Error('Los encabezados deben ser únicos.');
    return { cabeceras, filas };
}

export async function leerArchivoImportacion(archivo, tipo) {
    if (!archivo.size || archivo.size > MAX_BYTES_IMPORTACION) throw new Error('Usa un archivo de hasta 10 MiB con datos.');
    if (/\.csv$/i.test(archivo.name)) {
        if (tipo === 'combinado') throw new Error('La importación combinada requiere un libro XLSX con dos hojas.');
        const { default: Papa } = await import('papaparse');
        const contenido = await archivo.text();
        if (contenido.includes('\0') || contenido.includes('\ufffd')) throw new Error('Guarda el CSV en formato UTF-8.');
        const parsed = Papa.parse(contenido, { preview: MAX_FILAS_IMPORTACION + 2, skipEmptyLines: false });
        if (parsed.errors.some(e => e.code !== 'UndetectableDelimiter') || parsed.meta.truncated) {
            throw new Error('No fue posible leer el CSV completo.');
        }
        // La última línea vacía de un CSV terminado por salto no ocupa una fila de datos.
        while (parsed.data.at(-1)?.every(c => c === '')) parsed.data.pop();
        return { principal: tablaImportada(parsed.data) };
    }
    if (!/\.xlsx$/i.test(archivo.name)) throw new Error('Usa un archivo CSV o XLSX.');
    const datos = await archivo.arrayBuffer();
    await verificarContenedorExcel(datos, archivo.name);
    const x = await import('xlsx');
    const opciones = { ...OPCIONES_LECTURA_EXCEL, sheetRows: MAX_FILAS_IMPORTACION + 2 };
    if (tipo === 'combinado') opciones.sheets = ['Donantes', 'Donaciones'];
    const libro = x.read(datos, opciones);
    const leerHoja = nombre => {
        const hoja = libro.Sheets[nombre];
        validarHojaImportada(hoja, x);
        const rango = x.utils.decode_range(hoja['!fullref'] || hoja['!ref']);
        if (rango.s.r !== 0) throw new Error('Pon los encabezados en la primera fila.');
        const numeros = {};
        for (const [clave, celda] of Object.entries(hoja)) {
            if (celda?.t !== 'n') continue;
            if (Number.isInteger(celda.v) && Math.abs(celda.v) >= 1e15) {
                throw new Error('Guarda como texto las identificaciones de 16 dígitos o más (celda ' + clave + ').');
            }
            const { r, c } = x.utils.decode_cell(clave);
            if (r > 0) (numeros[r - 1] ||= {})[c - rango.s.c] = celda.v;
        }
        return { ...tablaImportada(x.utils.sheet_to_json(hoja, {
            header: 1, defval: '', raw: false, dateNF: 'yyyy-mm-dd', blankrows: true
        })), numeros };
    };
    if (tipo === 'combinado') return { Donantes: leerHoja('Donantes'), Donaciones: leerHoja('Donaciones') };
    return { principal: leerHoja(libro.SheetNames[0]) };
}
