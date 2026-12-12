/**
 * Submódulo: Alertas de Retención y Semáforo de Ciclos Vencidos
 * Evalúa el desfase de periodicidad de donaciones y renderiza el centro de alertas.
 */
import { store } from '../../state/store.js';
import { escaparHTML, sanitizarUrlSegura } from '../../utils/formatters.js';
import { calcularDiasDesdeFecha, sumarMesesCalendario } from '../../utils/dates.js';
import { generarEnlaceWhatsApp } from './whatsapp.js';
import { renderizarTablaRecordatorios } from './recordatorios.js';
import { crearBotonNombreDonanteHTML } from '../../utils/ui.js';
import { crearAvatarInicialesHTML } from '../../components/ui/helpers.js';

export const MESES_POR_PERIODICIDAD = {
    'mensual': 1,
    'trimestral': 3,
    'semestral': 6,
    'anual': 12
};

/**
 * Evalúa si un donante activo ha superado el ciclo esperado según su periodicidad más el umbral.
 * 
 * @param {Object} donante 
 * @param {Array} donaciones 
 * @param {number} umbralDias 
 * @returns {Object|null}
 */
export function evaluarAlertaRetencionDonante(donante, donaciones, umbralDias) {
    if (!donante || donante.estado !== 'Activo') return null;

    const p = (donante.periodicidad || '').trim().toLowerCase();
    const mesesCiclo = MESES_POR_PERIODICIDAD[p];
    if (!mesesCiclo) return null; // Donantes Ocasionales o sin periodicidad fija quedan excluidos

    const donDonante = (donaciones || []).filter(d => d && String(d.donante_id) === String(donante.id));
    let ultimaFechaStr = donante.fecha_registro || '2020-01-01';
    let esFechaRegistro = true;

    if (donDonante.length > 0) {
        let ultima = donDonante[0];
        for (let i = 1; i < donDonante.length; i++) {
            if ((donDonante[i].fecha || '') > (ultima.fecha || '')) {
                ultima = donDonante[i];
            }
        }
        ultimaFechaStr = ultima.fecha;
        esFechaRegistro = false;
    }

    if (!ultimaFechaStr) return null;
    const soloFecha = String(ultimaFechaStr).split('T')[0];
    const parts = soloFecha.split('-');
    if (parts.length < 3) return null;

    const anio = parseInt(parts[0], 10);
    const mes = parseInt(parts[1], 10) - 1;
    const dia = parseInt(parts[2], 10);

    // 1. Fecha esperada de próxima donación = última donación + meses de periodicidad (calendario local)
    const fechaEsperada = sumarMesesCalendario(anio, mes, dia, mesesCiclo);

    // 2. Fecha límite de alerta = fecha esperada + umbral en días (margen de tolerancia)
    const fechaLimite = new Date(fechaEsperada.getFullYear(), fechaEsperada.getMonth(), fechaEsperada.getDate() + umbralDias, 0, 0, 0, 0);

    // 3. Fecha de hoy a medianoche local
    const hoy = new Date();
    const fechaHoy = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate(), 0, 0, 0, 0);

    // El donante entra en alerta cuando la fecha actual supera la fecha límite
    if (fechaHoy.getTime() > fechaLimite.getTime()) {
        const diffDays = calcularDiasDesdeFecha(ultimaFechaStr);
        return {
            estaEnAlerta: true,
            dias_ausencia: diffDays,
            ultima_donacion: esFechaRegistro ? `${ultimaFechaStr} (Registro)` : ultimaFechaStr,
            fechaEsperada,
            fechaLimite
        };
    }

    return null;
}

/**
 * Renderiza la tabla de alertas de retención basada en donantes sin aportar o fuera de ciclo.
 */
