/**
 * Módulo Dashboard
 * Métricas clave (KPIs), visualización de impacto y gráficos de recaudación/medios de pago con Chart.js.
 */
import { getSesionEpoch } from '../../services/auth.js';
import { store } from '../../state/store.js';
import {
    escaparHTML,
    escapeHTML,
    formatearMoneda,
    formatearMonedaEstatica,
    normalizarACOP
} from '../../utils/formatters.js';
import { calcularDiasProximoCumple } from '../../utils/dates.js';
import { crearBotonNombreDonanteHTML } from '../../utils/ui.js';
import { crearAvatarInicialesHTML } from '../../components/ui/helpers.js';
import { evaluarAlertaRetencionDonante, calcularInfoPlazoRecordatorio } from '../retencion/index.js';

const CHART_FONT_FAMILY = "'Plus Jakarta Sans Variable', 'Plus Jakarta Sans', sans-serif";

function formatearEjeCompacto(valor) {
    const num = Number(valor) || 0;
    if (num === 0) return '0';
    try {
        return new Intl.NumberFormat('es-CO', {
            notation: 'compact',
            maximumFractionDigits: 1
        }).format(num);
    } catch (_e) {
        return num.toLocaleString('es-CO');
    }
}

function destruirGraficoExistente(Chart, storeKey, canvas) {
    if (store[storeKey]) {
        try {
            store[storeKey].destroy();
        } catch (_e) { /* noop */ }
        store[storeKey] = null;
    }
    if (canvas && typeof Chart.getChart === 'function') {
        const instanciaActiva = Chart.getChart(canvas);
        if (instanciaActiva) {
            try {
                instanciaActiva.destroy();
            } catch (_e) { /* noop */ }
        }
    }
}

export function actualizarControlesFiltro() {
    const selectAgrup = document.getElementById('select-agrupacion-grafico');
    if (!selectAgrup) return;
    const agrup = selectAgrup.value;
    const elMes = document.getElementById('filtro-mes-select');
    const elTrim = document.getElementById('filtro-trimestre-select');
    if (elMes) elMes.classList.toggle('hidden', agrup !== 'mensual');
    if (elTrim) elTrim.classList.toggle('hidden', agrup !== 'trimestral');
}

