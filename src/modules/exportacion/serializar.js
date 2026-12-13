import { construirLibroExcel, sanitizarValorExcel } from '../../utils/formatters.js';

export function serializarInforme(formato, columnas, datos, agrupar = false) {
    return serializarHojas(formato, [{ columnas, datos, agrupar }]);
}

export async function serializarHojas(formato, hojas) {
    if (formato === 'csv') {
        const [{ columnas, datos }] = hojas;
        const encabezados = columnas.map(c => c.titulo);
        const escapar = valor => '"' + String(sanitizarValorExcel(valor) ?? '').replaceAll('"', '""') + '"';
        const filas = datos.map(r => encabezados.map(c => r.fila[c]));
        const contenido = [encabezados, ...filas].map(fila => fila.map(escapar).join(',')).join('\r\n');
        return new Blob(['\ufeff', contenido], { type: 'text/csv;charset=utf-8' });
    }

    const xlsx = await import('xlsx');
    const libro = xlsx.utils.book_new();
    for (const { nombre, columnas, datos, agrupar } of hojas) {
        if (agrupar && datos.length) {
            for (const [grupo, registros] of Map.groupBy(datos, d => d.grupo)) {
                agregarHoja(xlsx, libro, nombre ? nombre + ' ' + grupo : grupo, columnas, registros);
            }
        } else {
            agregarHoja(xlsx, libro, nombre || 'Informe', columnas, datos);
        }
    }
    const bytes = xlsx.write(libro, { bookType: 'xlsx', type: 'array', compression: true });
    return new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
}

function agregarHoja(xlsx, libro, nombre, columnas, registros) {
    const filas = registros.map(r => r.fila);
    const origen = construirLibroExcel(nombre, filas, columnas.map(c => c.ancho || 22), xlsx);
    const hoja = origen.Sheets[nombre];
    if (!filas.length) xlsx.utils.sheet_add_aoa(hoja, [columnas.map(c => c.titulo)], { origin: 'A1' });
    hoja['!autofilter'] = { ref: hoja['!ref'] };
    for (const [i, { titulo }] of columnas.entries()) {
        for (const [j, fila] of filas.entries()) {
            const celda = hoja[xlsx.utils.encode_cell({ r: j + 1, c: i })];
            const valor = fila[titulo];
            if (celda?.t === 'n' && /^(Monto|Total )/.test(titulo)) {
                celda.z = '#,##0.00';
            } else if (celda?.t === 's' && /Fecha|donación|programada/.test(titulo) && /^\d{4}-\d{2}-\d{2}$/.test(valor)) {
                celda.t = 'n';
                celda.v = Date.parse(valor) / 86400000 + 25569;
                celda.z = 'yyyy-mm-dd';
            }
        }
    }
    xlsx.utils.book_append_sheet(libro, hoja, nombre);
}
