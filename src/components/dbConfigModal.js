/**
 * Componente Modal de Configuración y Diagnóstico de Base de Datos
 * En desarrollo permite alternar entre Base de Datos Local (Mock) y Supabase con credenciales de prueba.
 * En producción funciona en modo estrictamente de solo lectura (sin overrides ni activación Mock).
 */
import {
    obtenerEstadoConexionActual,
    guardarCredencialesSupabase,
    activarModoLocalMock,
    esModoProduccion,
    esModoMockPermitido
} from '../services/supabase.js';
import { getUsuarioActual, tienePermiso } from '../utils/permissions.js';
import { escapeHTML } from '../utils/formatters.js';
import { mostrarNotificacion } from './toast.js';

export const CLAVES_MOCK_LOCALSTORAGE = [
    'fundacion_db_donantes',
    'fundacion_db_donaciones',
    'fundacion_db_recordatorios_donacion',
    'fundacion_db_destinaciones',
    'fundacion_db_profiles',
    'fundacion_db_auditoria_operaciones',
    'fundacion_mock_session'
];

function puedeConfigurarDB() {
    if (esModoProduccion()) return false;
    const usuario = getUsuarioActual();
    if (!usuario) return true; // Permitido en desarrollo antes de autenticar
    return tienePermiso('configurar_db');
}

export function abrirModalConfigDB() {
    let modal = document.getElementById('modal-config-db');

    if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modal-config-db';
        modal.className = 'fixed inset-0 z-[270] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4 animate-fade-in';
        document.body.appendChild(modal);
    }

    const estado = obtenerEstadoConexionActual();
    const enProd = esModoProduccion();
    const puedeEditarDB = puedeConfigurarDB();
    const mockPermitido = esModoMockPermitido();

    modal.innerHTML = `
        <div class="bg-white rounded-3xl shadow-2xl max-w-md w-full p-6 sm:p-8 border border-slate-100 relative">
            <div class="flex items-center justify-between pb-4 border-b border-slate-100 mb-5">
                <div class="flex items-center space-x-3">
                    <div class="w-10 h-10 rounded-xl ${estado.isMock ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'} flex items-center justify-center text-lg">
                        <i class="fa-solid fa-database"></i>
                    </div>
                    <div>
                        <h3 class="text-base font-bold text-slate-900">${puedeEditarDB ? 'Configuración de Base de Datos' : 'Estado de Base de Datos'}</h3>
                        <p class="text-xs text-slate-500">Estado de conexión y almacenamiento</p>
                    </div>
                </div>
                <button type="button" id="btn-cerrar-modal-config-db" class="text-slate-400 hover:text-slate-600 p-2 -mr-2 rounded-xl transition-colors" aria-label="Cerrar">
                    <i class="fa-solid fa-times text-base"></i>
                </button>
            </div>

            <!-- Tarjeta de Estado Actual -->
            <div class="p-4 rounded-2xl ${estado.isMock ? 'bg-amber-50 border border-amber-200 text-amber-900' : 'bg-emerald-50 border border-emerald-200 text-emerald-900'} ${puedeEditarDB ? 'mb-5' : ''}">
                <div class="flex items-center space-x-2 font-bold text-xs mb-1">
                    <span class="w-2.5 h-2.5 rounded-full ${estado.isMock ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'}"></span>
                    <span>${estado.isMock ? 'Base de Datos Local (Modo Mock Activo)' : 'Conectado a Supabase en la Nube'}</span>
                </div>
                <p class="text-[11px] leading-relaxed opacity-90">
                    ${estado.isMock
                        ? 'El sistema opera en entorno de desarrollo local con persistencia en el navegador.'
                        : (puedeEditarDB && !enProd
                            ? `Sincronizando registros en la nube con Supabase URL: <code>${escapeHTML(estado.url || '')}</code>`
                            : 'Sincronizando registros en la nube con la base de datos institucional configurada por entorno.')}
                </p>
            </div>

            ${puedeEditarDB ? `
            <!-- Formulario para Conectar Proyecto Supabase Real (Solo Desarrollo) -->
            <form id="form-config-db" class="space-y-4">
                <div>
                    <label for="config-db-url" class="block text-xs font-bold text-slate-700 mb-1">URL DE PROYECTO SUPABASE</label>
                    <input type="url" id="config-db-url" class="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="https://tu-id-proyecto.supabase.co" value="${estado.isMock ? '' : escapeHTML(estado.url || '')}">
                    <p class="text-[10px] text-slate-400 mt-1">Formato: https://[id-proyecto].supabase.co</p>
                </div>

                <div>
                    <label for="config-db-key" class="block text-xs font-bold text-slate-700 mb-1">ANON KEY DE SUPABASE</label>
                    <input type="password" id="config-db-key" class="w-full px-3.5 py-2.5 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500" placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9...">
                    <p class="text-[10px] text-slate-400 mt-1">Token público anónimo (nunca uses claves service_role ni secretas)</p>
                </div>

                <div class="pt-2 space-y-2">
                    <button type="submit" id="btn-guardar-config-db" class="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-xs transition-colors flex items-center justify-center">
                        <i class="fa-solid fa-cloud-arrow-up mr-2"></i> Conectar a Supabase en la Nube
                    </button>

                    ${!estado.isMock && mockPermitido ? `
                    <button type="button" id="btn-activar-mock-db" class="w-full py-2.5 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-xs rounded-xl transition-colors flex items-center justify-center">
                        <i class="fa-solid fa-laptop mr-2"></i> Cambiar a Base de Datos Local (Modo Mock)
                    </button>
                    ` : ''}

                    ${estado.isMock && mockPermitido ? `
                    <button type="button" id="btn-reset-mock-db" class="w-full py-2 px-4 bg-slate-50 hover:bg-slate-100 text-slate-600 font-semibold text-xs rounded-xl border border-slate-200 transition-colors flex items-center justify-center">
                        <i class="fa-solid fa-rotate-left mr-2"></i> Restablecer Datos de Ejemplo Iniciales
                    </button>
                    ` : ''}
                </div>
            </form>
            ` : `
            <p class="text-xs text-slate-500 mt-4 text-center">${enProd
                ? 'La configuración de conexión en producción está bloqueada por seguridad y se gestiona mediante variables de entorno del servidor.'
                : 'Solo los administradores pueden modificar las credenciales de conexión o restablecer la base de datos.'}</p>
            `}
        </div>
    `;

    const btnCerrar = document.getElementById('btn-cerrar-modal-config-db');
    if (btnCerrar) btnCerrar.addEventListener('click', cerrarModalConfigDB);

    const formConfig = document.getElementById('form-config-db');
    if (formConfig) {
        formConfig.addEventListener('submit', (e) => {
            e.preventDefault();
            guardarConfiguracionSupabaseDesdeUI();
        });
    }

    const btnActivarMock = document.getElementById('btn-activar-mock-db');
    if (btnActivarMock) btnActivarMock.addEventListener('click', activarModoLocalMockDesdeUI);

    const btnResetMock = document.getElementById('btn-reset-mock-db');
    if (btnResetMock) btnResetMock.addEventListener('click', restablecerDatosLocalesDesdeUI);

    modal.classList.remove('hidden');
}

