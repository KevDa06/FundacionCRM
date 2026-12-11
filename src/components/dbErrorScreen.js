/**
 * Componente Manejador de Error de Inicialización y Estado de Conexión de Supabase
 * Bloquea la interfaz cuando Supabase no responde o no está configurado en producción (fail-closed).
 * En producción jamás ofrece respaldo a modo Mock ni sobrescritura de credenciales por navegador.
 */
import { escapeHTML } from '../utils/formatters.js';
import { esModoProduccion, esModoMockPermitido } from '../services/supabase.js';

/**
 * Muestra una pantalla crítica y bloqueante de error de conexión con la base de datos.
 * Impide cualquier interacción con el sistema para proteger la integridad de los datos.
 */
export function mostrarErrorConexionDB({
    titulo = 'Error de Conexión: No se pudo conectar con el servidor de base de datos.',
    mensaje = 'No fue posible establecer conexión con el servidor de base de datos en entorno de producción.',
    detalle = null,
    onReintentar = null
} = {}) {
    let overlay = document.getElementById('pantalla-error-conexion');

    if (!overlay) {
        overlay = document.createElement('div');
        overlay.id = 'pantalla-error-conexion';
        overlay.className = 'fixed inset-0 z-[99999] bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4 sm:p-6 overflow-y-auto animate-fade-in';
        document.body.appendChild(overlay);
    }

    const enProd = esModoProduccion();
    const mockPermitido = !enProd && esModoMockPermitido();

    overlay.innerHTML = `
        <div class="bg-white rounded-3xl shadow-2xl max-w-lg w-full p-6 sm:p-8 text-center border border-rose-100 relative">
            <div class="w-16 h-16 mx-auto rounded-2xl bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center mb-5 shadow-sm">
                <i class="fa-solid fa-triangle-exclamation text-3xl"></i>
            </div>

            <h2 class="text-xl sm:text-2xl font-extrabold text-slate-900 mb-3 tracking-tight leading-snug">
                ${escapeHTML(titulo)}
            </h2>

            <p class="text-xs sm:text-sm text-slate-600 mb-5 leading-relaxed">
                ${escapeHTML(mensaje)}
            </p>

            <div class="bg-amber-50 border border-amber-200/80 rounded-2xl p-4 mb-5 text-left flex items-start space-x-3">
                <i class="fa-solid fa-shield-halved text-amber-600 mt-0.5 shrink-0 text-sm"></i>
                <div class="text-xs text-amber-900 leading-relaxed">
                    <strong class="font-bold block mb-0.5">Protección de Datos Activa (Fail-Closed)</strong>
                    ${enProd
                        ? 'En producción no se permite el respaldo local (Mock) ni la modificación de credenciales desde el navegador. Verifica las variables de entorno del despliegue.'
                        : 'El acceso al CRM permanece bloqueado hasta restablecer una conexión válida.'}
                </div>
            </div>

            ${detalle ? `
            <div class="bg-slate-50 border border-slate-200 rounded-xl p-3 mb-6 text-left">
                <span class="text-[10px] font-bold uppercase tracking-wider text-slate-400 block mb-1">Detalle Técnico</span>
                <code class="text-xs text-slate-700 font-mono break-all whitespace-pre-wrap block leading-relaxed">${escapeHTML(detalle)}</code>
            </div>
            ` : ''}

            <div class="space-y-3">
                <button type="button" id="btn-reintentar-conexion-db" class="w-full py-3.5 px-4 bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm rounded-xl transition-all shadow-md shadow-rose-600/25 flex items-center justify-center cursor-pointer">
                    <i class="fa-solid fa-rotate mr-2"></i> Reintentar Conexión
                </button>
                ${mockPermitido ? `
                <button type="button" id="btn-fallback-mock-db" class="w-full py-3 px-4 bg-[#FCD116] hover:bg-[#E5BC05] text-[#002347] font-bold text-xs rounded-xl transition-all shadow-xs flex items-center justify-center cursor-pointer">
                    <i class="fa-solid fa-laptop mr-2"></i> Continuar con Base de Datos Local (Solo Desarrollo)
                </button>
                <button type="button" id="btn-abrir-config-db-error" class="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-xs rounded-xl transition-all flex items-center justify-center cursor-pointer">
                    <i class="fa-solid fa-gear mr-2"></i> Configurar Credenciales de Desarrollo
                </button>
                ` : ''}
            </div>
        </div>
    `;

    overlay.classList.remove('hidden');

    const btnReintentar = document.getElementById('btn-reintentar-conexion-db');
    if (btnReintentar) {
        btnReintentar.addEventListener('click', () => {
            if (typeof onReintentar === 'function') {
                onReintentar();
            } else {
                window.location.reload();
            }
        });
    }

    const btnMock = document.getElementById('btn-fallback-mock-db');
    if (btnMock && mockPermitido) {
        btnMock.addEventListener('click', () => {
            if (typeof window.activarModoLocalMockDesdeUI === 'function') {
                window.activarModoLocalMockDesdeUI();
            }
        });
    }

    const btnConfig = document.getElementById('btn-abrir-config-db-error');
    if (btnConfig && mockPermitido) {
        btnConfig.addEventListener('click', () => {
            if (typeof window.abrirModalConfigDB === 'function') {
                window.abrirModalConfigDB();
            }
        });
    }

    const lockScreen = document.getElementById('lock-screen');
    if (lockScreen) {
        const inputs = lockScreen.querySelectorAll('input, button');
        inputs.forEach(el => el.setAttribute('disabled', 'true'));
    }
}

