import { CAMPOS_VALIDOS_DONANTE, MEDIOS_PAGO_VALIDOS, MONEDAS_IMPORTACION_PERMITIDAS } from '../../utils/validation.js';

const campo = (nombre, descripcion, ejemplo, { requerido = false, valores, aliases = [], formato = '@' } = {}) =>
    ({ nombre, descripcion, ejemplo, requerido, valores, aliases, formato });
const documento = campo('Documento', 'Documento como texto, incluidos los ceros iniciales.', '000909090',
    { requerido: true, aliases: ['Documento (CC o NIT)', 'Cédula', 'NIT'] });
const periodicidad = campo('Periodicidad', 'Frecuencia del aporte.', 'Mensual',
    { valores: CAMPOS_VALIDOS_DONANTE.periodicidad, aliases: ['Periodicidad_Aporte', 'Periodicidad_Ocasional_Mensual_Anual'] });
const estado = campo('Estado', 'Estado de la relación con la fundación.', 'Activo',
    { valores: CAMPOS_VALIDOS_DONANTE.estado, aliases: ['Estado_Donante'] });
const donantes = [
    campo('Nombre_Razon_Social', 'Nombre o razón social.', 'Persona Sintética Ejemplo', { requerido: true, aliases: ['Nombre', 'Nombre o Razón Social', 'Razon_Social'] }),
    documento, campo('Tipo_Persona', 'Tipo de persona.', 'Natural', { valores: CAMPOS_VALIDOS_DONANTE.tipo, aliases: ['Tipo', 'Tipo_Natural_Juridica'] }),
    campo('Vinculacion', 'Padrino, Beneficiario o ambos separados por coma.', 'Padrino', { valores: ['Padrino', 'Beneficiario', 'Padrino, Beneficiario'], aliases: ['Vinculaciones', 'Clasificacion', 'Rol_Vinculacion'] }),
    campo('Fecha_Nacimiento_YYYY_MM_DD', 'Fecha YYYY-MM-DD. Para cumpleaños sin año, ----MM-DD.', '1998-04-15', { aliases: ['Fecha_Nacimiento', 'fecha_nac'] }),
    campo('Telefono', 'Teléfono como texto.', '3000000000', { aliases: ['Celular', 'Movil'] }),
    campo('Correo', 'Correo electrónico.', 'persona@example.invalid', { aliases: ['Email', 'Correo Electrónico'] }),
    periodicidad, estado, campo('Notas', 'Observación opcional.', '', { aliases: ['Observaciones', 'Nota'] }),
    campo('Fecha_Proxima_Donacion_YYYY_MM_DD', 'Fecha de recordatorio, si aplica.', '', { aliases: ['Fecha_Recordatorio', 'Fecha_Proxima_Donacion', 'Proxima_Donacion'] }),
    campo('Monto_Habitual_Opcional', 'Monto estimado del recordatorio en COP.', '', { formato: '#,##0.00', aliases: ['Monto_Habitual', 'Monto_Esperado', 'Monto_Recordatorio'] })
];

function donaciones(destinaciones) {
    return [
        { ...documento, nombre: 'Documento_Donante', aliases: ['Documento', 'Cédula', 'NIT', 'NIT_Donante', 'Identificacion'] },
        campo('Fecha_Donacion', 'Fecha YYYY-MM-DD.', '2026-01-15', { requerido: true, aliases: ['Fecha', 'Fecha_Donación_YYYY_MM_DD'] }),
        campo('Monto', 'Número positivo. Sin símbolo de moneda.', 25000, { requerido: true, formato: '#,##0.00', aliases: ['Valor', 'Importe', 'Total'] }),
        campo('Moneda', 'Código ISO de la moneda.', 'COP', { requerido: true, valores: MONEDAS_IMPORTACION_PERMITIDAS, aliases: ['Moneda_Aporte', 'Divisa'] }),
        campo('Medio_Pago', 'Forma de pago registrada.', 'Transferencia', { valores: MEDIOS_PAGO_VALIDOS, aliases: ['Medio', 'Método', 'Forma_Pago', 'Medio de Pago'] }),
        campo('Destinacion', 'Nombre exacto de una destinación existente.', destinaciones[0] || '', { valores: destinaciones, aliases: ['Destino', 'Programa', 'Fondo', 'Proyecto'] }),
        campo('Comprobante', 'Referencia verificable del pago.', 'EJEMPLO-001', { aliases: ['Referencia', 'Recibo', 'No_Recibo'] }),
        campo('Notas', 'Observación opcional.', '', { aliases: ['Observaciones', 'Nota', 'Descripción', 'Concepto'] }),
        campo('Donante_ID', 'Identificador interno para plantillas anteriores.', '', { aliases: ['ID_Donante'] }),
        campo('Nombre_Donante', 'Nombre para plantillas anteriores.', '', { aliases: ['Nombre', 'Nombre_Razon_Social', 'Donante'] }),
        campo('Correo_Donante', 'Correo para plantillas anteriores.', '', { aliases: ['Correo', 'Email'] })
    ];
}

export const MODOS_IMPORTACION = {
    donantes: 'Registro de donantes', donaciones: 'Registro de donaciones',
    combinado: 'Registro de donantes y donaciones', actualizar: 'Actualizar donantes existentes'
};

export function hojasImportacion(tipo, destinaciones = []) {
    if (tipo === 'actualizar') return { Actualizar: [documento, { ...periodicidad, ejemplo: 'Trimestral' }, { ...estado, ejemplo: 'Inactivo' }] };
    if (tipo === 'combinado') return { Donantes: donantes, Donaciones: donaciones(destinaciones) };
    if (tipo === 'donaciones') return { Donaciones: donaciones(destinaciones) };
    return { Donantes: donantes };
}

export const normalizarCabecera = valor => String(valor || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');

export function sugerirCorrespondencia(campos, cabeceras) {
    const normalizadas = cabeceras.map(normalizarCabecera);
    return campos.map(({ nombre, aliases }) => {
        const compatibles = [nombre, ...aliases].map(normalizarCabecera);
        return normalizadas.findIndex(cabecera => compatibles.includes(cabecera));
    });
}
