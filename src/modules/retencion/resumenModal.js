/**
 * Submódulo: Modal de Resumen y Novedades de Inicio (FundaciónCRM)
 * Presenta el balance de donantes sin donar, recordatorios próximos, cumpleaños e historial de notificaciones.
 */
import { store } from '../../state/store.js';
import { escaparHTML, escapeHTML, sanitizarUrlSegura } from '../../utils/formatters.js';
import { calcularDiasProximoCumple } from '../../utils/dates.js';
import { calcularProximaDonacionEsperada } from '../../services/backgroundCheckService.js';
import { calcularInfoPlazoRecordatorio, renderizarTablaRecordatorios } from './recordatorios.js';
import { evaluarAlertaRetencionDonante, cambiarSubTabAlertas } from './alertas.js';
import { crearBotonNombreDonanteHTML } from '../../utils/ui.js';

export function mostrarModalResumenInicio() {
    const modal = document.getElementById('modal-resumen-inicio');
    if (!modal) return;

    const { globalDonantes, globalDonaciones, globalRecordatorios } = store;

    const donantes = Array.isArray(globalDonantes) ? globalDonantes : [];
    const donaciones = Array.isArray(globalDonaciones) ? globalDonaciones : [];
    const recordatorios = Array.isArray(globalRecordatorios) ? globalRecordatorios : [];

    const donantesPorId = new Map();
    for (const d of donantes) {
        if (d && d.id !== null && d.id !== undefined) {
            donantesPorId.set(String(d.id).toLowerCase(), d);
        }
    }

    const donacionesPorDonante = new Map();
    for (const don of donaciones) {
        if (!don || don.donante_id === null || don.donante_id === undefined) continue;
        const key = String(don.donante_id).toLowerCase();
        let lista = donacionesPorDonante.get(key);
        if (!lista) {
            lista = [];
            donacionesPorDonante.set(key, lista);
        }
        lista.push(don);
    }

    const recsPorDonante = new Map();
    for (const r of recordatorios) {
        if (!r || r.donante_id === null || r.donante_id === undefined) continue;
        if (r.estado_recordatorio === 'Gestionado' || !r.fecha_recordatorio) continue;
        const key = String(r.donante_id).toLowerCase();
        let lista = recsPorDonante.get(key);
        if (!lista) {
            lista = [];
            recsPorDonante.set(key, lista);
        }
        lista.push(r);
    }

    const selectorUmbral = document.getElementById('selector-umbral-alertas');
    const umbralDias = selectorUmbral ? (parseInt(selectorUmbral.value, 10) || 30) : 30;

    const mapaNoHanDonado = new Map();
    let countSinAportes = 0;
    let countCicloVencido = 0;
    const listaDonantesPrioritarios = [];

    let totalCumpleanos7D = 0;
    let cumpleHoy = 0;
    let cumpleProximos7 = 0;
    const listaCumpleanosPrioritarios = [];

    let totalProximos3D = 0;
    let proxHoy = 0;
    let prox1a3d = 0;
    const listaProximosPrioritarios = [];

    // Pasada única O(D) usando índices en memoria
    for (const donante of donantes) {
        if (!donante) continue;
        const keyDonante = String(donante.id ?? '').toLowerCase();
        const donDonante = donacionesPorDonante.get(keyDonante) || [];
        const recsDonante = recsPorDonante.get(keyDonante) || [];

        if (donante.estado === 'Activo') {
            if (donDonante.length === 0) {
                mapaNoHanDonado.set(String(donante.id), { donante, tipo: 'sin_aportes' });
                countSinAportes++;
                if (listaDonantesPrioritarios.length < 3) {
                    listaDonantesPrioritarios.push({
                        id: donante.id,
                        nombre: donante.nombre || 'Donante sin nombre',
                        motivo: 'Nuevo sin aportes',
                        telefono: donante.telefono || '',
                        periodicidad: donante.periodicidad || 'No definida'
                    });
                }
            } else {
                const alerta = evaluarAlertaRetencionDonante(donante, donDonante, umbralDias);
                if (alerta && !mapaNoHanDonado.has(String(donante.id))) {
                    mapaNoHanDonado.set(String(donante.id), { donante, tipo: 'ciclo_vencido' });
                    countCicloVencido++;
                    if (listaDonantesPrioritarios.length < 3) {
                        listaDonantesPrioritarios.push({
                            id: donante.id,
                            nombre: donante.nombre || 'Donante',
                            motivo: `${alerta.dias_ausencia ?? alerta.diasVencido ?? 0}d de retraso`,
                            telefono: donante.telefono || '',
                            periodicidad: donante.periodicidad || 'Recurrente'
                        });
                    }
                }
            }

            const infoProx = donante._flagProximaDonacion || calcularProximaDonacionEsperada(donante, donDonante, recsDonante);
            if (infoProx && infoProx.diasFaltantes >= 0 && infoProx.diasFaltantes <= 3) {
                totalProximos3D++;
                if (infoProx.diasFaltantes === 0) proxHoy++;
                else prox1a3d++;

                if (listaProximosPrioritarios.length < 3) {
                    listaProximosPrioritarios.push({
                        id: donante.id,
                        nombre: donante.nombre,
                        telefono: donante.telefono || '',
                        monto: infoProx.montoEstimado,
                        moneda: infoProx.monedaEstimada || 'COP',
                        diasFaltantes: infoProx.diasFaltantes,
                        fechaEsperadaStr: infoProx.fechaEsperadaStr,
                        motivo: infoProx.motivo,
                        plazo: infoProx.diasFaltantes === 0 ? '¡Hoy!' : infoProx.diasFaltantes === 1 ? 'Mañana' : `En ${infoProx.diasFaltantes}d`
                    });
                }
            }
        }

        if (donante.fecha_nac) {
            const diasFaltantes = calcularDiasProximoCumple(donante.fecha_nac);
            if (diasFaltantes >= 0 && diasFaltantes <= 7) {
                totalCumpleanos7D++;
                if (diasFaltantes === 0) {
                    cumpleHoy++;
                } else {
                    cumpleProximos7++;
                }

                if (listaCumpleanosPrioritarios.length < 3) {
                    listaCumpleanosPrioritarios.push({
                        id: donante.id,
                        nombre: donante.nombre,
                        telefono: donante.telefono || '',
                        plazo: diasFaltantes === 0 ? '¡Hoy!' : `En ${diasFaltantes}d`
                    });
                }
            }
        }
    }

    const totalNoHanDonado = mapaNoHanDonado.size;

    // 2. RECORDATORIOS (Hoy y Próximos 7 días)
    let totalRecordatorios7D = 0;
    let recHoy = 0;
    let recProximos7 = 0;
    const listaRecordatoriosPrioritarios = [];

    for (const r of recordatorios) {
        if (!r || !r.fecha_recordatorio) continue;
        if (r.estado_recordatorio === 'Gestionado') continue;

        const info = calcularInfoPlazoRecordatorio(r.fecha_recordatorio);
        if (!info) continue;

        if (info.dias >= 0 && info.dias <= 7) {
            totalRecordatorios7D++;
            if (info.dias === 0) {
                recHoy++;
            } else {
                recProximos7++;
            }

            if (listaRecordatoriosPrioritarios.length < 3) {
                const donRec = r.donante_id ? donantesPorId.get(String(r.donante_id).toLowerCase()) : null;
                const nombreDonante = donRec?.nombre || r.donantes?.nombre || (r.donante_id ? 'Donante asignado' : 'General');
                listaRecordatoriosPrioritarios.push({
                    donanteId: donRec?.id || '',
                    donante: nombreDonante,
                    nota: r.nota_recordatorio || r.nota || 'Llamada de seguimiento',
                    plazo: info.dias === 0 ? 'Hoy' : `En ${info.dias}d`,
                    telefono: donRec?.telefono || r.donantes?.telefono || ''
                });
            }
        }
    }

    // Actualización de Elementos de Métricas en el DOM
    const metricaNoDonaronEl = document.getElementById('resumen-no-donaron-metrica');
    if (metricaNoDonaronEl) {
        metricaNoDonaronEl.innerText = `${totalNoHanDonado} pendientes`;
    }
    const desgloseNoDonaronEl = document.getElementById('resumen-no-donaron-desglose');
    if (desgloseNoDonaronEl) {
        if (totalNoHanDonado === 0) {
            desgloseNoDonaronEl.innerText = '(Al día)';
        } else if (countSinAportes > 0 && countCicloVencido > 0) {
            desgloseNoDonaronEl.innerText = `(${countSinAportes} nuevos, ${countCicloVencido} ciclo vencido)`;
        } else if (countSinAportes > 0) {
            desgloseNoDonaronEl.innerText = `(${countSinAportes} sin aportes iniciales)`;
        } else {
            desgloseNoDonaronEl.innerText = `(${countCicloVencido} en retraso)`;
        }
    }

    const proxDonTotalEl = document.getElementById('resumen-prox-don-total');
    if (proxDonTotalEl) {
        proxDonTotalEl.innerText = `${totalProximos3D} próxima${totalProximos3D === 1 ? '' : 's'}`;
    }
    const proxDonHoyEl = document.getElementById('resumen-prox-don-hoy');
    if (proxDonHoyEl) proxDonHoyEl.innerText = String(proxHoy);
    const proxDon1a3El = document.getElementById('resumen-prox-don-1a3d');
    if (proxDon1a3El) proxDon1a3El.innerText = String(prox1a3d);

    const rec7dHoyEl = document.getElementById('resumen-rec-7d-hoy');
    if (rec7dHoyEl) rec7dHoyEl.innerText = String(recHoy);
    const rec7dProxEl = document.getElementById('resumen-rec-7d-proximos');
    if (rec7dProxEl) rec7dProxEl.innerText = String(recProximos7);

    const metricaRecEl = document.getElementById('resumen-recordatorios-metrica');
    if (metricaRecEl) {
        metricaRecEl.innerText = `${totalRecordatorios7D} en semana`;
    }
    const desgloseRecEl = document.getElementById('resumen-recordatorios-desglose');
    if (desgloseRecEl) {
        if (totalRecordatorios7D === 0) {
            desgloseRecEl.innerText = '(Ninguno pendiente)';
        } else if (recHoy > 0) {
            desgloseRecEl.innerText = `(${recHoy} para hoy, ${recProximos7} próximos)`;
        } else {
            desgloseRecEl.innerText = `(${recProximos7} en los próximos 7 días)`;
        }
    }

    const cumple7dHoyEl = document.getElementById('resumen-cumple-7d-hoy');
    if (cumple7dHoyEl) cumple7dHoyEl.innerText = String(cumpleHoy);
    const cumple7dProxEl = document.getElementById('resumen-cumple-7d-proximos');
    if (cumple7dProxEl) cumple7dProxEl.innerText = String(cumpleProximos7);

    const metricaCumpleEl = document.getElementById('resumen-cumpleanos-metrica');
    if (metricaCumpleEl) {
        metricaCumpleEl.innerText = `${totalCumpleanos7D} cumpleañero${totalCumpleanos7D === 1 ? '' : 's'}`;
    }
    const desgloseCumpleEl = document.getElementById('resumen-cumpleanos-desglose');
    if (desgloseCumpleEl) {
        if (totalCumpleanos7D === 0) {
            desgloseCumpleEl.innerText = '(Ninguno en semana)';
        } else if (cumpleHoy > 0) {
            desgloseCumpleEl.innerText = `(${cumpleHoy} hoy 🎂, ${cumpleProximos7} en semana)`;
        } else {
            desgloseCumpleEl.innerText = `(${cumpleProximos7} en los próximos 7 días)`;
        }
    }

    const badgeHeader = document.getElementById('badge-resumen-header');
    const totalAlertasResumen = totalNoHanDonado + totalRecordatorios7D + totalCumpleanos7D + totalProximos3D;
    if (badgeHeader) {
        if (totalAlertasResumen > 0) {
            badgeHeader.innerText = totalAlertasResumen > 99 ? '99+' : totalAlertasResumen;
            badgeHeader.classList.remove('hidden');
        } else {
            badgeHeader.classList.add('hidden');
        }
    }

    // Renderizar previsualizaciones rápidas con nombres interactivos
    const listaNoDonaronEl = document.getElementById('resumen-lista-no-donaron') || document.getElementById('resumen-preview-donantes');
    if (listaNoDonaronEl) {
        if (listaDonantesPrioritarios.length === 0) {
            listaNoDonaronEl.innerHTML = '<div class="text-xs text-slate-400 italic">¡Excelente! Todos los donantes están al día.</div>';
        } else {
            listaNoDonaronEl.innerHTML = `<ul class="space-y-0.5">${listaDonantesPrioritarios.map(d => `
                <li class="flex items-center justify-between gap-2 text-xs py-1 border-b border-slate-100 last:border-none">
                    ${crearBotonNombreDonanteHTML(d.id, d.nombre, { className: 'font-bold text-slate-700 text-xs max-w-[180px]', onClickPrefix: 'cerrarModalResumenInicio();' })}
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-rose-50 text-rose-700 border border-rose-200 shrink-0">${escaparHTML(d.motivo)}</span>
                </li>
            `).join('')}</ul>`;
        }
    }

    const listaProximosEl = document.getElementById('resumen-preview-proximas-donaciones');
    if (listaProximosEl) {
        if (listaProximosPrioritarios.length === 0) {
            listaProximosEl.innerHTML = '<div class="text-xs text-slate-400 italic">No hay aportes esperados en las próximas 72 horas.</div>';
        } else {
            listaProximosEl.innerHTML = `<ul class="space-y-0.5">${listaProximosPrioritarios.map(p => `
                <li class="flex items-center justify-between gap-2 text-xs py-1 border-b border-slate-100 last:border-none">
                    ${crearBotonNombreDonanteHTML(p.id, p.nombre, { className: 'font-bold text-slate-700 text-xs max-w-[180px]', onClickPrefix: 'cerrarModalResumenInicio();' })}
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700 border border-indigo-200 shrink-0">${escaparHTML(p.plazo)}</span>
                </li>
            `).join('')}</ul>`;
        }
    }

    const listaRecEl = document.getElementById('resumen-lista-recordatorios') || document.getElementById('resumen-preview-recordatorios');
    if (listaRecEl) {
        if (listaRecordatoriosPrioritarios.length === 0) {
            listaRecEl.innerHTML = '<div class="text-xs text-slate-400 italic">No hay recordatorios pendientes para esta semana.</div>';
        } else {
            listaRecEl.innerHTML = `<ul class="space-y-0.5">${listaRecordatoriosPrioritarios.map(r => `
                <li class="flex items-center justify-between gap-2 text-xs py-1 border-b border-slate-100 last:border-none">
                    ${crearBotonNombreDonanteHTML(r.donanteId, r.donante, { className: 'font-bold text-slate-700 text-xs max-w-[180px]', onClickPrefix: 'cerrarModalResumenInicio();' })}
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${r.plazo === 'Hoy' ? 'bg-amber-100 text-amber-800 border border-amber-300' : 'bg-blue-50 text-blue-700'} shrink-0">${escaparHTML(r.plazo)}</span>
                </li>
            `).join('')}</ul>`;
        }
    }

    const listaCumpleEl = document.getElementById('resumen-lista-cumpleanos') || document.getElementById('resumen-preview-cumpleanos');
    if (listaCumpleEl) {
        if (listaCumpleanosPrioritarios.length === 0) {
            listaCumpleEl.innerHTML = '<div class="text-xs text-slate-400 italic">No hay aniversarios de donantes en los próximos 7 días.</div>';
        } else {
            listaCumpleEl.innerHTML = `<ul class="space-y-0.5">${listaCumpleanosPrioritarios.map(c => `
                <li class="flex items-center justify-between gap-2 text-xs py-1 border-b border-slate-100 last:border-none">
                    ${crearBotonNombreDonanteHTML(c.id, c.nombre, { className: 'font-bold text-slate-700 text-xs max-w-[180px]', onClickPrefix: 'cerrarModalResumenInicio();' })}
                    <span class="px-2 py-0.5 rounded-full text-[10px] font-semibold ${c.plazo.includes('Hoy') ? 'bg-amber-500 text-[#002347]' : 'bg-emerald-50 text-emerald-700 border border-emerald-200'} shrink-0">${escaparHTML(c.plazo)}</span>
                </li>
            `).join('')}</ul>`;
        }
    }

    // Renderizar Historial de Notificaciones
    renderizarHistorialNotificacionesResumen();

    modal.classList.remove('hidden');
}