export function renderizarPanelPrioridadesDashboard(donacionesPorDonantePre = null, umbralDias = 30) {
    if (typeof document === 'undefined') return;
    const listaEl = document.getElementById('dashboard-prioridades-lista');
    const conteoEl = document.getElementById('dashboard-prioridades-conteo');
    if (!listaEl) return;

    const { globalDonantes = [], globalDonaciones = [], globalRecordatorios = [] } = store;

    const donacionesPorDonante = donacionesPorDonantePre || new Map();
    if (!donacionesPorDonantePre) {
        for (const d of globalDonaciones) {
            if (!d || d.donante_id === null || d.donante_id === undefined) continue;
            const key = String(d.donante_id);
            let arr = donacionesPorDonante.get(key);
            if (!arr) {
                arr = [];
                donacionesPorDonante.set(key, arr);
            }
            arr.push(d);
        }
    }

    const donantesPorId = new Map();
    for (const d of globalDonantes) {
        if (d && d.id !== null && d.id !== undefined) {
            donantesPorId.set(String(d.id), d);
        }
    }

    const prioridades = [];
    const vistos = new Set();

    // 1. Recordatorios para hoy o vencidos sin gestionar
    for (const r of globalRecordatorios) {
        if (!r || !r.fecha_recordatorio || r.estado_recordatorio === 'Gestionado') continue;
        const info = calcularInfoPlazoRecordatorio(r.fecha_recordatorio);
        if (!info || (info.categoria !== 'hoy' && info.categoria !== 'vencidos')) continue;

        const don = donantesPorId.get(String(r.donante_id || '')) || r.donantes || null;
        const nombre = don?.nombre || 'Donante';
        const keyUnica = `rec-${r.id || r.donante_id || nombre}`;
        if (vistos.has(keyUnica)) continue;
        vistos.add(keyUnica);

        prioridades.push({
            orden: info.categoria === 'hoy' ? 1 : 2,
            donanteId: don?.id || r.donante_id || '',
            nombre,
            subtexto: `Compromiso: ${r.fecha_recordatorio}`,
            badgeClass: info.categoria === 'hoy' ? 'ui-badge-warn' : 'ui-badge-danger',
            badgeTexto: info.texto,
            accionIr: () => { window.cambiarTab('alertas'); window.cambiarSubTabAlertas('recordatorios'); },
            accionLabel: 'Ver agenda'
        });
    }

    // 2. Próximas donaciones esperadas <= 3 días y alertas de retención
    for (const d of globalDonantes) {
        if (!d || d.estado !== 'Activo') continue;

        if (d._flagProximaDonacion && d._flagProximaDonacion.activa) {
            const f = d._flagProximaDonacion;
            prioridades.push({
                orden: 3,
                donanteId: d.id,
                nombre: d.nombre || 'Donante',
                subtexto: `Aporte esperado (${f.fechaEsperadaStr || '-'})`,
                badgeClass: 'ui-badge-brand',
                badgeTexto: f.diasFaltantes === 0 ? 'Hoy' : f.diasFaltantes === 1 ? 'Mañana' : `En ${f.diasFaltantes}d`,
                accionIr: () => { window.irADonantesDesdeResumen('proximas3dias'); },
                accionLabel: 'Ver donantes'
            });
        }

        const donDonante = donacionesPorDonante.get(String(d.id)) || [];
        const alerta = evaluarAlertaRetencionDonante(d, donDonante, umbralDias);
        if (alerta) {
            prioridades.push({
                orden: 4,
                donanteId: d.id,
                nombre: d.nombre || 'Donante',
                subtexto: `Periodicidad ${d.periodicidad || 'fija'} · ${alerta.dias_ausencia} días sin aporte`,
                badgeClass: 'ui-badge-danger',
                badgeTexto: 'Retención',
                accionIr: () => { window.cambiarTab('alertas'); window.cambiarSubTabAlertas('alertas'); },
                accionLabel: 'Atender'
            });
        }
    }

    // 3. Cumpleaños en los próximos 7 días
    for (const d of globalDonantes) {
        if (!d || !d.fecha_nac) continue;
        const dias = calcularDiasProximoCumple(d.fecha_nac);
        if (dias >= 0 && dias <= 7) {
            prioridades.push({
                orden: 5,
                donanteId: d.id,
                nombre: d.nombre || 'Donante',
                subtexto: dias === 0 ? 'Cumpleaños hoy' : dias === 1 ? 'Cumpleaños mañana' : `Cumple años en ${dias} días`,
                badgeClass: dias === 0 ? 'ui-badge-warn' : 'ui-badge-success',
                badgeTexto: dias === 0 ? 'Cumple hoy' : `En ${dias}d`,
                accionIr: () => { window.cambiarTab('cumpleanos'); },
                accionLabel: 'Felicitar'
            });
        }
    }

    prioridades.sort((a, b) => a.orden - b.orden);

    if (conteoEl) {
        conteoEl.innerText = `${prioridades.length} ${prioridades.length === 1 ? 'pendiente' : 'pendientes'}`;
    }

    if (prioridades.length === 0) {
        listaEl.innerHTML = `
            <div class="py-8 px-4 text-center">
                <div class="w-10 h-10 mx-auto rounded-xl bg-positive border border-line text-success flex items-center justify-center mb-2.5">
                    <i class="fa-solid fa-check text-sm"></i>
                </div>
                <p class="text-sm font-semibold text-ink">Todo al día</p>
                <p class="text-xs text-muted mt-1">No hay recordatorios vencidos, alertas de retención ni cumpleaños próximos.</p>
            </div>
        `;
        return;
    }

    const visibles = prioridades.slice(0, 6);
    listaEl.innerHTML = visibles.map((item) => `
        <div class="flex items-center justify-between gap-3 py-2.5 px-3 rounded-lg hover:bg-canvas border border-transparent hover:border-line/70 transition-colors">
            <div class="flex items-center gap-3 min-w-0">
                ${crearAvatarInicialesHTML(item.nombre, item.donanteId, 'sm')}
                <div class="min-w-0">
                    ${crearBotonNombreDonanteHTML(item.donanteId, item.nombre, { className: 'font-semibold text-ink text-sm truncate' })}
                    <p class="text-xs text-muted truncate">${escaparHTML(item.subtexto)}</p>
                </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
                <span class="ui-badge ${escapeHTML(item.badgeClass)}">${escaparHTML(item.badgeTexto)}</span>
                <button type="button" data-ir-prioridad class="btn btn-ghost btn-sm text-xs text-link">
                    ${escaparHTML(item.accionLabel)}
                </button>
            </div>
        </div>
    `).join('');
    listaEl.querySelectorAll?.('[data-ir-prioridad]').forEach((boton, i) => {
        boton.addEventListener('click', visibles[i].accionIr);
    });
}

