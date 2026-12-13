/**
 * Controlador de Navegación y Enrutamiento (FundaciónCRM)
 * Gestiona el intercambio de vistas, pestañas, subpestañas y estado del menú lateral (drawer móvil y colapso en escritorio).
 */
import { montarInformes } from '../modules/exportacion/informes.js';
import { store } from '../state/store.js';
import { STORAGE_KEYS, TITULOS_VISTAS, VISTAS } from '../config/constants.js';
import { verificarAcceso } from '../services/vigilanciaSesion.js';
import { tienePermiso } from '../services/auth.js';
import { mostrarNotificacion } from '../components/toast.js';

// Módulos para renderizado bajo demanda
import { renderizarTablaDonantes } from '../modules/donantes/index.js';
import { renderizarTablaDonaciones } from '../modules/donaciones/index.js';
import { renderizarModuloSeguimiento } from '../modules/seguimiento/index.js';
import { renderizarModuloCumpleanos } from '../modules/cumpleanos/index.js';
import { cambiarSubTabAlertas } from '../modules/retencion/index.js';
import { renderizarDestinaciones } from '../modules/destinaciones/index.js';
import { cargarYRenderizarUsuarios } from '../modules/usuarios/index.js';
import { cargarYRenderizarAuditoria } from '../modules/auditoria/index.js';

const SIDEBAR_COLLAPSE_KEY = 'crm_sidebar_collapsed';

let currentView = VISTAS.DASHBOARD;
let subTabAlertasActiva = 'alertas';

export function getCurrentView() {
    return currentView;
}

export function setCurrentView(vista) {
    currentView = vista;
}

export function getSubTabAlertasActiva() {
    return subTabAlertasActiva;
}

export function setSubTabAlertasActiva(subtab) {
    subTabAlertasActiva = subtab;
}

/**
 * Abre o cierra el menú lateral en móviles / tabletas (drawer responsivo).
 */
export function toggleSidebar(forzarEstado = null) {
    if (typeof document === 'undefined') return;
    const sidebar = document.getElementById('sidebar');
    const overlay = document.getElementById('sidebar-overlay');
    if (!sidebar) return;

    const estaAbierto = !sidebar.classList.contains('-translate-x-full');
    const abrir = forzarEstado !== null ? forzarEstado : !estaAbierto;

    const trigger = document.getElementById('btn-menu-sidebar');
    const app = document.getElementById('application');
    trigger?.setAttribute('aria-expanded', String(abrir));
    if (app) app.inert = abrir;
    if (abrir) {
        sidebar.classList.remove('-translate-x-full');
        sidebar.classList.add('translate-x-0');
        if (overlay) overlay.classList.remove('hidden');
        sidebar.querySelector('[aria-current], #sidebar-nav button')?.focus();
    } else {
        sidebar.classList.add('-translate-x-full');
        sidebar.classList.remove('translate-x-0');
        if (overlay) overlay.classList.add('hidden');
        if (estaAbierto) trigger?.focus();
    }
}

/**
 * Colapsa o expande el menú lateral persistente en escritorio (lg+).
 */
export function toggleSidebarCollapse(forzarColapsado = null) {
    if (typeof document === 'undefined') return;
    const sidebar = document.getElementById('sidebar');
    const btnCollapse = document.getElementById('btn-collapse-sidebar');
    if (!sidebar) return;

    const actualmenteColapsado = sidebar.classList.contains('sidebar-collapsed');
    const colapsar = forzarColapsado !== null ? Boolean(forzarColapsado) : !actualmenteColapsado;

    sidebar.classList.toggle('sidebar-collapsed', colapsar);
    if (btnCollapse) {
        btnCollapse.setAttribute('aria-expanded', colapsar ? 'false' : 'true');
        btnCollapse.setAttribute('title', colapsar ? 'Expandir menú lateral' : 'Contraer menú lateral');
    }

    try {
        localStorage.setItem(SIDEBAR_COLLAPSE_KEY, colapsar ? '1' : '0');
    } catch (_e) { /* noop */ }
}

/**
 * Restaura la preferencia visual de colapso del sidebar en escritorio.
 */
