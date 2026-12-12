/**
 * Utilidad reutilizable de paginación en memoria y renderizado seguro de controles en DOM.
 */

export const REGISTROS_POR_PAGINA_DEFAULT = 25;

/**
 * Calcula los metadatos y el subconjunto paginado de una lista.
 *
 * @param {Array} items
 * @param {number} paginaSolicitada
 * @param {number} porPagina
 * @returns {{ itemsPagina: Array, totalRegistros: number, totalPaginas: number, paginaActual: number, desdeIndice: number, hastaIndice: number, porPagina: number }}
 */
export function paginarLista(items = [], paginaSolicitada = 1, porPagina = REGISTROS_POR_PAGINA_DEFAULT) {
    const lista = Array.isArray(items) ? items : [];
    const tamano = Number.isInteger(porPagina) && porPagina > 0 ? porPagina : REGISTROS_POR_PAGINA_DEFAULT;
    const totalRegistros = lista.length;
    const totalPaginas = Math.max(1, Math.ceil(totalRegistros / tamano));
    const paginaNum = Number.isFinite(Number(paginaSolicitada)) ? Math.trunc(Number(paginaSolicitada)) : 1;
    const paginaActual = Math.min(Math.max(1, paginaNum), totalPaginas);

    if (totalRegistros === 0) {
        return {
            itemsPagina: [],
            totalRegistros: 0,
            totalPaginas: 1,
            paginaActual: 1,
            desdeIndice: 0,
            hastaIndice: 0,
            porPagina: tamano
        };
    }

    const inicio = (paginaActual - 1) * tamano;
    const fin = Math.min(inicio + tamano, totalRegistros);

    return {
        itemsPagina: lista.slice(inicio, fin),
        totalRegistros,
        totalPaginas,
        paginaActual,
        desdeIndice: inicio + 1,
        hastaIndice: fin,
        porPagina: tamano
    };
}

/**
 * Renderiza controles accesibles de paginación (sin inyección HTML ni inline handlers).
 *
 * @param {HTMLElement|null} containerEl
 * @param {Object} meta - Resultado de paginarLista()
 * @param {Function} onPageChange - Callback (nuevaPagina: number) => void
 */
export function renderizarControlesPaginacion(containerEl, meta, onPageChange) {
    if (!containerEl || typeof document === 'undefined') return;

    if (containerEl.dataset && containerEl.dataset.paginacionDelegado !== '1') {
        containerEl.dataset.paginacionDelegado = '1';
        containerEl.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-pagina]');
            if (!btn || btn.disabled) return;
            const nuevaPagina = parseInt(btn.getAttribute('data-pagina'), 10);
            if (Number.isFinite(nuevaPagina) && typeof containerEl._onPageChange === 'function') {
                containerEl._onPageChange(nuevaPagina);
                containerEl.tabIndex = -1;
                containerEl.focus?.({ preventScroll: true });
            }
        });
    }

    containerEl._onPageChange = onPageChange;
    containerEl.innerHTML = '';

    if (!meta || meta.totalRegistros <= meta.porPagina || meta.totalPaginas <= 1) {
        containerEl.classList.add('hidden');
        return;
    }

    containerEl.classList.remove('hidden');

    const info = document.createElement('span');
    info.className = 'text-xs font-medium text-muted tabular-nums';
    info.textContent = `Página ${meta.paginaActual} de ${meta.totalPaginas} (${meta.desdeIndice}–${meta.hastaIndice} de ${meta.totalRegistros})`;
    containerEl.appendChild(info);

    const nav = document.createElement('div');
    nav.setAttribute('role', 'navigation');
    nav.setAttribute('aria-label', 'Páginas de resultados');
    nav.className = 'flex flex-wrap items-center gap-1.5';

    const crearBoton = (texto, paginaDestino, deshabilitado, activo = false, ariaLabel = null) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.textContent = texto;
        btn.disabled = Boolean(deshabilitado);
        btn.setAttribute('data-pagina', String(paginaDestino));
        if (ariaLabel) btn.setAttribute('aria-label', ariaLabel);
        if (activo) btn.setAttribute('aria-current', 'page');

        if (activo) {
            btn.className = 'min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-semibold tabular-nums bg-brand-primary text-white border border-link cursor-default';
        } else if (deshabilitado) {
            btn.className = 'min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium tabular-nums bg-subtle text-muted border border-line cursor-not-allowed';
        } else {
            btn.className = 'min-h-[32px] px-2.5 py-1 rounded-lg text-xs font-medium tabular-nums bg-surface text-ink hover:bg-canvas hover:border-line border border-line cursor-pointer transition-colors';
        }
        return btn;
    };

    nav.appendChild(
        crearBoton('Anterior', meta.paginaActual - 1, meta.paginaActual <= 1, false, 'Página anterior')
    );

    const maxBotones = 5;
    let inicio = Math.max(1, meta.paginaActual - Math.floor(maxBotones / 2));
    let fin = Math.min(meta.totalPaginas, inicio + maxBotones - 1);
    if (fin - inicio + 1 < maxBotones) {
        inicio = Math.max(1, fin - maxBotones + 1);
    }

    for (let p = inicio; p <= fin; p++) {
        nav.appendChild(
            crearBoton(String(p), p, false, p === meta.paginaActual, `Ir a la página ${p}`)
        );
    }

    nav.appendChild(
        crearBoton('Siguiente', meta.paginaActual + 1, meta.paginaActual >= meta.totalPaginas, false, 'Página siguiente')
    );

    containerEl.appendChild(nav);
}