export function renderizarTablaAlertas() {
    const tbody = document.getElementById('tbody-alertas');
    if (!tbody) return;
    tbody.innerHTML = '';

    const selectorUmbral = document.getElementById('selector-umbral-alertas');
    const umbralDias = selectorUmbral ? (parseInt(selectorUmbral.value, 10) || 30) : 30;
    const { globalDonantes, globalDonaciones } = store;

    const donacionesPorDonante = new Map();
    for (const d of globalDonaciones || []) {
        if (!d || d.donante_id === null || d.donante_id === undefined) continue;
        const key = String(d.donante_id);
        let lista = donacionesPorDonante.get(key);
        if (!lista) {
            lista = [];
            donacionesPorDonante.set(key, lista);
        }
        lista.push(d);
    }

    const alertasMap = new Map();

    for (const donante of globalDonantes || []) {
        if (!donante || donante.estado !== 'Activo') continue;
        const key = String(donante.id);
        const donDonante = donacionesPorDonante.get(key) || [];
        const alerta = evaluarAlertaRetencionDonante(donante, donDonante, umbralDias);

        if (alerta) {
            alertasMap.set(key, {
                ...donante,
                ultima_donacion: alerta.ultima_donacion,
                dias_ausencia: alerta.dias_ausencia,
                tipo_alerta: 'ciclo_vencido'
            });
        } else if (donDonante.length === 0) {
            const diasRegistro = calcularDiasDesdeFecha(donante.fecha_registro || donante.created_at);
            alertasMap.set(key, {
                ...donante,
                ultima_donacion: donante.fecha_registro ? `Sin donaciones (Reg: ${donante.fecha_registro})` : 'Sin donaciones registradas',
                dias_ausencia: diasRegistro,
                tipo_alerta: 'sin_aportes'
            });
        }
    }

    const donantesAlerta = Array.from(alertasMap.values());

    if (donantesAlerta.length === 0) {
        tbody.innerHTML = `<tr><td colspan="5" class="px-6 py-10 text-center text-muted font-medium">No hay donantes en alerta ni con donaciones pendientes.</td></tr>`;
        return;
    }

    donantesAlerta.sort((a, b) => b.dias_ausencia - a.dias_ausencia).forEach(d => {
        const tr = document.createElement('tr');
        tr.className = 'border-b border-line hover:bg-critical/50 transition-colors';

        const esSinAportes = d.tipo_alerta === 'sin_aportes';
        const msg = esSinAportes
            ? `Hola ${d.nombre}, gracias por registrarte en nuestra fundación. Nos encantaría invitarte a realizar tu primera donación para apoyar nuestros programas...`
            : `Hola ${d.nombre}, gracias por apoyar a la fundación. Nos comunicamos porque notamos que no hemos recibido aportes recientes...`;

        const linkWa = sanitizarUrlSegura(generarEnlaceWhatsApp(d.telefono, msg));
        const linkMail = d.correo ? sanitizarUrlSegura(`mailto:${encodeURIComponent(d.correo)}?subject=${encodeURIComponent(esSinAportes ? 'Bienvenido a la Fundación' : 'Agradecimiento y Seguimiento')}&body=${encodeURIComponent(msg)}`) : '#';

        const nombreSeguro = escaparHTML(d.nombre || 'donante');
        tr.innerHTML = `
            <td class="px-5 py-4">
                <div class="flex items-center gap-3">
                    ${crearAvatarInicialesHTML(d.nombre, d.id, 'sm')}
                    <div class="min-w-0">
                        ${crearBotonNombreDonanteHTML(d.id, d.nombre, { className: 'font-semibold text-ink text-sm' })}
                        <div class="text-xs text-muted font-mono-tabular">${escaparHTML(d.documento || '-')}</div>
                    </div>
                </div>
            </td>
            <td class="px-5 py-4 font-mono-tabular text-xs ${esSinAportes ? 'text-warning font-semibold' : 'text-muted'}">${escaparHTML(d.ultima_donacion)}</td>
            <td class="px-5 py-4">
                <span class="ui-badge ui-badge-danger tabular-nums">${escaparHTML(d.dias_ausencia)} días</span>
            </td>
            <td class="px-5 py-4 text-sm font-medium text-muted">${escaparHTML(d.periodicidad || 'Ocasional')}</td>
            <td class="px-5 py-4 text-right whitespace-nowrap">
                <div class="inline-flex items-center justify-end gap-1.5">
                    ${linkWa !== '#' ? `
                        <a href="${escaparHTML(linkWa)}" target="_blank" rel="noopener noreferrer" class="ui-icon-btn text-success hover:bg-positive" title="Contactar por WhatsApp" aria-label="Contactar por WhatsApp a ${nombreSeguro}"><i class="fa-brands fa-whatsapp text-sm" aria-hidden="true"></i></a>
                    ` : ''}
                    ${linkMail !== '#' ? `
                        <a href="${escaparHTML(linkMail)}" target="_blank" rel="noopener noreferrer" class="ui-icon-btn" title="Enviar correo" aria-label="Enviar correo a ${nombreSeguro}"><i class="fa-solid fa-envelope text-xs" aria-hidden="true"></i></a>
                    ` : ''}
                </div>
            </td>
        `;
        tbody.appendChild(tr);
    });
}

/**
 * Alterna entre pestañas secundarias en la vista de retención (Alertas / Recordatorios).
 * 
 * @param {string} subtab - 'alertas' | 'recordatorios'
 */
export function cambiarSubTabAlertas(subtab) {
    store.subTabAlertasActiva = subtab;
    try {
        localStorage.setItem('crm_subtab_retencion', subtab);
    } catch (_e) { /* noop */ }
    const btnAlertas = document.getElementById('btn-subtab-alertas-retencion');
    const btnRec = document.getElementById('btn-subtab-alertas-recordatorios');
    btnAlertas?.setAttribute?.("aria-pressed", String(subtab === "alertas"));
    btnRec?.setAttribute?.("aria-pressed", String(subtab === "recordatorios"));
    const secAlertas = document.getElementById('subseccion-alertas-retencion');
    const secRec = document.getElementById('subseccion-alertas-recordatorios');
    const headerTitle = document.getElementById('header-titulo-vista');

    const baseSubtab = 'px-5 py-3 text-sm font-semibold border-b-2 transition-colors flex items-center gap-2 cursor-pointer min-h-[44px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]';

    if (subtab === 'alertas') {
        if (btnAlertas) btnAlertas.className = `${baseSubtab} border-danger text-danger`;
        if (btnRec) btnRec.className = `${baseSubtab} border-transparent text-muted hover:text-ink`;
        if (secAlertas) secAlertas.classList.remove('hidden');
        if (secRec) secRec.classList.add('hidden');
        if (headerTitle) headerTitle.innerText = 'Centro de Retención';
        renderizarTablaAlertas();
    } else {
        if (btnAlertas) btnAlertas.className = `${baseSubtab} border-transparent text-muted hover:text-ink`;
        if (btnRec) btnRec.className = `${baseSubtab} border-link text-link`;
        if (secAlertas) secAlertas.classList.add('hidden');
        if (secRec) secRec.classList.remove('hidden');
        if (headerTitle) headerTitle.innerText = 'Recordatorios de Donación';
        renderizarTablaRecordatorios();
    }
}