export function cerrarModalResumenInicio() {
    const modal = document.getElementById('modal-resumen-inicio');
    if (modal) {
        modal.classList.add('hidden');
    }
}

export function cambiarTabResumen(tabName) {
    const vistaPanel = document.getElementById('tab-resumen-contenido-operativo') || document.getElementById('resumen-tab-panel');
    const vistaHist = document.getElementById('tab-resumen-contenido-historial') || document.getElementById('resumen-tab-historial');
    const btnTabPanel = document.getElementById('btn-tab-resumen-operativo') || document.getElementById('btn-tab-resumen-panel');
    const btnTabHist = document.getElementById('btn-tab-resumen-historial');

    if (tabName === 'historial') {
        if (vistaPanel) vistaPanel.classList.add('hidden');
        if (vistaHist) vistaHist.classList.remove('hidden');
        if (btnTabHist) {
            btnTabHist.classList.add('bg-white', 'text-blue-700', 'shadow-2xs', 'shadow-xs');
            btnTabHist.classList.remove('text-slate-600', 'hover:text-slate-900');
        }
        if (btnTabPanel) {
            btnTabPanel.classList.remove('bg-white', 'text-blue-700', 'shadow-2xs', 'shadow-xs');
            btnTabPanel.classList.add('text-slate-600', 'hover:text-slate-900');
        }
        renderizarHistorialNotificacionesResumen();
    } else {
        if (vistaPanel) vistaPanel.classList.remove('hidden');
        if (vistaHist) vistaHist.classList.add('hidden');
        if (btnTabPanel) {
            btnTabPanel.classList.add('bg-white', 'text-blue-700', 'shadow-2xs', 'shadow-xs');
            btnTabPanel.classList.remove('text-slate-600', 'hover:text-slate-900');
        }
        if (btnTabHist) {
            btnTabHist.classList.remove('bg-white', 'text-blue-700', 'shadow-2xs', 'shadow-xs');
            btnTabHist.classList.add('text-slate-600', 'hover:text-slate-900');
        }
    }
}

