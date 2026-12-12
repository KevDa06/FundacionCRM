/**
 * Primitivas UI compartidas y seguras (FundaciónCRM)
 * Cero dependencias de módulos de negocio para evitar importaciones circulares.
 */
import { escapeHTML } from '../../utils/formatters.js';

const COLORES_AVATAR = [
    'bg-info text-link',
    'bg-subtle text-ink',
    'bg-positive text-success',
    'bg-caution text-warning'
];

/**
 * Obtiene iniciales limpias (máx 2 caracteres) de un nombre o razón social.
 */
export function obtenerIniciales(nombre = '') {
    const limpio = String(nombre || '').trim();
    if (!limpio) return 'D';
    const partes = limpio.split(/\s+/).filter(Boolean);
    if (partes.length === 1) {
        return partes[0].substring(0, 2).toUpperCase();
    }
    return `${partes[0][0] || ''}${partes[partes.length - 1][0] || ''}`.toUpperCase();
}

/**
 * Devuelve una clase de color determinista a partir del nombre/id para avatars.
 */
function obtenerClaseAvatar(clave = '') {
    const texto = String(clave || 'default');
    let hash = 0;
    for (let i = 0; i < texto.length; i++) {
        hash = ((hash << 5) - hash + texto.charCodeAt(i)) | 0;
    }
    return COLORES_AVATAR[Math.abs(hash) % COLORES_AVATAR.length];
}

/**
 * Crea un avatar de iniciales seguro contra XSS.
 */
export function crearAvatarInicialesHTML(nombre = '', id = '', tamano = 'md') {
    const iniciales = escapeHTML(obtenerIniciales(nombre));
    const colorClase = obtenerClaseAvatar(id || nombre);
    const sizeClass = tamano === 'sm'
        ? 'w-8 h-8 text-xs rounded-lg'
        : tamano === 'lg'
            ? 'w-12 h-12 text-sm rounded-xl'
            : 'w-9 h-9 text-xs rounded-lg';

    return `<span class="inline-flex items-center justify-center font-bold shrink-0 select-none avatar ${sizeClass} ${colorClase}" aria-hidden="true">${iniciales}</span>`;
}

/**
 * Genera un badge de estado semántico limpio (sin emojis ni animaciones decorativas).
 */
export function crearBadgeEstadoHTML(estado = '') {
    const valor = String(estado || '').trim();
    if (!valor) {
        return '<span class="ui-badge ui-badge-danger"><i class="fa-solid fa-circle-exclamation text-xs" aria-hidden="true"></i><span>Sin estado</span></span>';
    }
    if (valor === 'Activo') {
        return '<span class="ui-badge ui-badge-success"><i class="fa-solid fa-circle-check text-xs" aria-hidden="true"></i><span>Activo</span></span>';
    }
    if (valor === 'Inactivo') {
        return '<span class="ui-badge ui-badge-warn"><i class="fa-solid fa-circle-pause text-xs" aria-hidden="true"></i><span>Inactivo</span></span>';
    }
    return `<span class="ui-badge ui-badge-danger"><i class="fa-solid fa-circle-xmark text-xs" aria-hidden="true"></i><span>${escapeHTML(valor)}</span></span>`;
}

/**
 * Renderiza filas skeleton accesibles en un tbody mientras cargan datos reales.
 */
export function renderizarSkeletonTabla(tbodyEl, columnas = 6, filas = 5) {
    if (
        !tbodyEl ||
        typeof document === 'undefined' ||
        typeof tbodyEl.appendChild !== 'function' ||
        typeof document.createDocumentFragment !== 'function'
    ) {
        return;
    }
    tbodyEl.innerHTML = '';
    const fragment = document.createDocumentFragment();
    for (let i = 0; i < filas; i++) {
        const tr = document.createElement('tr');
        tr.className = 'border-b border-line';
        for (let c = 0; c < columnas; c++) {
            const td = document.createElement('td');
            td.className = 'px-5 py-4';
            const bar = document.createElement('div');
            const ancho = c === 0 ? 'w-40' : c === columnas - 1 ? 'w-16 ml-auto' : 'w-24';
            bar.className = `ui-skeleton h-4 ${ancho}`;
            td.appendChild(bar);
            tr.appendChild(td);
        }
        fragment.appendChild(tr);
    }
    tbodyEl.appendChild(fragment);
}

/**
 * Activa o desactiva el estado visual skeleton en las tarjetas KPI del tablero.
 */
export function setSkeletonKPIs(activo = false) {
    if (typeof document === 'undefined') return;
    const ids = ['kpi-total', 'kpi-activos', 'kpi-mes', 'kpi-alertas'];
    ids.forEach((id) => {
        const el = document.getElementById(id);
        if (!el || !el.classList) return;
        if (activo) {
            el.classList.add('ui-skeleton', 'text-transparent', 'select-none');
        } else {
            el.classList.remove('ui-skeleton', 'text-transparent', 'select-none');
        }
    });
}

/**
 * Muestra un mensaje de error accesible en línea debajo de un campo de formulario.
 */
export function mostrarErrorCampo(inputEl, mensaje) {
    if (!inputEl || typeof document === 'undefined') return;
    inputEl.classList?.add('ui-field-invalid');
    inputEl.setAttribute?.('aria-invalid', 'true');

    const parent = inputEl.closest?.('.field-group') || inputEl.parentElement;
    if (!parent) return;

    const existingId = `${inputEl.id || 'campo'}-error`;
    inputEl.setAttribute?.('aria-errormessage', existingId);
    let errEl = document.getElementById(existingId);
    if (!errEl) {
        errEl = document.createElement('p');
        errEl.id = existingId;
        errEl.className = 'ui-field-error';
        errEl.setAttribute('role', 'alert');
        parent.appendChild(errEl);
    }
    errEl.innerHTML = '';
    const icon = document.createElement('i');
    icon.className = 'fa-solid fa-circle-exclamation text-xs shrink-0';
    icon.setAttribute('aria-hidden', 'true');
    const span = document.createElement('span');
    span.textContent = mensaje;
    errEl.appendChild(icon);
    errEl.appendChild(span);
}

/**
 * Limpia los estados de error en línea dentro de un formulario o contenedor.
 */
export function limpiarErroresFormulario(formEl) {
    if (!formEl || typeof document === 'undefined') return;
    const invalidos = formEl.querySelectorAll?.('.ui-field-invalid') || [];
    invalidos.forEach((el) => {
        el.classList?.remove('ui-field-invalid');
        el.removeAttribute?.('aria-invalid');
        el.removeAttribute?.('aria-errormessage');
    });
    const mensajes = formEl.querySelectorAll?.('.ui-field-error') || [];
    mensajes.forEach((m) => m.remove());
}

/**
 * Sincroniza la visibilidad del botón limpiar (×) de un input de búsqueda.
 */
export function actualizarEstadoBotonLimpiar(inputId, btnId) {
    if (typeof document === 'undefined') return;
    const inputEl = document.getElementById(inputId);
    const btnEl = document.getElementById(btnId);
    if (!inputEl || !btnEl || !btnEl.classList) return;
    const tieneValor = String(inputEl.value || '').trim().length > 0;
    btnEl.classList.toggle('hidden', !tieneValor);
}
