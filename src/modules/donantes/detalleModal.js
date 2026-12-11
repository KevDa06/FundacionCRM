/**
 * Submódulo: Modal Ficha 360° de Detalle del Donante
 * Visualización exhaustiva de perfil, métricas de aportes históricos, recordatorios e historial de transacciones.
 */
import { store } from '../../state/store.js';
import { escapeHTML, sanitizarUrlSegura, formatearMoneda, normalizarACOP } from '../../utils/formatters.js';
import { esCumpleSinAnio, formatearFechaCumple } from '../../utils/dates.js';
import { tienePermiso } from '../../utils/permissions.js';
import { mostrarNotificacion } from '../../components/toast.js';
import { cerrarModal, registrarFocoAperturaModal } from '../../components/modal.js';
import { renderizarBadgesVinculacionHTML } from '../../utils/vinculaciones.js';
import { obtenerIniciales } from '../../components/ui/helpers.js';

function renderizarTimelineActividadDetalle(donante, donacionesDonante = []) {
    if (typeof document === 'undefined') return;
    const timelineEl = document.getElementById('detalle-actividad-reciente');
    if (!timelineEl) return;

    const eventos = [];
    const fechaRegistro = donante?.fecha_registro || donante?.created_at?.slice(0, 10);
    if (fechaRegistro) {
        eventos.push({
            fecha: fechaRegistro,
            titulo: 'Perfil registrado en FundaciónCRM',
            detalle: `Clasificación inicial: ${donante?.tipo || 'Natural'} • ${donante?.periodicidad || 'Ocasional'}`,
            icono: 'fa-solid fa-user-check text-[#003B73]',
            fondoIcono: 'bg-blue-50 border-blue-200'
        });
    }

    donacionesDonante.forEach((don) => {
        if (!don) return;
        const montoVisual = formatearMoneda(
            normalizarACOP(don.monto, don.moneda_aporte, store.tasasCambio),
            store.monedaActual,
            store.tasasCambio,
            store.locMoneda
        );
        eventos.push({
            fecha: don.fecha || '',
            titulo: `Aporte recibido por ${montoVisual}`,
            detalle: `${don.destinacion || 'General'} • ${don.medio || 'Sin medio'}${don.comprobante && don.comprobante !== 'S/N' ? ` • Ref: ${don.comprobante}` : ''}`,
            icono: 'fa-solid fa-hand-holding-dollar text-[#16A34A]',
            fondoIcono: 'bg-emerald-50 border-emerald-200'
        });
    });

    const recordatoriosDonante = (Array.isArray(store.globalRecordatorios) ? store.globalRecordatorios : [])
        .filter(r => r && String(r.donante_id) === String(donante?.id));
    recordatoriosDonante.forEach((rec) => {
        const montoRec = rec.monto_recordatorio
            ? ` (${formatearMoneda(rec.monto_recordatorio, store.monedaActual, store.tasasCambio, store.locMoneda)})`
            : '';
        eventos.push({
            fecha: rec.fecha_recordatorio || '',
            titulo: `Recordatorio ${rec.estado_recordatorio || 'Pendiente'}${montoRec}`,
            detalle: rec.nota_recordatorio || 'Seguimiento programado de aporte',
            icono: 'fa-solid fa-bell text-[#A16207]',
            fondoIcono: 'bg-amber-50 border-amber-200'
        });
    });

    eventos.sort((a, b) => String(b.fecha || '').localeCompare(String(a.fecha || '')));
    const recientes = eventos.slice(0, 8);

    if (recientes.length === 0) {
        timelineEl.innerHTML = '<p class="text-xs text-slate-400">Sin actividad registrada en el historial de esta persona.</p>';
        return;
    }

    timelineEl.innerHTML = recientes.map((ev) => `
        <div class="flex items-start gap-3 pb-3 last:pb-0 border-b border-slate-100 last:border-b-0">
            <div class="w-7 h-7 rounded-lg border ${ev.fondoIcono} flex items-center justify-center shrink-0 mt-0.5 text-xs">
                <i class="${ev.icono}" aria-hidden="true"></i>
            </div>
            <div class="min-w-0 flex-1">
                <div class="flex items-center justify-between gap-2">
                    <p class="text-xs font-semibold text-slate-800 truncate">${escapeHTML(ev.titulo)}</p>
                    <span class="text-[11px] font-medium text-slate-500 tabular-nums shrink-0">${escapeHTML(ev.fecha || '-')}</span>
                </div>
                <p class="text-[11px] text-slate-500 truncate mt-0.5">${escapeHTML(ev.detalle)}</p>
            </div>
        </div>
    `).join('');
}