export function renderizarHistorialNotificacionesResumen() {
    const contenedor = document.getElementById('resumen-lista-notificaciones');
    if (!contenedor) return;

    const notificaciones = store.notificacionesRecientes || [];
    const countBadge = document.getElementById('badge-count-historial-notificaciones');
    if (countBadge) {
        countBadge.innerText = notificaciones.length;
        countBadge.classList.toggle('hidden', notificaciones.length === 0);
    }

    if (notificaciones.length === 0) {
        contenedor.innerHTML = `
            <div class="text-center py-10 px-4">
                <div class="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3">
                    <i class="fa-regular fa-bell-slash text-xl"></i>
                </div>
                <p class="text-sm font-semibold text-slate-700">Sin notificaciones recientes</p>
                <p class="text-xs text-slate-400 mt-1">Las novedades y confirmaciones del sistema aparecerán aquí en tiempo real.</p>
            </div>
        `;
        return;
    }

    const estilos = {
        exito: { border: 'border-emerald-200', bg: 'bg-emerald-50/60', text: 'text-emerald-700', icon: 'fa-circle-check' },
        alerta: { border: 'border-amber-200', bg: 'bg-amber-50/60', text: 'text-amber-700', icon: 'fa-triangle-exclamation' },
        peligro: { border: 'border-rose-200', bg: 'bg-rose-50/60', text: 'text-rose-700', icon: 'fa-circle-exclamation' },
        info: { border: 'border-blue-200', bg: 'bg-blue-50/60', text: 'text-blue-700', icon: 'fa-circle-info' }
    };

    contenedor.innerHTML = notificaciones.map(n => {
        const est = estilos[n.tipo] || estilos.info;
        const fechaObj = new Date(n.fecha);
        const horaStr = !isNaN(fechaObj.getTime()) ? fechaObj.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : '';

        let botonWhatsApp = '';
        if (n.telefono) {
            let telLimpio = String(n.telefono).replace(/\D/g, '');
            if (telLimpio.length === 10 && telLimpio.startsWith('3')) telLimpio = '57' + telLimpio;
            const waUrl = sanitizarUrlSegura(`https://wa.me/${telLimpio}?text=${encodeURIComponent(`Hola, te contactamos desde FundaciónCRM en relación a tu notificación: ${n.titulo}`)}`);
            botonWhatsApp = waUrl !== '#' ? `
                <a href="${escapeHTML(waUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-emerald-100/90 hover:bg-emerald-200 px-2 py-0.5 rounded-md transition-colors shrink-0" title="Contactar vía WhatsApp">
                    <i class="fa-brands fa-whatsapp"></i>
                    <span>Contactar</span>
                </a>
            ` : '';
        }

        return `
            <div class="p-3.5 rounded-2xl border ${est.border} ${est.bg} flex items-start gap-3 transition-all hover:bg-white">
                <div class="w-8 h-8 rounded-xl bg-white border border-slate-200/80 flex items-center justify-center shrink-0 shadow-2xs ${est.text}">
                    <i class="fa-solid ${est.icon} text-sm"></i>
                </div>
                <div class="flex-1 min-w-0">
                    <div class="flex items-center justify-between gap-2">
                        <h4 class="text-xs font-bold text-slate-800 truncate">${escaparHTML(n.titulo)}</h4>
                        <div class="flex items-center gap-2">
                            ${botonWhatsApp}
                            <span class="text-[10px] text-slate-400 font-medium shrink-0">${escapeHTML(horaStr)}</span>
                        </div>
                    </div>
                    <p class="text-xs text-slate-600 mt-0.5 leading-relaxed break-words">${escaparHTML(n.mensaje)}</p>
                </div>
            </div>
        `;
    }).join('');
}

