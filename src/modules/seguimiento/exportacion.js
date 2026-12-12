/**
 * Submódulo: Exportación de Informes de Seguimiento en Formato Excel
 * Genera libros multicapa (Resumen ejecutivo, Donaron, Pendientes y Ocasionales) con SheetJS.
 */
import { store } from '../../state/store.js';
import {
    formatearMoneda,
    normalizarACOP,
    sanitizarFilaExcel,
    descargarExcel,
    cargarXLSX,
    obtenerLibreriaXLSXSync,
    TASAS_CAMBIO_DEFAULT,
    LOC_MONEDA_DEFAULT
} from '../../utils/formatters.js';
import { getSesionEpoch, permiteDescargarInforme } from '../../services/auth.js';
import { tienePermiso } from '../../utils/permissions.js';
import { mostrarNotificacion } from '../../components/toast.js';
import { formatearVinculacionesTexto } from '../../utils/vinculaciones.js';

function obtenerLibreriaXLSX(xlsxLib = null) {
    if (xlsxLib && xlsxLib.utils) return xlsxLib;
    if (xlsxLib && xlsxLib.default && xlsxLib.default.utils) return xlsxLib.default;
    return obtenerLibreriaXLSXSync();
}

function extraerFechaISOSegura(fecha) {
    if (!fecha) return '';
    const limpia = String(fecha).trim().split('T')[0].split(' ')[0];
    const match = limpia.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!match) return '';
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
}

function resumirDestinacionesPeriodoTexto(donacionesPeriodo = []) {
    const lista = Array.isArray(donacionesPeriodo) ? donacionesPeriodo : [];
    if (lista.length === 0) return '';
    const conteo = new Map();
    for (const don of lista) {
        if (!don) continue;
        const raw = String(don.destinacion || '').trim();
        const nombre = (!raw || raw.toLowerCase() === 'no especificada') ? 'Sin destinación' : raw;
        conteo.set(nombre, (conteo.get(nombre) || 0) + 1);
    }
    return Array.from(conteo.entries())
        .map(([nombre, qty]) => (qty > 1 ? `${nombre} (×${qty})` : nombre))
        .join('; ');
}

export function generarNombreArchivoSeguimiento(infoPeriodo) {
    const sufijoArchivo = (infoPeriodo.tipo === 'anual' || infoPeriodo.tipo === 'año')
        ? `Anio_${infoPeriodo.anio}`
        : (infoPeriodo.tipo === 'trimestral' || infoPeriodo.tipo === 'trimestre')
            ? `T${infoPeriodo.valor}_${infoPeriodo.anio}`
            : (infoPeriodo.tipo === 'mensual' || infoPeriodo.tipo === 'mes')
                ? `Mes_${String(infoPeriodo.valor).padStart(2, '0')}_${infoPeriodo.anio}`
                : `Semana_${infoPeriodo.valor}_Mes_${String(infoPeriodo.mes || '').padStart(2, '0')}_${infoPeriodo.anio}`;

    return `Informe_Seguimiento_${sufijoArchivo}.xlsx`;
}

/**
 * Construye el libro Excel multicapa del informe de seguimiento.
 * Función pura apta para pruebas unitarias en Node y ejecución en navegador.
 */