export function actualizarKPIs() {
    const { globalDonantes, globalDonaciones, globalRecordatorios, monedaActual, tasasCambio, locMoneda } = store;

    const totalCOP = globalDonaciones.reduce((sum, d) => sum + normalizarACOP(d.monto, d.moneda_aporte, tasasCambio), 0);
    const kpiTotalEl = document.getElementById('kpi-total');
    if (kpiTotalEl) kpiTotalEl.innerText = formatearMoneda(totalCOP, monedaActual, tasasCambio, locMoneda);

    const kpiActivosEl = document.getElementById('kpi-activos');
    if (kpiActivosEl) kpiActivosEl.innerText = globalDonantes.filter(d => d && d.estado === 'Activo').length;

    const yFiltroEl = document.getElementById('filtro-anio');
    const mFiltroEl = document.getElementById('filtro-mes-select');
    const yFiltro = yFiltroEl ? parseInt(yFiltroEl.value, 10) : new Date().getFullYear();
    const mFiltro = mFiltroEl ? parseInt(mFiltroEl.value, 10) : (new Date().getMonth() + 1);

    const labelKpiMes = document.getElementById('label-kpi-mes');
    if (labelKpiMes) {
        const nombreMes = new Date(yFiltro, mFiltro - 1, 1).toLocaleString('es-ES', { month: 'long', year: 'numeric' });
        labelKpiMes.innerText = `Donado en ${nombreMes}`;
    }

    let totalMesCOP = 0;
    globalDonaciones.forEach(d => {
        if (!d || !d.fecha) return;
        const parts = String(d.fecha).split('-');
        if (parseInt(parts[0], 10) === yFiltro && parseInt(parts[1], 10) === mFiltro) {
            totalMesCOP += normalizarACOP(d.monto, d.moneda_aporte, tasasCambio);
        }
    });

    const kpiMesEl = document.getElementById('kpi-mes');
    if (kpiMesEl) kpiMesEl.innerText = formatearMoneda(totalMesCOP, monedaActual, tasasCambio, locMoneda);

    const selectorUmbral = document.getElementById('selector-umbral-alertas');
    const umbralDias = selectorUmbral ? (parseInt(selectorUmbral.value, 10) || 30) : 30;
    const donacionesPorDonante = new Map();
    for (const d of globalDonaciones) {
        if (!d || d.donante_id === null || d.donante_id === undefined) continue;
        const key = String(d.donante_id);
        let lista = donacionesPorDonante.get(key);
        if (!lista) {
            lista = [];
            donacionesPorDonante.set(key, lista);
        }
        lista.push(d);
    }

    let countAlertas = 0;
    for (const donante of globalDonantes) {
        if (!donante || donante.estado !== 'Activo') continue;
        const alerta = evaluarAlertaRetencionDonante(donante, donacionesPorDonante.get(String(donante.id)) || [], umbralDias);
        if (alerta) countAlertas++;
    }

    const kpiAlertasEl = document.getElementById('kpi-alertas');
    if (kpiAlertasEl) kpiAlertasEl.innerText = countAlertas;

    // Métricas de Recordatorios de Donación
    let recTotal = 0;
    let recHoy = 0;
    let recVencidos = 0;
    let recProximos = 0;
    let recGestionados = 0;

    globalRecordatorios.forEach(r => {
        if (!r || !r.fecha_recordatorio) return;
        recTotal++;
        if (r.estado_recordatorio === 'Gestionado') recGestionados++;

        const info = calcularInfoPlazoRecordatorio(r.fecha_recordatorio);
        if (!info) return;
        if (info.categoria === 'hoy') recHoy++;
        else if (info.categoria === 'vencidos') recVencidos++;
        else if (info.categoria === 'proximos') recProximos++;
    });

    const kpiRecTotal = document.getElementById('kpi-rec-total');
    if (kpiRecTotal) kpiRecTotal.innerText = recTotal;

    const kpiRecHoy = document.getElementById('kpi-rec-hoy');
    if (kpiRecHoy) kpiRecHoy.innerText = recHoy;

    const kpiRecVencidos = document.getElementById('kpi-rec-vencidos');
    if (kpiRecVencidos) kpiRecVencidos.innerText = recVencidos;

    const kpiRecProximos = document.getElementById('kpi-rec-proximos');
    if (kpiRecProximos) kpiRecProximos.innerText = recProximos;

    const kpiRecGestionados = document.getElementById('kpi-rec-gestionados');
    if (kpiRecGestionados) kpiRecGestionados.innerText = recGestionados;

    const badgeSubtabAlertas = document.getElementById('badge-count-subtab-alertas');
    if (badgeSubtabAlertas) badgeSubtabAlertas.innerText = countAlertas;

    const badgeSubtabRec = document.getElementById('badge-count-subtab-recordatorios');
    if (badgeSubtabRec) badgeSubtabRec.innerText = recTotal;

    const badgeResumenHeader = document.getElementById('badge-resumen-header');
    if (badgeResumenHeader) {
        const totalAlertasResumen = countAlertas + recHoy + recVencidos;
        if (totalAlertasResumen > 0) {
            badgeResumenHeader.innerText = totalAlertasResumen > 99 ? '99+' : totalAlertasResumen;
            badgeResumenHeader.classList.remove('hidden');
        } else {
            badgeResumenHeader.classList.add('hidden');
        }
    }

    const badge = document.getElementById('badge-alertas-sidebar');
    if (badge) {
        const totalAlertas = countAlertas + recHoy + recVencidos;
        if (totalAlertas > 0) {
            badge.innerText = totalAlertas;
            badge.classList.remove('hidden');
        } else {
            badge.classList.add('hidden');
        }
    }

    const badgeCumple = document.getElementById('badge-cumpleanos-sidebar');
    if (badgeCumple) {
        let countProximos = 0;
        globalDonantes.forEach(d => {
            if (!d || !d.fecha_nac) return;
            const diff = calcularDiasProximoCumple(d.fecha_nac);
            if (diff >= 0 && diff <= 7) countProximos++;
        });
        if (countProximos > 0) {
            badgeCumple.innerText = countProximos;
            badgeCumple.classList.remove('hidden');
        } else {
            badgeCumple.classList.add('hidden');
        }
    }

    renderizarPanelPrioridadesDashboard(donacionesPorDonante, umbralDias);
}

