/**
 * Controlador de Modales Genéricos, Trampa de Foco WCAG y Dirty Checking
 */
import { mostrarNotificacion } from './toast.js';

const estadosInicialesFormularios = {};
const focusPreviaModal = new Map();

const SELECTOR_ENFOCABLES = [
    'a[href]',
    'summary',
    'button:not([disabled])',
    'input:not([disabled]):not([type="hidden"])',
    'select:not([disabled])',
    'textarea:not([disabled])',
    '[tabindex]:not([tabindex="-1"])'
].join(', ');

const MODALES_CERRABLES_POR_ORDEN = [
    'modal-config-db',
    'modal-detalle-auditoria',
    'modal-cambiar-password',
    'modal-cambiar-rol',
    'modal-usuario',
    'modal-recordatorio-donacion',
    'modal-importar-donaciones',
    'modal-donacion',
    'modal-donante',
    'modal-detalle-donante'
];

export function limpiarEstadoModales() {
    focusPreviaModal.clear();
    for (const id of Object.keys(estadosInicialesFormularios)) limpiarEstadoFormulario(id);
}

export function capturarEstadoInicialFormulario(formId) {
    if (typeof document === 'undefined') return;
    const form = document.getElementById(formId);
    if (!form) return;
    const datos = {};
    const elementos = form.querySelectorAll?.('input, select, textarea') || [];
    elementos.forEach(el => {
        const clave = el.id || el.name;
        if (!clave) return;
        if (el.type === 'checkbox' || el.type === 'radio') {
            datos[clave] = el.checked;
        } else {
            datos[clave] = el.value ?? '';
        }
    });
    estadosInicialesFormularios[formId] = JSON.stringify(datos);

    const modalPadre = form.closest?.('[id^="modal-"]');
    if (modalPadre?.id) {
        registrarFocoAperturaModal(modalPadre.id);
    }
}

export function formularioTieneCambiosSinGuardar(formId) {
    if (typeof document === 'undefined') return false;
    const form = document.getElementById(formId);
    if (!form || !estadosInicialesFormularios[formId]) return false;
    const datosActuales = {};
    const elementos = form.querySelectorAll?.('input, select, textarea') || [];
    elementos.forEach(el => {
        const clave = el.id || el.name;
        if (!clave) return;
        if (el.type === 'checkbox' || el.type === 'radio') {
            datosActuales[clave] = el.checked;
        } else {
            datosActuales[clave] = el.value ?? '';
        }
    });
    return JSON.stringify(datosActuales) !== estadosInicialesFormularios[formId];
}

export function limpiarEstadoFormulario(formId) {
    if (formId && estadosInicialesFormularios[formId]) {
        delete estadosInicialesFormularios[formId];
    }
}

export function registrarFocoAperturaModal(modalId) {
    if (typeof document === 'undefined' || !modalId) return;
    if (!focusPreviaModal.has(modalId) && document.activeElement && document.activeElement !== document.body) {
        focusPreviaModal.set(modalId, document.activeElement);
    }
    const modal = document.getElementById(modalId);
    if (!modal) return;
    const enfocables = Array.from(modal.querySelectorAll?.(SELECTOR_ENFOCABLES) || []).filter(
        el => el.offsetParent !== null
    );
    if (enfocables.length > 0 && !modal.contains(document.activeElement)) {
        const primerInput = enfocables.find(el => ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName));
        const tituloFicha = modalId === 'modal-detalle-donante' && document.getElementById('detalle-nombre');
        (tituloFicha || primerInput || enfocables[0]).focus?.();
    }
}

export function abrirModal(modalId) {
    if (typeof document === 'undefined') return;
    const modal = document.getElementById(modalId);
    if (modal) {
        if (document.activeElement && document.activeElement !== document.body) {
            focusPreviaModal.set(modalId, document.activeElement);
        }
        modal.classList.remove('hidden');
        registrarFocoAperturaModal(modalId);
    }
}

export function manejarFocusTrapModal(e) {
    if (typeof document === 'undefined' || e.key !== 'Tab') return false;
    const modalActivo = document.querySelector?.('dialog[open]') ||
        document.querySelector?.('#tutorial-system-root [role="dialog"]') ||
        ['modal-config-db', 'pantalla-error-conexion', 'modal-notificacion', 'modal-resumen-inicio',
            'modal-reporte-errores', ...MODALES_CERRABLES_POR_ORDEN, 'sidebar']
            .map(id => document.getElementById(id))
            .find(el => el && !el.classList.contains('hidden') &&
                (el.id !== 'sidebar' || el.classList.contains('translate-x-0')));
    if (!modalActivo) return false;

    const enfocables = Array.from(modalActivo.querySelectorAll?.(SELECTOR_ENFOCABLES) || []).filter(
        el => el.offsetParent !== null
    );
    if (enfocables.length === 0) return false;

    const primero = enfocables[0];
    const ultimo = enfocables[enfocables.length - 1];

    if (e.shiftKey) {
        if (document.activeElement === primero || !enfocables.includes(document.activeElement)) {
            e.preventDefault();
            ultimo.focus();
            return true;
        }
    } else if (document.activeElement === ultimo || !enfocables.includes(document.activeElement)) {
        e.preventDefault();
        primero.focus();
        return true;
    }
    return false;
}

