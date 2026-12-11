/**
 * Módulo de Cumpleaños
 * Detección de fechas de nacimiento próximas, cálculo de edades y felicitaciones automáticas.
 */
import { store } from '../../state/store.js';
import { escaparHTML, escapeHTML, sanitizarUrlSegura } from '../../utils/formatters.js';
import { calcularDiasProximoCumple, calcularEdadProxima, formatearFechaCumple, esCumpleSinAnio } from '../../utils/dates.js';
import { generarEnlaceWhatsApp } from '../retencion/index.js';
import { crearBotonNombreDonanteHTML } from '../../utils/ui.js';
import { crearAvatarInicialesHTML } from '../../components/ui/helpers.js';

export function renderizarModuloCumpleanos() {
    const tbody = document.getElementById('tbody-cumpleanos');
    if (!tbody) return;

    const filtroDiasEl = document.getElementById('filtro-dias-cumpleanos');
    const filtroDias = filtroDiasEl ? filtroDiasEl.value : '30';
    const buscarTermino = (document.getElementById('buscar-cumpleanero')?.value || '').toLowerCase().trim();

    const hoy = new Date();
    hoy.setHours(0, 0, 0, 0);
    const mesActual = hoy.getMonth();

    const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    const labelMesCumple = document.getElementById('label-mes-cumple');
    if (labelMesCumple) labelMesCumple.innerText = `Cumplen en ${meses[mesActual]}`;

    let cumpleHoy = 0;
    let cumpleSemana = 0;
    let cumpleMes = 0;
    let cumpleTotal = 0;

    const listaCumpleaneros = [];
    const { globalDonantes } = store;

    globalDonantes.forEach(donante => {
        if (!donante || !donante.fecha_nac) return;
        cumpleTotal++;

        const parts = String(donante.fecha_nac).split('-');
        if (parts.length < 3) return;
        const mesNac = parseInt(parts[1], 10) - 1;

        if (mesNac === mesActual) cumpleMes++;

        const diasFaltantes = calcularDiasProximoCumple(donante.fecha_nac);
        if (diasFaltantes === 0) cumpleHoy++;
        if (diasFaltantes >= 0 && diasFaltantes <= 7) cumpleSemana++;

        const edad = calcularEdadProxima(donante.fecha_nac);

        listaCumpleaneros.push({
            ...donante,
            diasFaltantes,
            edad,
            mesNac,
            fechaCumpleTexto: formatearFechaCumple(donante.fecha_nac)
        });
    });

    const kpiHoyEl = document.getElementById('kpi-cumple-hoy');
    if (kpiHoyEl) kpiHoyEl.innerText = cumpleHoy;
    const kpiSemanaEl = document.getElementById('kpi-cumple-semana');
    if (kpiSemanaEl) kpiSemanaEl.innerText = cumpleSemana;
    const kpiMesEl = document.getElementById('kpi-cumple-mes');
    if (kpiMesEl) kpiMesEl.innerText = cumpleMes;
    const kpiTotalEl = document.getElementById('kpi-cumple-total');
    if (kpiTotalEl) kpiTotalEl.innerText = cumpleTotal;

    const badgeCumple = document.getElementById('badge-cumpleanos-sidebar');
    if (badgeCumple) {
        if (cumpleSemana > 0) {
            badgeCumple.innerText = cumpleSemana;
            badgeCumple.classList.remove('hidden');
        } else {
            badgeCumple.classList.add('hidden');
        }
    }

    let filtrados = listaCumpleaneros.filter(d => {
        if (filtroDias === '7') return d.diasFaltantes >= 0 && d.diasFaltantes <= 7;
        if (filtroDias === '15') return d.diasFaltantes >= 0 && d.diasFaltantes <= 15;
        if (filtroDias === '30') return d.diasFaltantes >= 0 && d.diasFaltantes <= 30;
        if (filtroDias === 'mes') return d.mesNac === mesActual;
        return true;
    });

    if (buscarTermino) {
        filtrados = filtrados.filter(d =>
            (d.nombre || '').toLowerCase().includes(buscarTermino) ||
            (d.documento || '').toLowerCase().includes(buscarTermino)
        );
    }

    filtrados.sort((a, b) => a.diasFaltantes - b.diasFaltantes);

    tbody.innerHTML = '';
    if (filtrados.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-12 text-center text-slate-400 font-medium">No se encontraron donantes para el criterio de cumpleaños seleccionado.</td></tr>`;
        return;
    }

    filtrados.forEach(d => {
        const tr = document.createElement('tr');
        tr.className = 'border-b border-slate-100 hover:bg-amber-50/40 transition-colors';

        let badgeProximidad;
        if (d.diasFaltantes === 0) {
            badgeProximidad = '<span class="ui-badge bg-[#FACC15] text-[#422006] border border-[#EAB308] tabular-nums"><i class="fa-solid fa-cake-candles text-[10px]" aria-hidden="true"></i><span>Hoy</span></span>';
        } else if (d.diasFaltantes === 1) {
            badgeProximidad = '<span class="ui-badge ui-badge-brand tabular-nums">Mañana</span>';
        } else if (d.diasFaltantes <= 7) {
            badgeProximidad = `<span class="ui-badge ui-badge-success tabular-nums">En ${escapeHTML(d.diasFaltantes)} días</span>`;
        } else {
            badgeProximidad = `<span class="ui-badge ui-badge-neutral tabular-nums">En ${escapeHTML(d.diasFaltantes)} días</span>`;
        }

        const mensajeCumple = `¡Hola ${d.nombre}! De parte de todo el equipo de nuestra Fundación queremos desearte un muy Feliz Cumpleaños. Agradecemos inmensamente tu apoyo y compromiso. ¡Que tengas un día maravilloso lleno de bendiciones!`;
        const linkWhatsApp = sanitizarUrlSegura(generarEnlaceWhatsApp(d.telefono, mensajeCumple));
        const emailMsg = encodeURIComponent(mensajeCumple);
        const linkEmail = d.correo ? sanitizarUrlSegura(`mailto:${encodeURIComponent(d.correo)}?subject=${encodeURIComponent('¡Feliz Cumpleaños de parte de la Fundación!')}&body=${emailMsg}`) : '#';
        const nombreSeguro = escaparHTML(d.nombre || 'donante');

        tr.innerHTML = `
            <td class="px-5 py-4">
                <div class="flex items-center gap-3">
                    ${crearAvatarInicialesHTML(d.nombre, d.id, 'sm')}
                    <div class="min-w-0">
                        ${crearBotonNombreDonanteHTML(d.id, d.nombre, { className: 'font-semibold text-slate-900 text-sm' })}
                        <div class="text-xs text-slate-500 font-mono-tabular">${escaparHTML(d.documento || 'Sin documento')}</div>
                    </div>
                </div>
            </td>
            <td class="px-5 py-4">
                <span class="font-semibold text-slate-800">${escaparHTML(d.fechaCumpleTexto)}</span>
                ${esCumpleSinAnio(d.fecha_nac)
                    ? '<div class="text-[11px] text-amber-700 font-medium inline-flex items-center gap-1 mt-0.5"><i class="fa-solid fa-cake-candles text-[10px]" aria-hidden="true"></i> Solo día y mes (Sin año)</div>'
                    : `<div class="text-[11px] text-slate-500 font-mono-tabular">Nac: ${escaparHTML(d.fecha_nac)}</div>`}
            </td>
            <td class="px-5 py-4">
                ${badgeProximidad}
            </td>
            <td class="px-5 py-4 font-semibold text-slate-700 tabular-nums">
                ${d.edad ? `${escaparHTML(d.edad)} años` : '<span class="ui-badge ui-badge-neutral">Sin año</span>'}
            </td>
            <td class="px-5 py-4 text-xs">
                <div class="text-slate-700 font-medium tabular-nums">${d.telefono ? escaparHTML(d.telefono) : '<span class="text-slate-400 italic">Sin teléfono</span>'}</div>
                <div class="text-slate-500 truncate max-w-[180px]">${d.correo ? escaparHTML(d.correo) : '<span class="text-slate-400 italic">Sin correo</span>'}</div>
            </td>
            <td class="px-5 py-4 text-right whitespace-nowrap">
                <div class="inline-flex items-center justify-end gap-1.5">
                    ${linkWhatsApp !== '#' ? `
                        <a href="${escapeHTML(linkWhatsApp)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm btn-accent" title="Felicitar por WhatsApp" aria-label="Felicitar por WhatsApp a ${nombreSeguro}">
                            <i class="fa-brands fa-whatsapp text-sm" aria-hidden="true"></i>
                            <span>Felicitar</span>
                        </a>
                    ` : `
                        <button type="button" disabled class="btn btn-sm bg-slate-100 text-slate-400 cursor-not-allowed">
                            <i class="fa-brands fa-whatsapp text-sm" aria-hidden="true"></i>
                            <span>Sin tel</span>
                        </button>
                    `}
                    ${linkEmail !== '#' ? `
                        <a href="${escapeHTML(linkEmail)}" target="_blank" rel="noopener noreferrer" class="ui-icon-btn" title="Enviar correo" aria-label="Enviar correo a ${nombreSeguro}">
                            <i class="fa-solid fa-envelope text-xs" aria-hidden="true"></i>
                        </a>
                    ` : ''}
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}