export function restaurarEstadoSidebarEscritorio() {
    if (typeof document === 'undefined') return;
    const nav = document.getElementById('sidebar-nav');
    if (nav && !nav.dataset.rotulos) {
        nav.dataset.rotulos = '1';
        nav.querySelectorAll('.sidebar-nav-btn').forEach(boton => boton.removeAttribute('title'));
        const ocultar = () => nav.querySelector('.show-label')?.classList.remove('show-label');
        const mostrar = event => {
            const boton = event.target.closest('.sidebar-nav-btn');
            if (!boton) return;
            ocultar();
            const rect = boton.getBoundingClientRect();
            boton.style.setProperty('--tip-y', (rect.top + rect.height / 2) + 'px');
            boton.classList.add('show-label');
        };
        nav.addEventListener('focusin', mostrar);
        nav.addEventListener('mouseover', mostrar);
        nav.addEventListener('click', ocultar);
        nav.addEventListener('scroll', ocultar);
    }
    try {
        const guardado = localStorage.getItem(SIDEBAR_COLLAPSE_KEY);
        if (guardado === '1') {
            toggleSidebarCollapse(true);
        }
    } catch (_e) { /* noop */ }
}

/**
 * Enruta y renderiza la vista especificada
 */
export function renderView(view = VISTAS.DASHBOARD) {
    cambiarTab(view);
}

/**
 * Cambia la pestaña activa aplicando verificaciones de permisos RBAC
 */
export function cambiarTab(tabId) {
    const vistaSolicitada = tabId || VISTAS.DASHBOARD;
    if (vistaSolicitada !== currentView) void verificarAcceso();

    if (vistaSolicitada === VISTAS.HERRAMIENTAS) {
        if (!tienePermiso('exportar_excel') && !tienePermiso('importar_donaciones') && !tienePermiso('administrar_destinaciones')) {
            mostrarNotificacion('peligro', 'Acceso Restringido', 'El módulo de herramientas e importación requiere permisos de operador o administrador.');
            return;
        }
    }
    if (vistaSolicitada === VISTAS.USUARIOS) {
        if (!tienePermiso('administrar_usuarios')) {
            mostrarNotificacion('peligro', 'Acceso Restringido', 'El módulo de gestión de usuarios es exclusivo para administradores.');
            return;
        }
    }
    if (vistaSolicitada === VISTAS.AUDITORIA) {
        if (!tienePermiso('ver_auditoria')) {
            mostrarNotificacion('peligro', 'Acceso Restringido', 'El módulo de auditoría es exclusivo para administradores.');
            return;
        }
    }

    currentView = vistaSolicitada;
    try {
        if (tienePermiso('ver_donantes')) sessionStorage.setItem(STORAGE_KEYS.ACTIVE_VIEW, currentView);
    } catch (_e) {
        // Ignorar excepciones de almacenamiento en iframe restrictivo
    }

    if (typeof document === 'undefined') return;

    document.querySelectorAll('.tab-content').forEach(el => el.classList.add('hidden'));
    document.querySelectorAll('aside nav button').forEach(el => {
        el.removeAttribute('aria-current');
    });

    const targetTab = document.getElementById(`tab-${tabId}`);
    if (targetTab) {
        targetTab.classList.remove('hidden');
        targetTab.classList.add('block');
    }

    const targetBtn = document.getElementById(`btn-tab-${tabId}`);
    if (targetBtn) {
        targetBtn.setAttribute('aria-current', 'page');
    }

    const headerTitle = document.getElementById('header-titulo-vista');
    if (headerTitle) {
        headerTitle.innerText = TITULOS_VISTAS[tabId] || 'Panel General';
    }

    // Despacho de renderizadores específicos de módulo
    if (tabId === VISTAS.DONANTES) renderizarTablaDonantes();
    if (tabId === VISTAS.DONACIONES) renderizarTablaDonaciones();
    if (tabId === VISTAS.SEGUIMIENTO) renderizarModuloSeguimiento();
    if (tabId === VISTAS.CUMPLEANOS) renderizarModuloCumpleanos();
    if (tabId === VISTAS.ALERTAS) {
        const subtabActual = store.subTabAlertasActiva || localStorage.getItem(STORAGE_KEYS.SUBTAB_RETENCION) || 'alertas';
        cambiarSubTabAlertas(subtabActual);
    }
    if (tabId === VISTAS.HERRAMIENTAS) {
        renderizarDestinaciones();
        montarInformes();
    }
    if (tabId === VISTAS.USUARIOS) cargarYRenderizarUsuarios();
    if (tabId === VISTAS.AUDITORIA) cargarYRenderizarAuditoria();

    const desdeMenu = document.activeElement?.closest?.('#sidebar, main');
    toggleSidebar(false);
    const main = document.getElementById('workspace');
    if (main && desdeMenu) {
        main.scrollTop = 0;
        const heading = targetTab?.querySelector('h2');
        if (heading) {
            heading.tabIndex = -1;
            heading.focus({ preventScroll: true });
        }
    }
}
