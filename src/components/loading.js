/**
 * Componente de Estados de Carga e Indicadores de Sincronización
 */
import { isSupabaseConfigured } from '../services/supabase.js';

export function actualizarEstadoDB(texto = null, tipo = 'auto') {
    const statusEl = document.getElementById('status-db');
    if (!statusEl) return;

    if (tipo === 'sincronizando') {
        statusEl.innerText = texto || 'Sincronizando...';
        statusEl.className = 'text-xs font-medium text-slate-600';
        if (statusEl.previousElementSibling) {
            statusEl.previousElementSibling.className = 'w-2 h-2 rounded-full bg-[#2563EB] shrink-0';
        }
        return;
    }

    if (!isSupabaseConfigured) {
        statusEl.innerText = texto || 'Modo Local (Demo)';
        statusEl.className = 'text-xs font-semibold text-[#003B73]';
        if (statusEl.previousElementSibling) {
            statusEl.previousElementSibling.className = 'w-2 h-2 rounded-full bg-[#2563EB] shrink-0';
        }
    } else {
        statusEl.innerText = texto || 'Sistema en línea';
        statusEl.className = 'text-xs font-semibold text-[#15803D]';
        if (statusEl.previousElementSibling) {
            statusEl.previousElementSibling.className = 'w-2 h-2 rounded-full bg-[#16A34A] shrink-0';
        }
    }
}

export function renderizarEstadoVacioTabla(colSpan, icono = 'fa-inbox', titulo = 'Sin registros', subtitulo = 'No hay información para mostrar con los filtros aplicados.') {
    return `<tr>
        <td colspan="${colSpan}" class="px-6 py-12 text-center">
            <div class="flex flex-col items-center justify-center max-w-sm mx-auto">
                <div class="w-11 h-11 rounded-xl bg-slate-100 text-slate-400 flex items-center justify-center mb-3 border border-slate-200">
                    <i class="fa-solid ${icono} text-lg" aria-hidden="true"></i>
                </div>
                <p class="font-semibold text-slate-800 text-sm mb-1">${titulo}</p>
                <p class="text-xs text-slate-500 leading-relaxed">${subtitulo}</p>
            </div>
        </td>
    </tr>`;
}