export function verDetalleDonante(id) {
    const d = store.globalDonantes.find(x => x && (x.id === id || String(x.id) === String(id)));
    if (!d) return;
    const donanteId = d.id;
    const inputOculto = document.getElementById('detalle-id-oculto');
    if (inputOculto) inputOculto.value = donanteId;

    // 1. Identidad en Header
    const nombreEl = document.getElementById('detalle-nombre');
    if (nombreEl) {
        if (!d.nombre || d.nombre.trim() === '' || d.nombre === 'Sin nombre registrado') {
            nombreEl.innerHTML = '<span class="text-rose-200 font-bold bg-rose-950/60 px-2.5 py-0.5 rounded border border-rose-500/40">Sin nombre registrado</span>';
        } else {
            nombreEl.innerText = d.nombre;
        }
    }

    const docEl = document.getElementById('detalle-doc');
    if (docEl) {
        if (!d.documento || String(d.documento).trim() === '') {
            docEl.innerHTML = '<span class="inline-flex items-center gap-1 text-rose-200 font-semibold bg-rose-950/60 px-2 py-0.5 rounded border border-rose-500/40"><i class="fa-solid fa-triangle-exclamation text-[10px]" aria-hidden="true"></i> Sin documento registrado</span>';
        } else {
            docEl.innerText = `ID: ${d.documento}`;
        }
    }

    const avatarIcono = document.getElementById('detalle-avatar-icono');
    if (avatarIcono) {
        const tieneNombre = d.nombre && d.nombre.trim() !== '' && d.nombre !== 'Sin nombre registrado';
        avatarIcono.textContent = tieneNombre ? obtenerIniciales(d.nombre) : (d.tipo === 'Juridica' ? 'PJ' : 'D');
    }

    const badgeTipo = document.getElementById('detalle-badge-tipo');
    if (badgeTipo) {
        badgeTipo.innerText = d.tipo || 'Sin tipo';
        badgeTipo.className = `px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase ${
            d.tipo === 'Juridica'
                ? 'bg-indigo-500/25 text-indigo-100 border border-indigo-300/35'
                : 'bg-white/15 text-blue-100 border border-white/20'
        }`;
    }

    const badgeEstado = document.getElementById('detalle-badge-estado');
    if (badgeEstado) {
        const est = d.estado || 'Activo';
        badgeEstado.innerText = est;
        if (est === 'Activo') {
            badgeEstado.className = 'px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase bg-emerald-500/20 text-emerald-200 border border-emerald-400/30';
        } else if (est === 'Inactivo') {
            badgeEstado.className = 'px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase bg-[#FACC15]/20 text-[#FEF08A] border border-[#FACC15]/40';
        } else {
            badgeEstado.className = 'px-2 py-0.5 rounded-md text-[10px] font-bold tracking-wider uppercase bg-rose-500/25 text-rose-200 border border-rose-400/35';
        }
    }

    const vincBadgesHeader = document.getElementById('detalle-vinculaciones-badges');
    if (vincBadgesHeader) {
        vincBadgesHeader.innerHTML = renderizarBadgesVinculacionHTML(d, { varianteOscura: true });
    }

    const fechaRegEl = document.getElementById('detalle-fecha-registro');
    if (fechaRegEl) {
        fechaRegEl.innerText = `Registrado: ${d.fecha_registro || d.created_at?.slice(0, 10) || 'Sin fecha'}`;
    }

    // 2. Banner de campos faltantes
    const faltantes = [];
    if (!d.nombre || d.nombre.trim() === '' || d.nombre === 'Sin nombre registrado') faltantes.push('Nombre');
    if (!d.documento || String(d.documento).trim() === '') faltantes.push('Documento');
    if (!d.telefono || String(d.telefono).trim() === '') faltantes.push('Teléfono');
    if (!d.correo || String(d.correo).trim() === '') faltantes.push('Correo');
    if (!d.fecha_nac) faltantes.push('Fecha de nacimiento');
    if (!d.tipo) faltantes.push('Tipo de persona');
    if (!d.periodicidad) faltantes.push('Periodicidad');

    const bannerFaltantes = document.getElementById('detalle-banner-faltantes');
    const listaFaltantesEl = document.getElementById('detalle-lista-faltantes');
    if (bannerFaltantes) {
        if (faltantes.length > 0) {
            bannerFaltantes.classList.remove('hidden');
            if (listaFaltantesEl) listaFaltantesEl.innerText = `Faltan registrar: ${faltantes.join(', ')}.`;
        } else {
            bannerFaltantes.classList.add('hidden');
        }
    }

    // 3. Tarjeta 1: Contacto (Teléfono y Correo) - Construcción DOM segura
    const telCont = document.getElementById('detalle-telefono-contenedor');
    if (telCont) {
        telCont.innerHTML = '';
        if (d.telefono && String(d.telefono).trim() !== '') {
            const telLimpio = String(d.telefono).trim();
            const telHrefSanitizado = telLimpio.replace(/[^0-9+\-().\s]/g, '').trim();
            const telSoloNumeros = telLimpio.replace(/\D/g, '');

            const wrap = document.createElement('div');
            wrap.className = 'flex items-center gap-2 flex-wrap';

            if (telHrefSanitizado) {
                const aTel = document.createElement('a');
                aTel.href = sanitizarUrlSegura(`tel:${telHrefSanitizado}`, ['tel:']);
                aTel.className = 'text-sm font-semibold text-blue-600 hover:text-blue-800 hover:underline inline-flex items-center gap-1';
                const iTel = document.createElement('i');
                iTel.className = 'fa-solid fa-phone text-xs';
                aTel.appendChild(iTel);
                aTel.appendChild(document.createTextNode(` ${telLimpio}`));
                wrap.appendChild(aTel);
            } else {
                const spanTel = document.createElement('span');
                spanTel.className = 'text-sm font-semibold text-slate-700 inline-flex items-center gap-1';
                spanTel.textContent = telLimpio;
                wrap.appendChild(spanTel);
            }

            if (telSoloNumeros.length >= 7) {
                const aWa = document.createElement('a');
                aWa.href = sanitizarUrlSegura(`https://wa.me/${telSoloNumeros}`, ['https:']);
                aWa.target = '_blank';
                aWa.rel = 'noopener noreferrer';
                aWa.className = 'px-2 py-0.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-md text-[11px] font-bold inline-flex items-center gap-1 transition-colors';
                aWa.title = 'Abrir WhatsApp';
                const iWa = document.createElement('i');
                iWa.className = 'fa-brands fa-whatsapp text-emerald-600';
                aWa.appendChild(iWa);
                aWa.appendChild(document.createTextNode(' WhatsApp'));
                wrap.appendChild(aWa);
            }
            telCont.appendChild(wrap);
        } else {
            telCont.innerHTML = '<span class="inline-flex items-center gap-1 text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded text-xs font-semibold"><i class="fa-solid fa-phone-slash text-[10px]"></i> Sin teléfono registrado</span>';
        }
    }

    const correoCont = document.getElementById('detalle-correo-contenedor');
    if (correoCont) {
        correoCont.innerHTML = '';
        if (d.correo && String(d.correo).trim() !== '') {
            const correoLimpio = String(d.correo).trim();
            const correoSeguroHref = Array.from(correoLimpio)
                .filter(ch => {
                    const code = ch.charCodeAt(0);
                    return code > 31 && code !== 127 && !/[\s"<>\\]/.test(ch);
                })
                .join('');
            const aMail = document.createElement('a');
            aMail.href = sanitizarUrlSegura(`mailto:${correoSeguroHref}`, ['mailto:']);
            aMail.className = 'text-sm font-semibold text-blue-600 hover:text-blue-800 hover:underline inline-flex items-center gap-1.5 break-all';
            const iMail = document.createElement('i');
            iMail.className = 'fa-solid fa-envelope text-xs';
            aMail.appendChild(iMail);
            aMail.appendChild(document.createTextNode(` ${correoLimpio}`));
            correoCont.appendChild(aMail);
        } else {
            correoCont.innerHTML = '<span class="inline-flex items-center gap-1 text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded text-xs font-semibold"><i class="fa-solid fa-envelope text-[10px]"></i> Sin correo registrado</span>';
        }
    }

    // 4. Tarjeta 2: Perfil (Tipo persona, Vinculación y Fecha de nacimiento con cálculo de edad)
    const tipoPersonaEl = document.getElementById('detalle-tipo-persona');
    if (tipoPersonaEl) {
        tipoPersonaEl.innerText = d.tipo === 'Juridica' ? 'Persona Jurídica (Empresa/Entidad)' : (d.tipo === 'Natural' ? 'Persona Natural' : 'Sin especificar');
    }

    const vincCont = document.getElementById('detalle-vinculaciones-contenedor');
    if (vincCont) {
        vincCont.innerHTML = renderizarBadgesVinculacionHTML(d);
    }

    const fechaNacCont = document.getElementById('detalle-fecha-nac-contenedor');
    if (fechaNacCont) {
        if (d.fecha_nac) {
            if (esCumpleSinAnio(d.fecha_nac)) {
                fechaNacCont.innerHTML = `<span class="text-sm font-semibold text-slate-800 inline-flex items-center gap-1.5"><i class="fa-solid fa-cake-candles text-amber-500"></i> ${escapeHTML(formatearFechaCumple(d.fecha_nac))} <span class="text-xs text-slate-500 font-normal italic">(Cumpleaños sin año)</span></span>`;
            } else {
                let edadStr = '';
                try {
                    const nac = new Date(d.fecha_nac + 'T00:00:00');
                    const hoyCalc = new Date();
                    let edad = hoyCalc.getFullYear() - nac.getFullYear();
                    const m = hoyCalc.getMonth() - nac.getMonth();
                    if (m < 0 || (m === 0 && hoyCalc.getDate() < nac.getDate())) {
                        edad--;
                    }
                    if (!isNaN(edad) && edad >= 0 && edad <= 120) {
                        edadStr = ` (${edad} años)`;
                    }
                } catch (_e) { /* ignore */ }
                fechaNacCont.innerHTML = `<span class="text-sm font-semibold text-slate-800">${escapeHTML(d.fecha_nac)}${escapeHTML(edadStr)}</span>`;
            }
        } else {
            fechaNacCont.innerHTML = '<span class="inline-flex items-center gap-1 text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded text-xs font-semibold"><i class="fa-solid fa-calendar-xmark text-[10px]"></i> Sin fecha de nacimiento</span>';
        }
    }

    // 5. Tarjeta 3: Compromiso y Recordatorio
    const perCont = document.getElementById('detalle-periodicidad-contenedor');
    if (perCont) {
        if (d.periodicidad && d.periodicidad.trim() !== '') {
            perCont.innerHTML = `<span class="text-sm font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2.5 py-0.5 rounded-lg inline-block">${escapeHTML(d.periodicidad)}</span>`;
        } else {
            perCont.innerHTML = '<span class="inline-flex items-center gap-1 text-rose-600 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded text-xs font-semibold"><i class="fa-solid fa-clock text-[10px]"></i> Sin periodicidad definida</span>';
        }
    }

    const recInfoEl = document.getElementById('detalle-recordatorio-info');
    if (recInfoEl) {
        const recExistente = store.globalRecordatorios.find(r => r && String(r.donante_id) === String(donanteId) && r.estado_recordatorio !== 'Gestionado') ||
            store.globalRecordatorios.find(r => r && String(r.donante_id) === String(donanteId));

        if (recExistente) {
            const montoRec = recExistente.monto_recordatorio
                ? ` por ${formatearMoneda(recExistente.monto_recordatorio, store.monedaActual, store.tasasCambio, store.locMoneda)}`
                : '';
            const badgeRec = recExistente.estado_recordatorio === 'Gestionado'
                ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800">Gestionado</span>'
                : '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800">Pendiente</span>';

            recInfoEl.innerHTML = `
                <div class="space-y-1">
                    <div class="flex items-center justify-between">
                        <span class="font-bold text-slate-800">${escapeHTML(recExistente.fecha_recordatorio || '-')}</span>
                        ${badgeRec}
                    </div>
                    <p class="text-[11px] text-slate-600 font-medium">Aporte esperado${escapeHTML(montoRec)}</p>
                    ${recExistente.nota_recordatorio ? `<p class="text-[10px] text-slate-500 italic mt-0.5 truncate">${escapeHTML(recExistente.nota_recordatorio)}</p>` : ''}
                </div>
            `;
        } else {
            recInfoEl.innerHTML = `
                <div class="text-slate-400 text-xs">
                    Sin recordatorio programado
                </div>
            `;
        }
    }

    // 6. Notas del Donante
    const notasEl = document.getElementById('detalle-notas');
    if (notasEl) {
        if (d.nota && d.nota.trim() !== '') {
            notasEl.innerText = d.nota;
            notasEl.className = 'text-xs sm:text-sm text-slate-700 whitespace-pre-wrap leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100 font-sans';
        } else {
            notasEl.innerText = 'Sin notas u observaciones registradas para este donante.';
            notasEl.className = 'text-xs sm:text-sm text-slate-400 italic whitespace-pre-wrap leading-relaxed bg-slate-50 p-3 rounded-lg border border-slate-100 font-sans';
        }
    }

    // 7. Inputs de Mes y Año
    const hoy = new Date();
    const filtroMesInput = document.getElementById('detalle-filtro-mes');
    if (filtroMesInput) {
        filtroMesInput.value = `${hoy.getFullYear()}-${String(hoy.getMonth() + 1).padStart(2, '0')}`;
    }
    const filtroAnioInput = document.getElementById('detalle-filtro-anio');
    if (filtroAnioInput) {
        filtroAnioInput.value = hoy.getFullYear();
    }

    const divisaLabel = document.getElementById('detalle-divisa-label');
    if (divisaLabel) divisaLabel.innerText = store.monedaActual || 'COP';

    // 8. Actualizar métricas, tabla de donaciones y línea de tiempo real
    actualizarMetricasDetalle();
    const donacionesDonante = (Array.isArray(store.globalDonaciones) ? store.globalDonaciones : [])
        .filter(item => item && String(item.donante_id) === String(donanteId));
    renderizarTimelineActividadDetalle(d, donacionesDonante);

    // 9. Aplicar visibilidad RBAC sobre botones de acción
    const puedeEditar = tienePermiso('editar_donantes');
    const puedeCrearDonacion = tienePermiso('crear_donaciones');
    document.getElementById('btn-detalle-editar-donante')?.classList.toggle('hidden', !puedeEditar);
    document.getElementById('btn-detalle-completar-datos')?.classList.toggle('hidden', !puedeEditar);
    document.getElementById('btn-detalle-editar-donante-footer')?.classList.toggle('hidden', !puedeEditar);
    document.getElementById('btn-detalle-nueva-donacion')?.classList.toggle('hidden', !puedeCrearDonacion);
    document.getElementById('btn-detalle-primer-aporte')?.classList.toggle('hidden', !puedeCrearDonacion);

    const modalDetalle = document.getElementById('modal-detalle-donante');
    if (modalDetalle) {
        modalDetalle.classList?.remove('hidden');
        registrarFocoAperturaModal('modal-detalle-donante');
    }
}

export function actualizarMetricasDetalle() {
    const inputOculto = document.getElementById('detalle-id-oculto');
    const id = inputOculto?.value;
    if (!id) return;

    const donacionesDonante = store.globalDonaciones.filter(d => d && String(d.donante_id) === String(id));

    // Total Histórico
    const totalHist = donacionesDonante.reduce((sum, d) => sum + normalizarACOP(d.monto, d.moneda_aporte, store.tasasCambio), 0);
    const totalHistEl = document.getElementById('detalle-total-historico');
    if (totalHistEl) {
        totalHistEl.innerText = formatearMoneda(totalHist, store.monedaActual, store.tasasCambio, store.locMoneda);
    }

    // Conteo de donaciones
    const conteoEl = document.getElementById('detalle-conteo-donaciones');
    if (conteoEl) {
        conteoEl.innerText = String(donacionesDonante.length);
    }

    // Promedio
    const promedioEl = document.getElementById('detalle-promedio-donacion');
    if (promedioEl) {
        const promedio = donacionesDonante.length > 0 ? (totalHist / donacionesDonante.length) : 0;
        promedioEl.innerText = formatearMoneda(promedio, store.monedaActual, store.tasasCambio, store.locMoneda);
    }

    // Último aporte
    const ultimoAporteEl = document.getElementById('detalle-ultimo-aporte');
    if (ultimoAporteEl) {
        if (donacionesDonante.length > 0) {
            const ordenadas = [...donacionesDonante].sort((a, b) => new Date(b.fecha || 0) - new Date(a.fecha || 0));
            const ult = ordenadas[0];
            ultimoAporteEl.innerText = `${ult.fecha || '-'} (${formatearMoneda(normalizarACOP(ult.monto, ult.moneda_aporte, store.tasasCambio), store.monedaActual, store.tasasCambio, store.locMoneda)})`;
        } else {
            ultimoAporteEl.innerText = 'Sin aportes';
        }
    }

    // Filtro Mes
    const filtroMesInput = document.getElementById('detalle-filtro-mes');
    const filtroMes = filtroMesInput ? filtroMesInput.value : '';
    const totalMes = donacionesDonante
        .filter(d => d.fecha && d.fecha.startsWith(filtroMes))
        .reduce((sum, d) => sum + normalizarACOP(d.monto, d.moneda_aporte, store.tasasCambio), 0);
    const totalMesEl = document.getElementById('detalle-total-mes');
    if (totalMesEl) {
        totalMesEl.innerText = formatearMoneda(totalMes, store.monedaActual, store.tasasCambio, store.locMoneda);
    }

    // Filtro Año
    const filtroAnioInput = document.getElementById('detalle-filtro-anio');
    const filtroAnio = filtroAnioInput ? String(filtroAnioInput.value) : '';
    const totalAnio = donacionesDonante
        .filter(d => d.fecha && d.fecha.startsWith(filtroAnio))
        .reduce((sum, d) => sum + normalizarACOP(d.monto, d.moneda_aporte, store.tasasCambio), 0);
    const totalAnioEl = document.getElementById('detalle-total-anio');
    if (totalAnioEl) {
        totalAnioEl.innerText = formatearMoneda(totalAnio, store.monedaActual, store.tasasCambio, store.locMoneda);
    }

    // Contador historial
    const conteoHistorialEl = document.getElementById('detalle-contador-historial') || document.getElementById('detalle-conteo-historial');
    if (conteoHistorialEl) {
        const sufijo = donacionesDonante.length === 1 ? 'aporte' : 'aportes';
        conteoHistorialEl.innerText = `${donacionesDonante.length} ${sufijo}`;
    }

    const sinDonacionesEl = document.getElementById('detalle-sin-donaciones');
    if (sinDonacionesEl) {
        sinDonacionesEl.classList.toggle('hidden', donacionesDonante.length > 0);
    }

    // Renderizar tabla
    const tbody = document.getElementById('detalle-tabla-donaciones-body') || document.getElementById('tbody-detalle-donaciones');
    if (tbody) {
        tbody.innerHTML = '';
        if (donacionesDonante.length === 0) {
            if (!sinDonacionesEl) {
                tbody.innerHTML = '<tr><td colspan="6" class="px-4 py-8 text-center text-slate-400 italic">No hay donaciones registradas para este donante.</td></tr>';
            }
        } else {
            const ordenadas = [...donacionesDonante].sort((a, b) => new Date(b.fecha || 0) - new Date(a.fecha || 0));
            ordenadas.forEach(d => {
                const tr = document.createElement('tr');
                tr.className = 'border-b border-slate-100 hover:bg-slate-50/70 transition-colors text-xs';
                const montoVisual = formatearMoneda(normalizarACOP(d.monto, d.moneda_aporte, store.tasasCambio), store.monedaActual, store.tasasCambio, store.locMoneda);
                const monedaOriginal = (d.moneda_aporte && d.moneda_aporte !== store.monedaActual)
                    ? `<span class="text-[10px] text-slate-400 block">${escapeHTML(d.moneda_aporte)} ${escapeHTML(Number(d.monto).toLocaleString('es-CO'))}</span>`
                    : '';

                tr.innerHTML = `
                    <td class="px-4 py-3 font-semibold text-slate-700 whitespace-nowrap tabular-nums">${escapeHTML(d.fecha || '-')}</td>
                    <td class="px-4 py-3 font-bold text-slate-900 whitespace-nowrap tabular-nums">
                        ${escapeHTML(montoVisual)}
                        ${monedaOriginal}
                    </td>
                    <td class="px-4 py-3 text-slate-600 whitespace-nowrap">
                        <span class="ui-badge ui-badge-neutral">
                            ${escapeHTML(d.medio || 'Sin medio')}
                        </span>
                    </td>
                    <td class="px-4 py-3 text-slate-600 whitespace-nowrap">
                        <span class="ui-badge ui-badge-brand">
                            ${escapeHTML(d.destinacion || 'General')}
                        </span>
                    </td>
                    <td class="px-4 py-3 font-mono-tabular text-slate-600 text-[11px] whitespace-nowrap">
                        ${escapeHTML(d.comprobante || 'S/N')}
                    </td>
                    <td class="px-4 py-3 text-slate-500 max-w-xs truncate" title="${escapeHTML(d.nota || '')}">
                        ${escapeHTML(d.nota || '-')}
                    </td>
                `;
                tbody.appendChild(tr);
            });
        }
    }
}

export function editarDonanteDesdeDetalle() {
    if (!tienePermiso('editar_donantes')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para editar donantes.');
        return;
    }
    const id = document.getElementById('detalle-id-oculto')?.value;
    if (!id) return;
    cerrarModal('modal-detalle-donante');
    if (typeof window.abrirModalDonante === 'function') {
        window.abrirModalDonante(id);
    }
}

export function registrarDonacionDesdeDetalle() {
    if (!tienePermiso('crear_donaciones')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para registrar aportes.');
        return;
    }
    const id = document.getElementById('detalle-id-oculto')?.value;
    if (!id) return;
    cerrarModal('modal-detalle-donante');
    if (typeof window.abrirModalDonacion === 'function') {
        window.abrirModalDonacion(null, id);
    }
}

if (typeof window !== 'undefined') {
    window.editarDonanteDesdeDetalle = editarDonanteDesdeDetalle;
    window.registrarDonacionDesdeDetalle = registrarDonacionDesdeDetalle;
}