export function limpiarHistorialNotificacionesDesdeUI() {
    store.notificacionesRecientes = [];
    renderizarHistorialNotificacionesResumen();
}

export function irAAlertasDesdeResumen(subtab = 'alertas', filtroPlazo = null) {
    cerrarModalResumenInicio();
    if (window.cambiarTab) window.cambiarTab('alertas');
    cambiarSubTabAlertas(subtab);
    if (subtab === 'recordatorios' && filtroPlazo) {
        const selectPlazo = document.getElementById('filtro-recordatorios-plazo');
        if (selectPlazo) {
            selectPlazo.value = filtroPlazo;
            renderizarTablaRecordatorios();
        }
    }
}

export function irACumpleanosDesdeResumen(filtroDias = '7') {
    cerrarModalResumenInicio();
    if (window.cambiarTab) window.cambiarTab('cumpleanos');
    const selectDias = document.getElementById('filtro-dias-cumpleanos');
    if (selectDias) {
        selectDias.value = filtroDias;
    }
    if (window.renderizarModuloCumpleanos) {
        window.renderizarModuloCumpleanos();
    }
}

export function irADonantesDesdeResumen(filtro = 'proximas3dias') {
    cerrarModalResumenInicio();
    if (window.cambiarTab) window.cambiarTab('donantes');
    const selectPeri = document.getElementById('filtro-periodicidad-donante');
    if (selectPeri) {
        selectPeri.value = filtro;
    }
    if (window.filtrarTablaDonantes) {
        window.filtrarTablaDonantes();
    } else if (window.renderizarTablaDonantes) {
        window.renderizarTablaDonantes();
    }
}