export function construirLibroInformeSeguimiento({
    infoPeriodo,
    metricas,
    donantes = store.globalDonantes,
    donaciones = store.globalDonaciones,
    monedaActual = store.monedaActual || 'COP',
    tasasCambio = store.tasasCambio || TASAS_CAMBIO_DEFAULT,
    locMoneda = store.locMoneda || LOC_MONEDA_DEFAULT,
    xlsxLib = null
}) {
    const x = obtenerLibreriaXLSX(xlsxLib);
    if (!x || !x.utils) return null;

    const listaDonantes = Array.isArray(donantes) ? donantes : [];
    const listaDonaciones = Array.isArray(donaciones) ? donaciones : [];
    const donaronLista = Array.isArray(metricas?.donantesQueDonaron) ? metricas.donantesQueDonaron : [];
    const noDonaronLista = Array.isArray(metricas?.donantesNoDonaron) ? metricas.donantesNoDonaron : [];

    const hojaResumenData = [
        { Concepto: 'Año Consultado', Valor: infoPeriodo.anio },
        { Concepto: 'Tipo de Período', Valor: infoPeriodo.tipoTexto },
        { Concepto: 'Período Consultado', Valor: infoPeriodo.nombre },
        { Concepto: 'Rango de Fechas', Valor: `${infoPeriodo.inicioStr} al ${infoPeriodo.finStr}` },
        { Concepto: 'Total de Donadores (sin ocasionales)', Valor: metricas.totalEsperados || 0 },
        { Concepto: 'Donantes que Donaron', Valor: metricas.totalDonaron || 0 },
        { Concepto: 'Porcentaje Cumplimiento (%)', Valor: `${metricas.pctDonaron ?? '0'}%` },
        { Concepto: 'Donantes que No Donaron', Valor: metricas.totalNoDonaron || 0 },
        { Concepto: 'Porcentaje Incumplimiento (%)', Valor: `${metricas.pctNoDonaron ?? '0'}%` },
        {
            Concepto: `Total Recaudado (${monedaActual})`,
            Valor: formatearMoneda(metricas.totalMontoRecaudadoCOP || 0, monedaActual, tasasCambio, locMoneda)
        }
    ];

    const hojaDonaronData = donaronLista.map(d => ({
        Nombre: d.nombre || '',
        Documento: d.documento || '',
        Tipo: d.tipo || '',
        Vinculacion: d.vinculacionTexto || formatearVinculacionesTexto(d),
        Periodicidad: d.periodicidad || '',
        Telefono: d.telefono || '',
        Correo: d.correo || '',
        Cantidad_Aportes: d.cantidadDonaciones || 0,
        Destinaciones_Periodo: d.destinacionesPeriodoTexto && d.destinacionesPeriodoTexto !== '-'
            ? d.destinacionesPeriodoTexto
            : resumirDestinacionesPeriodoTexto(d.donacionesPeriodo),
        Fechas_Donacion: (Array.isArray(d.donacionesPeriodo) ? d.donacionesPeriodo : [])
            .map(don => extraerFechaISOSegura(don?.fecha) || don?.fecha || '')
            .filter(Boolean)
            .join('; '),
        Total_Aportado_COP: Number(d.totalMontoPeriodoCOP) || 0
    }));

    const hojaNoDonaronData = noDonaronLista.map(d => ({
        Nombre: d.nombre || '',
        Documento: d.documento || '',
        Tipo: d.tipo || '',
        Vinculacion: d.vinculacionTexto || formatearVinculacionesTexto(d),
        Periodicidad: d.periodicidad || '',
        Telefono: d.telefono || '',
        Correo: d.correo || '',
        Fecha_Registro: extraerFechaISOSegura(d.fecha_registro) || d.fecha_registro || ''
    }));

    const donacionesEnRangoPorDonante = new Map();
    for (const don of listaDonaciones) {
        if (!don || don.donante_id === null || don.donante_id === undefined) continue;
        const fechaISO = extraerFechaISOSegura(don.fecha);
        if (!fechaISO || fechaISO < infoPeriodo.inicioStr || fechaISO > infoPeriodo.finStr) continue;
        const key = String(don.donante_id);
        let lista = donacionesEnRangoPorDonante.get(key);
        if (!lista) {
            lista = [];
            donacionesEnRangoPorDonante.set(key, lista);
        }
        lista.push(don);
    }

    const ocasionales = listaDonantes
        .filter(d => ((d && d.periodicidad) || '').trim().toLowerCase() === 'ocasional')
        .map(d => {
            const donacionesEnRango = donacionesEnRangoPorDonante.get(String(d.id)) || [];
            const montoCOP = donacionesEnRango.reduce(
                (sum, don) => sum + normalizarACOP(don.monto, don.moneda_aporte, tasasCambio),
                0
            );
            return {
                Nombre: d.nombre || '',
                Documento: d.documento || '',
                Vinculacion: formatearVinculacionesTexto(d),
                Estado: d.estado || 'Activo',
                Telefono: d.telefono || '',
                Correo: d.correo || '',
                Aportes_En_Periodo: donacionesEnRango.length,
                Destinaciones_Periodo: resumirDestinacionesPeriodoTexto(donacionesEnRango) || '-',
                Monto_Periodo_COP: montoCOP
            };
        });

    const libro = x.utils.book_new();

    const hoja1 = x.utils.json_to_sheet(hojaResumenData.map(sanitizarFilaExcel));
    hoja1['!cols'] = [{ wch: 38 }, { wch: 34 }];
    x.utils.book_append_sheet(libro, hoja1, 'Resumen');

    const hoja2 = x.utils.json_to_sheet(
        (hojaDonaronData.length > 0 ? hojaDonaronData : [{ Mensaje: 'Sin donantes que donaron' }]).map(sanitizarFilaExcel)
    );
    hoja2['!cols'] = [{ wch: 30 }, { wch: 15 }, { wch: 12 }, { wch: 22 }, { wch: 15 }, { wch: 15 }, { wch: 25 }, { wch: 18 }, { wch: 30 }, { wch: 25 }, { wch: 20 }];
    x.utils.book_append_sheet(libro, hoja2, 'Donaron');

    const hoja3 = x.utils.json_to_sheet(
        (hojaNoDonaronData.length > 0 ? hojaNoDonaronData : [{ Mensaje: 'Sin donantes pendientes' }]).map(sanitizarFilaExcel)
    );
    hoja3['!cols'] = [{ wch: 30 }, { wch: 15 }, { wch: 12 }, { wch: 22 }, { wch: 15 }, { wch: 15 }, { wch: 25 }, { wch: 15 }];
    x.utils.book_append_sheet(libro, hoja3, 'Pendientes');

    const hoja4 = x.utils.json_to_sheet(
        (ocasionales.length > 0 ? ocasionales : [{ Mensaje: 'Sin ocasionales' }]).map(sanitizarFilaExcel)
    );
    hoja4['!cols'] = [{ wch: 30 }, { wch: 15 }, { wch: 22 }, { wch: 12 }, { wch: 15 }, { wch: 25 }, { wch: 20 }, { wch: 30 }, { wch: 20 }];
    x.utils.book_append_sheet(libro, hoja4, 'Ocasionales');

    return libro;
}

