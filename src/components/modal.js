/**
 * Controlador de Modales Genéricos, Trampa de Foco WCAG y Dirty Checking
 */
import { mostrarNotificacion } from './toast.js';

const estadosInicialesFormularios = {};
const focusPreviaModal = new Map();

const SELECTOR_ENFOCABLES = [
    'a[href]',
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
        (primerInput || enfocables[0]).focus?.();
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
    const modalActivo = MODALES_CERRABLES_POR_ORDEN
        .map(id => document.getElementById(id))
        .find(el => el && !el.classList.contains('hidden'));
    if (!modalActivo) return false;

    const enfocables = Array.from(modalActivo.querySelectorAll?.(SELECTOR_ENFOCABLES) || []).filter(
        el => el.offsetParent !== null
    );
    if (enfocables.length === 0) return false;

    const primero = enfocables[0];
    const ultimo = enfocables[enfocables.length - 1];

    if (e.shiftKey) {
        if (document.activeElement === primero || !modalActivo.contains(document.activeElement)) {
            e.preventDefault();
            ultimo.focus();
            return true;
        }
    } else if (document.activeElement === ultimo || !modalActivo.contains(document.activeElement)) {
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
            if (id === 'modal-config-db' && typeof window !== 'undefined' && typeof window.cerrarModalConfigDB === 'function') {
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
                    btnClassConfirmar: 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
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
                    btnClassConfirmar: 'bg-[#DC2626] hover:bg-[#B91C1C] text-white'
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
