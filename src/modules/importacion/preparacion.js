import { validarYPrepararImportacionDonantes } from './index.js';
import { validarFilasDonacion } from './importacionDonaciones.js';
import { consultarIds, guardarDonacionesImportadas, guardarFilasImportadas, idImportacion } from './conciliacion.js';
import { actualizarSiVigente, insertar } from '../../services/donantesService.js';
import { isMockActive, supabaseClient } from '../../services/supabase.js';
import { CAMPOS_VALIDOS_DONANTE } from '../../utils/validation.js';

const clave = valor => String(valor ?? '').trim().toLowerCase();
const posibleFormula = /^[\s'\u200b\ufeff]*[=@]|^[\s'\u200b\ufeff]*[+-]\s*[a-z]|^[\s'\u200b\ufeff]*[+-]\s*\d.*[=|!]/i;
const errorFila = (hoja, fila, campo, motivo) => ({ hoja, fila, campo, motivo });

export function aplicarCorrespondencia({ cabeceras, filas, numeros }, campos, origenes, hoja) {
    const errores = [];
    const usados = origenes.filter(i => i !== -1);
    if (new Set(usados).size !== usados.length || usados.some(i => i < 0 || i >= cabeceras.length)) {
        throw new Error('Asocia cada columna de origen a un solo campo.');
    }
    const registros = filas.map((fila, i) => {
        if (!fila.some(v => String(v ?? '').trim())) return null;
        const registro = Object.fromEntries(campos.map((c, j) => {
            const columna = origenes[j];
            const numero = c.formato !== '@' ? numeros?.[i]?.[columna] : undefined;
            return [c.nombre, String(numero ?? fila[columna] ?? '').trim()];
        }));
        const erroresIniciales = errores.length;
        for (const campo of campos) {
            const valor = registro[campo.nombre];
            const identidadAlterna = campo.nombre === 'Documento_Donante' &&
                (registro.Donante_ID || registro.Nombre_Donante || registro.Correo_Donante);
            if (!valor && campo.requerido && !identidadAlterna) errores.push(errorFila(hoja, i + 2, campo.nombre, 'Campo obligatorio.'));
            if (posibleFormula.test(valor)) errores.push(errorFila(hoja, i + 2, campo.nombre, 'Contenido con apariencia de fórmula.'));
            if (valor && campo.valores?.length && !campo.valores.some(v => clave(v) === clave(valor))) {
                errores.push(errorFila(hoja, i + 2, campo.nombre, 'El valor no está en el catálogo permitido.'));
            }
        }
        return errores.length === erroresIniciales ? registro : null;
    });
    return { registros, errores };
}

function obtenerDonantesPorDocumento(donantes) {
    return new Map(donantes.filter(d => d.documento).map(d => [clave(d.documento), d]));
}

export function prepararActualizaciones(registros, donantes) {
    const existentes = obtenerDonantesPorDocumento(donantes);
    const vistos = new Set();
    const errores = [];
    const cambios = [];
    registros.forEach((r, i) => {
        if (!r) return;
        const documento = clave(r.Documento);
        const d = existentes.get(documento);
        if (!d || vistos.has(documento) || !d.updated_at) {
            errores.push(errorFila('Actualizar', i + 2, 'Documento',
                !d ? 'El donante no existe.' : vistos.has(documento) ? 'Documento repetido en el archivo.' : 'No se pudo comprobar la versión del donante.'));
            return;
        }
        vistos.add(documento);
        const payload = {};
        const antes = {};
        for (const [campo, valor] of [['periodicidad', r.Periodicidad], ['estado', r.Estado]]) {
            const canonico = CAMPOS_VALIDOS_DONANTE[campo].find(v => clave(v) === clave(valor));
            if (canonico && canonico !== d[campo]) {
                payload[campo] = canonico;
                antes[campo] = d[campo];
            }
        }
        cambios.push({ fila: i + 2, id: d.id, documento: d.documento, version: d.updated_at, payload, antes });
    });
    return { cambios, errores };
}

export async function prepararAltas(registros, donantes) {
    const candidatos = [];
    const errores = [];
    if (!registros.some(Boolean)) return { candidatos, errores, recordatorios: [] };
    const { payload, numerosFila, errores: invalidas, recordatoriosAProcesar } = validarYPrepararImportacionDonantes(registros);
    const existentes = obtenerDonantesPorDocumento(donantes);
    const origen = await idImportacion('archivo-registro-donantes-v1', JSON.stringify(registros));
    for (const [i, d] of payload.entries()) {
        const fila = numerosFila[i];
        const id = await idImportacion('registro-donante-v1', [origen, fila]);
        const previo = existentes.get(clave(d.documento));
        if (previo && previo.id !== id) {
            errores.push(errorFila('Donantes', fila, 'Documento', 'El documento ya existe. Usa actualización si corresponde.'));
            continue;
        }
        candidatos.push({ fila, payload: { ...d, id }, previo: Boolean(previo) });
    }
    const ids = new Map(candidatos.map(d => [d.fila, d.payload.id]));
    const recordatorios = await Promise.all(recordatoriosAProcesar.filter(r => ids.has(r.fila)).map(async r => ({
        fila: r.fila,
        payload: {
            id: await idImportacion('recordatorio-importado-v1', [origen, r.fila]),
            donante_id: ids.get(r.fila), fecha_recordatorio: r.fecha_recordatorio, monto_recordatorio: r.monto_recordatorio,
            nota_recordatorio: r.nota_recordatorio, estado_recordatorio: 'Pendiente'
        }
    })));
    return {
        candidatos, recordatorios,
        errores: errores.concat(invalidas.map(r => errorFila('Donantes', r.fila,
            r.causa === 'Longitud excedida' ? r.detalle.split(' ')[1] || 'Donante' : r.causa, r.detalle)))
    };
}

function campoErrorAporte(motivo) {
    const campo = motivo.match(/^(Fecha|Monto|Moneda|Nombre|Documento|Correo|Medio|Comprobante|Destinación|Notas)/i);
    return campo?.[0] || 'Donante';
}

export function prepararAportes(registros, donantes, aportes, destinaciones) {
    if (!registros.some(Boolean)) return { candidatos: [], errores: [] };
    const { valid, errors } = validarFilasDonacion(registros, donantes, aportes, { vincularExistentes: true });
    const catalogo = new Map(destinaciones.map(d => [clave(d), d]));
    const candidatos = [];
    const errores = errors.flatMap(({ row, messages }) => messages.map(motivo => errorFila('Donaciones', row, campoErrorAporte(motivo), motivo)));
    for (const { row: fila, payload, warnings } of valid) {
        if (payload.destinacion && !catalogo.has(clave(payload.destinacion))) {
            errores.push(errorFila('Donaciones', fila, 'Destinacion', 'La destinación no existe.'));
        } else {
            candidatos.push({ fila, payload: { ...payload, destinacion: catalogo.get(clave(payload.destinacion)) || '' }, warnings });
        }
    }
    return { candidatos, errores };
}

export async function guardarAltas(altas, verificar, errores) {
    const confirmados = new Set();
    let nuevas = 0;
    for (let i = 0; i < altas.length; i += 80) {
        verificar();
        const lote = altas.slice(i, i + 80);
        const ids = lote.map(d => d.payload.id);
        const existentes = await consultarIds(supabaseClient, 'donantes', ids);
        verificar();
        const pendientes = lote.filter(d => !existentes.has(d.payload.id));
        const res = pendientes.length ? await insertar(pendientes.map(d => d.payload)) : null;
        verificar();
        nuevas += res?.data?.length || 0;
        const guardadas = await consultarIds(supabaseClient, 'donantes', ids);
        for (const d of lote) {
            if (guardadas.has(d.payload.id)) confirmados.add(d.payload.id);
            else errores.push(errorFila('Donantes', d.fila, 'Documento', 'No se pudo guardar. Revisa duplicados o cambios de acceso.'));
        }
    }
    return { confirmados, nuevas };
}

export async function guardarCambios(cambios, verificar, errores) {
    let nuevas = 0;
    for (const cambio of cambios) {
        if (!Object.keys(cambio.payload).length) continue;
        verificar();
        const { data, error } = await actualizarSiVigente(cambio.id, cambio.version, cambio.payload);
        verificar();
        if (!error && data?.length === 1) nuevas++;
        else errores.push(errorFila('Actualizar', cambio.fila, 'Documento', 'La fila cambió o no pudo guardarse. Vuelve a validarla.'));
    }
    return nuevas;
}

export async function guardarLotes(tipo, filas, referencia, verificar, errores) {
    let nuevas = 0;
    let confirmadas = 0;
    const coincidenciasVistas = new Set();
    const insertarFilas = isMockActive ? undefined : p_filas => supabaseClient.rpc('guardar_donaciones_asistente', { p_filas });
    async function guardarPorcion(porcion) {
        verificar();
        try {
            const resultado = tipo === 'donaciones'
                ? await guardarDonacionesImportadas(supabaseClient, porcion, { ...referencia, coincidenciasVistas, insertarFilas }, verificar)
                : await guardarFilasImportadas(supabaseClient, 'recordatorios_donacion', porcion.map(r => r.payload), verificar);
            verificar();
            nuevas += resultado.nuevas || 0;
            confirmadas += resultado.confirmadas;
        } catch (error) {
            verificar();
            if (porcion.length > 1 && /^(22|23)/.test(error.code || '')) {
                const mitad = Math.floor(porcion.length / 2);
                await guardarPorcion(porcion.slice(0, mitad));
                await guardarPorcion(porcion.slice(mitad));
                return;
            }
            for (const r of porcion) errores.push(errorFila(tipo === 'donaciones' ? 'Donaciones' : 'Donantes', r.fila,
                tipo === 'donaciones' ? 'Donación' : 'Fecha de recordatorio',
                error.code === 'IMPORTACION_ANTERIOR' ? 'Selecciona cómo tratar las coincidencias de importaciones anteriores.' :
                    'No se confirmó el guardado. Reintenta con el mismo archivo y referencia.'));
        }
    }
    for (let i = 0; i < filas.length; i += 80) await guardarPorcion(filas.slice(i, i + 80));
    return { nuevas, confirmadas };
}