let cargaGraficos;
let solicitudGraficos = 0;

export async function renderizarGraficos() {
    const epoch = getSesionEpoch();
    const solicitud = ++solicitudGraficos;
    const aviso = document.getElementById('estado-graficos-dashboard');
    try {
        cargaGraficos ??= import('chart.js/auto').catch(error => {
            cargaGraficos = null;
            throw error;
        });
        const { default: Chart } = await cargaGraficos;
        if (epoch !== getSesionEpoch() || solicitud !== solicitudGraficos) return;
        if (aviso) aviso.textContent = '';
        dibujarGraficos(Chart);
    } catch {
        if (aviso && epoch === getSesionEpoch() && solicitud === solicitudGraficos) aviso.textContent = 'No se pudieron mostrar los gráficos. Recarga la página para reintentar.';
    }
}

function coloresGrafico() {
    const estilo = getComputedStyle(document.documentElement);
    const color = token => estilo.getPropertyValue('--' + token).trim();
    return {
        serie: ['plot', 'plot-alt', 'plot-gold', 'plot-red', 'text-muted'].map(color),
        fondo: color('bg-surface'),
        linea: color('border-subtle'),
        texto: color('text-muted')
    };
}

function describirSerie(selector, etiquetas, valores, colores = []) {
    const lista = document.querySelector(selector);
    if (!lista) return;
    lista.replaceChildren();
    etiquetas.forEach((etiqueta, i) => {
        const termino = document.createElement('dt');
        const dato = document.createElement('dd');
        termino.textContent = etiqueta;
        if (colores.length) termino.style.setProperty('--marca', colores[i % colores.length]);
        dato.textContent = valores[i];
        lista.append(termino, dato);
    });
}