/**
 * Genera y descarga el informe analítico de seguimiento en formato .xlsx
 *
 * @param {Function} obtenerInfoPeriodoSeguimiento
 * @param {Function} calcularMetricasSeguimiento
 * @returns {boolean}
 */
export async function generarInformeSeguimientoExcel(obtenerInfoPeriodoSeguimiento, calcularMetricasSeguimiento) {
    const epoch = getSesionEpoch();
    if (!tienePermiso('exportar_excel')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para exportar informes de seguimiento.');
        return false;
    }

    try {
        const x = await cargarXLSX();
        if (epoch !== getSesionEpoch()) return false;
        if (!x || !x.utils) {
            mostrarNotificacion('alerta', 'Exportación no disponible', 'La librería Excel (SheetJS) no está disponible en este momento.');
            return false;
        }

        const infoPeriodo = obtenerInfoPeriodoSeguimiento();
        const metricas = calcularMetricasSeguimiento();

        const libro = construirLibroInformeSeguimiento({
            infoPeriodo,
            metricas,
            donantes: store.globalDonantes,
            donaciones: store.globalDonaciones,
            monedaActual: store.monedaActual || 'COP',
            tasasCambio: store.tasasCambio || TASAS_CAMBIO_DEFAULT,
            locMoneda: store.locMoneda || LOC_MONEDA_DEFAULT,
            xlsxLib: x
        });

        if (!libro) {
            mostrarNotificacion('alerta', 'Exportación no disponible', 'La librería Excel (SheetJS) no está disponible en este momento.');
            return false;
        }

        const nombreArchivo = generarNombreArchivoSeguimiento(infoPeriodo);
        if (!await permiteDescargarInforme(epoch)) {
            if (epoch !== getSesionEpoch()) return false;
            mostrarNotificacion('peligro', 'Acceso denegado', 'Verifica tu sesión y los permisos de exportación.');
            return false;
        }
        const descargado = descargarExcel(nombreArchivo, libro, x);

        if (!descargado) {
            mostrarNotificacion(
                'peligro',
                'Error al Descargar Informe',
                'No fue posible iniciar la descarga del archivo Excel. Verifica los permisos de descarga de tu navegador.'
            );
            return false;
        }

        mostrarNotificacion('exito', 'Informe Generado', `Se descargó el informe de ${infoPeriodo.descripcion} correctamente.`);
        return true;
    } catch (err) {
        if (epoch !== getSesionEpoch()) return false;
        console.error('Error al generar informe de seguimiento:', err);
        mostrarNotificacion(
            'peligro',
            'Error al Generar Informe',
            'Ocurrió un error inesperado al construir el archivo Excel de seguimiento.'
        );
        return false;
    }
}
