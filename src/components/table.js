/**
 * Componente y utilidades para Tablas Interactivas
 */
import { renderizarEstadoVacioTabla } from './loading.js';

export { renderizarEstadoVacioTabla };

/**
 * Filtra una lista de objetos por un término de búsqueda en campos especificados.
 */
export function filtrarColeccion(lista, termino, campos = []) {
    if (!Array.isArray(lista)) return [];
    const term = (termino || '').trim().toLowerCase();
    if (!term) return lista;

    return lista.filter(item => {
        if (!item) return false;
        return campos.some(campo => {
            const val = item[campo];
            if (val === null || val === undefined) return false;
            return String(val).toLowerCase().includes(term);
        });
    });
}

/** Usar los encabezados existentes para rotular la misma fila al apilarla en móvil. */
export function rotularFila(fila, cuerpo) {
    const cabeceras = cuerpo.closest?.('table')?.tHead?.rows[0]?.cells;
    if (!cabeceras || !fila.cells) return;
    Array.from(fila.cells).forEach((celda, i) => {
        const etiqueta = document.createElement('span');
        etiqueta.className = 'cell-label';
        etiqueta.setAttribute('aria-hidden', 'true');
        etiqueta.textContent = cabeceras[i]?.textContent.trim() || '';
        celda.prepend(etiqueta);
    });
}