function dibujarGraficos(Chart) {
    const paleta = coloresGrafico();
    const animation = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? false : { duration: 260 };
    const selectAgrup = document.getElementById('select-agrupacion-grafico');
    const selectAnio = document.getElementById('filtro-anio');
    const selectTipo = document.getElementById('select-tipo-grafico');
    if (!selectAgrup || !selectAnio || !selectTipo) return;

    const agrupacion = selectAgrup.value;
    const yearFiltro = parseInt(selectAnio.value, 10);
    const tipoGrafico = selectTipo.value;

    let labels = [];
    let datosRecaudacionCOP = [];

    const { globalDonaciones, monedaActual, tasasCambio } = store;

    if (agrupacion === 'mensual') {
        const selectMes = document.getElementById('filtro-mes-select');
        const monthFiltro = selectMes ? parseInt(selectMes.value, 10) : 1;
        const numDias = new Date(yearFiltro, monthFiltro, 0).getDate();
        labels = Array.from({ length: numDias }, (_, i) => `${i + 1}`);
        datosRecaudacionCOP = new Array(numDias).fill(0);

        globalDonaciones.forEach(d => {
            if (!d || !d.fecha) return;
            const parts = String(d.fecha).split('-');
            if (parseInt(parts[0], 10) === yearFiltro && parseInt(parts[1], 10) === monthFiltro) {
                const diaIdx = parseInt(parts[2], 10) - 1;
                if (diaIdx >= 0 && diaIdx < numDias) {
                    datosRecaudacionCOP[diaIdx] += normalizarACOP(d.monto, d.moneda_aporte, tasasCambio);
                }
            }
        });
    } else if (agrupacion === 'trimestral') {
        const selectTrim = document.getElementById('filtro-trimestre-select');
        const quarter = selectTrim ? parseInt(selectTrim.value, 10) : 1;
        const startMonth = (quarter - 1) * 3;
        const startDate = new Date(yearFiltro, startMonth, 1);
        const endDate = new Date(yearFiltro, startMonth + 3, 0);
        const totalDaysInQ = Math.floor((endDate - startDate) / (1000 * 60 * 60 * 24)) + 1;
        const numWeeks = Math.ceil(totalDaysInQ / 7);

        labels = Array.from({ length: numWeeks }, (_, i) => `Sem. ${i + 1}`);
        datosRecaudacionCOP = new Array(numWeeks).fill(0);

        globalDonaciones.forEach(d => {
            if (!d || !d.fecha) return;
            const [dY, dM, dD] = String(d.fecha).split('-');
            const dDate = new Date(parseInt(dY, 10), parseInt(dM, 10) - 1, parseInt(dD, 10));
            if (dDate >= startDate && dDate <= endDate) {
                const daysDiff = Math.floor((dDate - startDate) / (1000 * 60 * 60 * 24));
                const weekIdx = Math.floor(daysDiff / 7);
                if (weekIdx >= 0 && weekIdx < numWeeks) {
                    datosRecaudacionCOP[weekIdx] += normalizarACOP(d.monto, d.moneda_aporte, tasasCambio);
                }
            }
        });
    } else if (agrupacion === 'anual') {
        labels = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
        datosRecaudacionCOP = new Array(12).fill(0);
        globalDonaciones.forEach(d => {
            if (!d || !d.fecha) return;
            const parts = String(d.fecha).split('-');
            if (parseInt(parts[0], 10) === yearFiltro) {
                const mesIdx = parseInt(parts[1], 10) - 1;
                if (mesIdx >= 0 && mesIdx < 12) {
                    datosRecaudacionCOP[mesIdx] += normalizarACOP(d.monto, d.moneda_aporte, tasasCambio);
                }
            }
        });
    }

    const tasaVisual = tasasCambio[monedaActual] || 1;
    const datosConvertidos = datosRecaudacionCOP.map(m => m / tasaVisual);
    const hayDatosRecaudacion = datosConvertidos.some(v => v > 0);

    document.querySelectorAll('[data-unit]').forEach(el => { el.textContent = monedaActual; });
    describirSerie('#serie dl', labels.map(label => agrupacion === 'mensual' ? 'Día ' + label : label),
        datosConvertidos.map(valor => formatearMonedaEstatica(valor, monedaActual)));
    const emptyRecEl = document.getElementById('dashboard-chart-recaudacion-empty');
    if (emptyRecEl) {
        emptyRecEl.classList.toggle('hidden', hayDatosRecaudacion);
    }

    const ctxR = document.getElementById('chart-recaudacion');
    destruirGraficoExistente(Chart, 'chartRecaudacionInstance', ctxR);
    if (ctxR) {
        store.chartRecaudacionInstance = new Chart(ctxR.getContext('2d'), {
            type: tipoGrafico,
            data: {
                labels,
                datasets: [{
                    label: `Recaudado (${monedaActual})`,
                    data: datosConvertidos,
                    backgroundColor: tipoGrafico === 'line' ? 'rgba(37, 99, 235, 0.12)' : paleta.serie[0],
                    hoverBackgroundColor: paleta.serie[1],
                    borderColor: paleta.serie[0],
                    borderWidth: 2,
                    borderRadius: tipoGrafico === 'bar' ? 6 : 0,
                    fill: tipoGrafico === 'line',
                    tension: 0.3
                }]
            },
            options: {
                responsive: true, animation,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        backgroundColor: '#0F172A',
                        titleColor: '#FFFFFF',
                        bodyColor: '#FFFFFF',
                        padding: 10,
                        cornerRadius: 8,
                        titleFont: { family: CHART_FONT_FAMILY, size: 12, weight: '600' },
                        bodyFont: { family: CHART_FONT_FAMILY, size: 12, weight: '600' },
                        callbacks: {
                            label: (c) => formatearMonedaEstatica(c.raw, monedaActual)
                        }
                    }
                },
                scales: {
                    y: {
                        beginAtZero: true,
                        border: { display: false },
                        grid: { color: paleta.linea },
                        ticks: {
                            color: paleta.texto,
                            font: { family: CHART_FONT_FAMILY, size: 12, weight: '500' },
                            callback: (val) => formatearEjeCompacto(val)
                        }
                    },
                    x: {
                        border: { color: paleta.linea },
                        grid: { display: false },
                        ticks: {
                            color: paleta.texto,
                            font: { family: CHART_FONT_FAMILY, size: 12, weight: '500' }
                        }
                    }
                }
            }
        });
    }
    renderizarGraficoAnillos(Chart, paleta, animation);
}