export function cerrarModalActivoPorEscape() {
    if (typeof document === 'undefined') return false;
    for (const id of MODALES_CERRABLES_POR_ORDEN) {
        const el = document.getElementById(id);
        if (el && !el.classList.contains('hidden')) {
            if (id === 'modal-importar-donaciones') {
                document.getElementById('btn-cancelar-importacion-donaciones')?.click();
            } else if (id === 'modal-config-db' && typeof window !== 'undefined' && typeof window.cerrarModalConfigDB === 'function') {
                window.cerrarModalConfigDB();
            } else {
                cerrarModal(id);
            }
            return true;
        }
    }
    return false;
}

export function cerrarModal(modalId, forzar = false) {
    if (!forzar) {
        if (modalId === 'modal-donante' && formularioTieneCambiosSinGuardar('form-donante')) {
            mostrarNotificacion(
                'alerta',
                'Cambios sin guardar',
                'Tienes cambios sin guardar. ¿Seguro que deseas salir?',
                () => {
                    limpiarEstadoFormulario('form-donante');
                    cerrarModal('modal-donante', true);
                },
                {
                    labelConfirmar: 'Descartar cambios',
                    labelCancelar: 'Continuar editando',
                    btnClassConfirmar: 'bg-red-700 hover:bg-red-800 text-white'
                }
            );
            return;
        }
        if (modalId === 'modal-donacion' && formularioTieneCambiosSinGuardar('form-donacion')) {
            mostrarNotificacion(
                'alerta',
                'Cambios sin guardar',
                'Tienes cambios sin guardar. ¿Seguro que deseas salir?',
                () => {
                    limpiarEstadoFormulario('form-donacion');
                    cerrarModal('modal-donacion', true);
                },
                {
                    labelConfirmar: 'Descartar cambios',
                    labelCancelar: 'Continuar editando',
                    btnClassConfirmar: 'bg-red-700 hover:bg-red-800 text-white'
                }
            );
            return;
        }
    }

    if (modalId === 'modal-donante') limpiarEstadoFormulario('form-donante');
    if (modalId === 'modal-donacion') limpiarEstadoFormulario('form-donacion');

    if (typeof document === 'undefined') return;
    const modal = document.getElementById(modalId);
    if (modal) modal.classList.add('hidden');

    const previo = focusPreviaModal.get(modalId);
    focusPreviaModal.delete(modalId);
    if (previo && typeof previo.focus === 'function' && document.contains(previo)) {
        previo.focus();
    }
}

// Algunos diálogos se crean bajo demanda y otros se vuelven a llenar en cada apertura.
// Observar solo su visibilidad, sin volver a enfocar durante la edición o el filtrado.
export function observarDialogos() {
    if (typeof MutationObserver === 'undefined' || !document.body) return;
    const activos = new Map();
    const selector = '[role="dialog"], [role="alertdialog"]';
    const actualizar = modal => {
        if (modal.classList.contains('hidden')) {
            const origen = activos.get(modal);
            activos.delete(modal);
            if (origen?.isConnected && (document.activeElement === document.body || modal.contains(document.activeElement))) {
                origen.focus({ preventScroll: true });
            }
        } else if (!activos.has(modal)) {
            const previo = document.activeElement;
            activos.set(modal, previo);
            if (modal.contains(previo)) return;
            const control = modal.querySelector('button:not(:disabled), input:not([type=hidden]):not(:disabled)');
            control?.focus({ preventScroll: true });
        }
    };
    const observar = modal => {
        new MutationObserver(() => actualizar(modal)).observe(modal, { attributes: true, attributeFilter: ['class'] });
        actualizar(modal);
    };
    document.querySelectorAll('body > [aria-modal=true]').forEach(observar);
    new MutationObserver(cambios => {
        for (const cambio of cambios) {
            for (const nodo of cambio.addedNodes) if (nodo.matches?.(selector)) observar(nodo);
            for (const nodo of cambio.removedNodes) activos.delete(nodo);
        }
    }).observe(document.body, { childList: true });
}