export function cerrarModalConfigDB() {
    const modal = document.getElementById('modal-config-db');
    if (modal) {
        modal.classList.add('hidden');
    }
}

export async function guardarConfiguracionSupabaseDesdeUI() {
    if (!puedeConfigurarDB()) {
        return mostrarNotificacion('peligro', 'Acceso Restringido', 'La modificación de credenciales no está permitida en este entorno.');
    }
    const inputUrl = document.getElementById('config-db-url');
    const inputKey = document.getElementById('config-db-key');
    const btnSubmit = document.getElementById('btn-guardar-config-db');

    const url = inputUrl ? inputUrl.value.trim() : '';
    const key = inputKey ? inputKey.value.trim() : '';

    if (!url || !key) {
        return mostrarNotificacion('alerta', 'Campos Requeridos', 'Por favor ingresa tanto la URL como la Anon Key de tu proyecto Supabase.');
    }

    if (btnSubmit) {
        btnSubmit.disabled = true;
        btnSubmit.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin mr-2"></i> Validando conexión...';
    }

    try {
        await guardarCredencialesSupabase(url, key);
    } catch (err) {
        mostrarNotificacion('peligro', 'Error de Credenciales', err?.message || 'No se pudo conectar con el proyecto de Supabase indicado.');
        if (btnSubmit) {
            btnSubmit.disabled = false;
            btnSubmit.innerHTML = '<i class="fa-solid fa-cloud-arrow-up mr-2"></i> Conectar a Supabase en la Nube';
        }
    }
}

export function activarModoLocalMockDesdeUI() {
    if (!puedeConfigurarDB() || !esModoMockPermitido()) {
        return mostrarNotificacion('peligro', 'Acceso Restringido', 'El modo Mock está deshabilitado en este entorno.');
    }
    try {
        activarModoLocalMock();
    } catch (err) {
        mostrarNotificacion('peligro', 'No Permitido', err?.message || 'No se pudo activar el modo Mock.');
    }
}

export function restablecerDatosLocalesDesdeUI() {
    if (!puedeConfigurarDB() || !esModoMockPermitido()) {
        return mostrarNotificacion('peligro', 'Acceso Restringido', 'Solo permitido en entorno de desarrollo con modo Mock.');
    }
    try {
        CLAVES_MOCK_LOCALSTORAGE.forEach((clave) => {
            localStorage.removeItem(clave);
        });
        window.location.reload();
    } catch (_e) {
        window.location.reload();
    }
}

if (typeof window !== 'undefined') {
    window.abrirModalConfigDB = abrirModalConfigDB;
    window.cerrarModalConfigDB = cerrarModalConfigDB;
    window.guardarConfiguracionSupabaseDesdeUI = guardarConfiguracionSupabaseDesdeUI;
    window.activarModoLocalMockDesdeUI = activarModoLocalMockDesdeUI;
    window.restablecerDatosLocalesDesdeUI = restablecerDatosLocalesDesdeUI;
}
