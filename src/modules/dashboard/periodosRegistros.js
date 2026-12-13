import { esFechaValida, fechaActualColombia } from '../../utils/dates.js';

const diaMs = 86400000;
const iso = date => date.toISOString().slice(0, 10);
const moverDias = (fecha, dias) => iso(new Date(Date.parse(fecha) + dias * diaMs));
const inicioMes = (fecha, delta = 0) => {
    const date = new Date(fecha.slice(0, 7) + '-01T00:00:00Z');
    date.setUTCMonth(date.getUTCMonth() + delta);
    return iso(date);
};

export function construirPeriodosRegistros({ modo, mes, anio, desde, hasta }, hoy = fechaActualColombia()) {
    let anteriorDesde;
    let anteriorHasta;
    let comparableHasta;
    let anteriorCorte;
    if (modo === 'mes') {
        desde = mes + '-01';
        if (!esFechaValida(desde) || desde > hoy) return null;
        const finMes = moverDias(inicioMes(desde, 1), -1);
        hasta = hoy < finMes ? hoy : finMes;
        anteriorDesde = inicioMes(desde, -1);
        anteriorHasta = moverDias(desde, -1);
        if (hasta !== finMes) {
            const diasPrevios = Number(anteriorHasta.slice(-2));
            const diasComparables = Math.min(diasPrevios, Number(hasta.slice(-2)));
            comparableHasta = moverDias(desde, diasComparables - 1);
            anteriorCorte = moverDias(anteriorDesde, diasComparables - 1);
        }
    } else if (modo === 'anio') {
        if (!/^\d{4}$/.test(anio) || Number(anio) < 1001) return null;
        desde = anio + '-01-01';
        hasta = anio + '-12-31';
        if (desde > hoy) return null;
        if (hasta > hoy) hasta = hoy;
        anteriorDesde = String(Number(anio) - 1) + '-01-01';
        anteriorHasta = String(Number(anio) - 1) + '-12-31';
        if (hasta === hoy && !hasta.endsWith('-12-31')) {
            anteriorCorte = moverDias(anteriorDesde, (Date.parse(hasta) - Date.parse(desde)) / diaMs);
        }
    } else {
        if (!esFechaValida(desde) || !esFechaValida(hasta) || desde > hasta || hasta > hoy || Number(desde.slice(0, 4)) < 1006) return null;
        const dias = (Date.parse(hasta) - Date.parse(desde)) / diaMs + 1;
        if (dias > 366 * 5) return null;
        anteriorDesde = moverDias(desde, -dias);
        anteriorHasta = moverDias(desde, -1);
    }
    const serieDesde = modo === 'mes' ? inicioMes(desde, -11) : desde;
    const meses = [];
    for (let fecha = inicioMes(serieDesde); fecha <= hasta; fecha = inicioMes(fecha, 1)) {
        meses.push(fecha);
    }
    return { desde, hasta, comparableHasta: comparableHasta || hasta, anteriorDesde, anteriorHasta, anteriorCorte: anteriorCorte || anteriorHasta, serieDesde, meses };
}

export function calcularVariacion(actual, anterior) {
    return anterior > 0 ? (actual / anterior - 1) * 100 : null;
}
