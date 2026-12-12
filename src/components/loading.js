/**
 * Componente de Estados de Carga e Indicadores de Sincronización
 */
import { isSupabaseConfigured } from '../services/supabase.js';

export function actualizarEstadoDB(texto = null, tipo = 'auto') {
    const statusEl = document.getElementById('status-db');
    if (!statusEl) return;

    if (tipo === 'sincronizando') {
        statusEl.innerText = texto || 'Sincronizando...';
        statusEl.className = 'text-xs font-medium text-muted';
        if (statusEl.previousElementSibling) {
            statusEl.previousElementSibling.className = 'w-2 h-2 rounded-full bg-brand-accent shrink-0';
        }
        return;
    }

    if (!isSupabaseConfigured) {
        statusEl.innerText = texto || 'Modo Local (Demo)';
        statusEl.className = 'text-xs font-semibold text-link';
        if (statusEl.previousElementSibling) {
            statusEl.previousElementSibling.className = 'w-2 h-2 rounded-full bg-brand-accent shrink-0';
        }
    } else {
        statusEl.innerText = texto || 'Sistema en línea';
        statusEl.className = 'text-xs font-semibold text-success';
        if (statusEl.previousElementSibling) {
            statusEl.previousElementSibling.className = 'w-2 h-2 rounded-full bg-emerald-700 shrink-0';
        }
    }
}

export function renderizarEstadoVacioTabla(colSpan, icono = 'fa-inbox', titulo = 'Sin registros', subtitulo = 'No hay información para mostrar con los filtros aplicados.') {
    return `<tr>
        <td colspan="${colSpan}" class="px-6 py-12 text-center">
            <div class="flex flex-col items-center justify-center max-w-sm mx-auto">
                <div class="w-11 h-11 rounded-xl bg-subtle text-muted flex items-center justify-center mb-3 border border-line">
                    <i class="fa-solid ${icono} text-lg" aria-hidden="true"></i>
                </div>
                <p class="font-semibold text-ink text-sm mb-1">${titulo}</p>
                <p class="text-xs text-muted leading-relaxed">${subtitulo}</p>
            </div>
        </td>
    </tr>`;
}