function renderizarGraficoAnillos(Chart, paleta, animation) {
    const selectAgrup = document.getElementById('select-agrupacion-grafico');
    const selectAnio = document.getElementById('filtro-anio');
    const selectMes = document.getElementById('filtro-mes-select');
    if (!selectAgrup || !selectAnio || !selectMes) return;

    const agrup = selectAgrup.value;
    const y = parseInt(selectAnio.value, 10);
    const m = parseInt(selectMes.value, 10);
    const medios = {};

    const labelPeriodo = document.getElementById('label-periodo-anillos');
    if (labelPeriodo) {
        const periodo = agrup === 'mensual' ? selectMes.selectedOptions[0].text + ' de ' + y : 'Año ' + y;
        labelPeriodo.innerText = 'Transacciones · ' + periodo;
    }

    const { globalDonaciones } = store;

    globalDonaciones.forEach(d => {
        if (!d || !d.fecha) return;
        const parts = String(d.fecha).split('-');
        let entra = false;
        if (agrup === 'mensual' && parseInt(parts[0], 10) === y && parseInt(parts[1], 10) === m) entra = true;
        if (agrup !== 'mensual' && parseInt(parts[0], 10) === y) entra = true;

        if (entra) {
            const medioKey = d.medio || 'Otro';
            medios[medioKey] = (medios[medioKey] || 0) + 1;
        }
    });

    const labels = Object.keys(medios);
    const data = Object.values(medios);
    describirSerie('#medios', labels, data, paleta.serie);
    const ctx = document.getElementById('chart-medios-pago');
    const emptyMediosEl = document.getElementById('dashboard-chart-medios-empty');
    if (emptyMediosEl) {
        emptyMediosEl.classList.toggle('hidden', data.length > 0);
    }

    destruirGraficoExistente(Chart, 'chartMediosPagoInstance', ctx);

    if (!ctx) return;

    if (data.length === 0) {
        store.chartMediosPagoInstance = new Chart(ctx.getContext('2d'), {
            type: 'doughnut',
            data: { labels: ['Sin datos'], datasets: [{ data: [1], backgroundColor: [paleta.linea], borderWidth: 0 }] },
            options: {
                responsive: true, animation,
                maintainAspectRatio: false,
                cutout: '74%',
                plugins: { legend: { display: false }, tooltip: { enabled: false } }
            }
        });
        return;
    }

    store.chartMediosPagoInstance = new Chart(ctx.getContext('2d'), {
        type: 'doughnut',
        data: {
            labels,
            datasets: [{
                data,
                backgroundColor: paleta.serie,
                borderWidth: 2,
                borderColor: paleta.fondo
            }]
        },
        options: {
            responsive: true, animation,
            maintainAspectRatio: false,
            plugins: {
                legend: { display: false },
                tooltip: {
                    backgroundColor: '#0F172A',
                    titleColor: '#FFFFFF',
                    bodyColor: '#FFFFFF',
                    padding: 10,
                    cornerRadius: 8
                }
            },
            cutout: '72%'
        }
    });
}
