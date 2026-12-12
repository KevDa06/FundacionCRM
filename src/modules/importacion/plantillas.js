import { cargarXLSX, sanitizarValorExcel } from '../../utils/formatters.js';
import { MAX_FILAS_IMPORTACION } from '../../utils/validation.js';
import { hojasImportacion } from './definiciones.js';

export const VERSION_PLANTILLAS = '2.0';

export function construirPlantilla(tipo, destinaciones, x) {
    const definiciones = Object.entries(hojasImportacion(tipo, destinaciones));
    const libro = x.utils.book_new();
    const formato = [];
    const listas = [];
    for (const [nombre, campos] of definiciones) {
        const hoja = x.utils.aoa_to_sheet([campos.map(c => c.nombre), campos.map(() => '')]);
        hoja['!cols'] = campos.map(c => ({ wch: Math.min(40, Math.max(17, c.nombre.length + 3)) }));
        for (const [i, campo] of campos.entries()) {
            hoja[x.utils.encode_cell({ r: 1, c: i })].z = campo.formato;
        }
        x.utils.book_append_sheet(libro, hoja, nombre);
        formato.push(campos.map((c, i) => {
            if (!c.valores?.length) return '';
            const codigo = 'ListaImportacion' + (listas.length + 1);
            listas.push({ codigo, valores: c.valores });
            const columna = x.utils.encode_col(i);
            return `<dataValidation type="list" allowBlank="${c.requerido ? 0 : 1}" showErrorMessage="0" sqref="${columna}2:${columna}${MAX_FILAS_IMPORTACION + 1}"><formula1>${codigo}</formula1></dataValidation>`;
        }).filter(Boolean));
    }
    const ejemplos = definiciones.flatMap(([nombre, campos]) => [
        [nombre], campos.map(c => c.nombre), campos.map(c => sanitizarValorExcel(c.ejemplo)), []
    ]);
    x.utils.book_append_sheet(libro, x.utils.aoa_to_sheet(ejemplos), 'Ejemplos ficticios');
    const instrucciones = x.utils.aoa_to_sheet([
        ['Versión', VERSION_PLANTILLAS],
        ['Cómo empezar', 'Diligencia las hojas de datos. Usa las filas ficticias únicamente como ejemplo.'],
        ['Documentos', 'Conserva el formato Texto, incluidos los ceros iniciales.'],
        ['Actualizaciones', 'Usa el documento vigente. Los campos vacíos conservan su valor.'],
        ['Relación entre hojas', 'Donaciones.Documento_Donante se vincula a Donantes.Documento o a un documento existente.'],
        [], ['Hoja', 'Campo', 'Obligatorio', 'Descripción'],
        ...definiciones.flatMap(([nombre, campos]) => campos.map(c => [nombre, c.nombre, c.requerido ? 'Sí' : 'No', c.descripcion]))
    ]);
    instrucciones['!cols'] = [{ wch: 24 }, { wch: 64 }, { wch: 14 }, { wch: 72 }];
    x.utils.book_append_sheet(libro, instrucciones, 'Instrucciones');
    if (listas.length) {
        const filas = [listas.map(l => l.codigo)];
        for (let i = 0; i < Math.max(...listas.map(l => l.valores.length)); i++) filas.push(listas.map(l => l.valores[i] || ''));
        x.utils.book_append_sheet(libro, x.utils.aoa_to_sheet(filas), 'Valores permitidos');
        libro.Workbook = { Names: listas.map(({ codigo, valores }, i) => {
            const col = x.utils.encode_col(i);
            return { Name: codigo, Ref: `'Valores permitidos'!$${col}$2:$${col}$${valores.length + 1}` };
        }) };
    }
    // SheetJS Community escribe el libro y el ZIP. OOXML guarda las listas en cada hoja.
    const zip = x.CFB.read(new Uint8Array(x.write(libro, { type: 'array', bookType: 'xlsx' })), { type: 'array' });
    for (const [i, validaciones] of formato.entries()) {
        const ruta = 'xl/worksheets/sheet' + (i + 1) + '.xml';
        const entrada = x.CFB.find(zip, '/' + ruta);
        const texto = new TextDecoder().decode(entrada.content);
        const datos = validaciones.length ? `<dataValidations count="${validaciones.length}">${validaciones.join('')}</dataValidations>` : '';
        const estilos = new Map([...texto.matchAll(/<c r="([A-Z]+)2" s="(\d+)"/g)].map(match => [match[1], match[2]]));
        const actualizado = texto.replace(/(<col min="(\d+)"[^>]*)(\/>)/g, (original, atributos, numero, cierre) => {
            const estilo = estilos.get(x.utils.encode_col(Number(numero) - 1));
            return estilo ? atributos + ' style="' + estilo + '"' + cierre : original;
        });
        const posicion = actualizado.includes('<ignoredErrors>') ? '<ignoredErrors>' : '</worksheet>';
        entrada.content = new TextEncoder().encode(actualizado.replace(posicion, datos + posicion));
        entrada.size = entrada.content.length;
    }
    return { xlsx: x.CFB.write(zip, { fileType: 'zip', type: 'array', compression: true }), definiciones };
}

export async function descargarPlantillaNueva(tipo, destinaciones, formato, verificar) {
    let blob;
    if (formato === 'csv') {
        const [, campos] = Object.entries(hojasImportacion(tipo, destinaciones))[0];
        blob = new Blob(['\ufeff', campos.map(c => c.nombre).join(';'), '\r\n'],
            { type: 'text/csv;charset=utf-8' });
    } else {
        const x = await cargarXLSX();
        const { xlsx } = construirPlantilla(tipo, destinaciones, x);
        blob = new Blob([xlsx], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    }
    verificar();
    const enlace = document.createElement('a');
    const url = URL.createObjectURL(blob);
    enlace.href = url;
    enlace.download = 'Plantilla_' + tipo + '_v' + VERSION_PLANTILLAS + '.' + formato;
    enlace.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