/**
 * Oculta la pantalla crítica de error de conexión.
 */
export function ocultarErrorConexionDB() {
    const overlay = document.getElementById('pantalla-error-conexion');
    if (overlay) {
        overlay.classList.add('hidden');
    }
    const lockScreen = document.getElementById('lock-screen');
    if (lockScreen) {
        const inputs = lockScreen.querySelectorAll('input, button');
        inputs.forEach(el => el.removeAttribute('disabled'));
    }
}

/**
 * Actualiza los indicadores visuales en la interfaz según el modo activo (Mock vs Real).
 */
export function actualizarIndicadorMockUI(isMockActive) {
    if (typeof document === 'undefined') return;
    const headerMockBadge = document.getElementById('badge-modo-mock');
    const lockMockBadge = document.getElementById('lockscreen-modo-mock');
    const sidebarMockBadge = document.getElementById('sidebar-modo-mock');
    const statusDb = document.getElementById('status-db');

    if (isMockActive) {
        if (headerMockBadge) {
            headerMockBadge.classList.remove('hidden');
            headerMockBadge.classList.add('flex');
        }
        if (lockMockBadge) {
            lockMockBadge.classList.remove('hidden');
        }
        if (sidebarMockBadge) {
            sidebarMockBadge.classList.remove('hidden');
        }
        if (statusDb) {
            statusDb.innerText = 'Modo local (Demo)';
            statusDb.className = 'text-xs font-semibold text-[#422006]';
            if (statusDb.previousElementSibling) {
                statusDb.previousElementSibling.className = 'w-2 h-2 rounded-full bg-[#EAB308] shrink-0';
            }
            if (statusDb.parentElement) {
                statusDb.parentElement.className = 'flex items-center gap-2 bg-[#FEFCE8] hover:bg-[#FEF9C3] px-3 py-1.5 rounded-lg border border-[#FDE047] transition-colors cursor-pointer';
            }
        }
    } else {
        if (headerMockBadge) {
            headerMockBadge.classList.add('hidden');
            headerMockBadge.classList.remove('flex');
        }
        if (lockMockBadge) {
            lockMockBadge.classList.add('hidden');
        }
        if (sidebarMockBadge) {
            sidebarMockBadge.classList.add('hidden');
        }
        if (statusDb) {
            statusDb.innerText = 'Sistema en línea';
            statusDb.className = 'text-xs font-semibold text-[#15803D]';
            if (statusDb.previousElementSibling) {
                statusDb.previousElementSibling.className = 'w-2 h-2 rounded-full bg-[#16A34A] shrink-0';
            }
            if (statusDb.parentElement) {
                statusDb.parentElement.className = 'flex items-center gap-2 bg-slate-50 hover:bg-slate-100 px-3 py-1.5 rounded-lg border border-slate-200 transition-colors cursor-pointer';
            }
        }
    }
}
