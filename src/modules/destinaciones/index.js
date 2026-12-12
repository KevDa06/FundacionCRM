/**
 * Módulo de Gestión de Destinaciones de Fondos
 * Responsable de la carga, renderizado y administración de las destinaciones del sistema.
 */
import { getSesionEpoch } from '../../services/auth.js';
import { store } from '../../state/store.js';
import * as destinacionesService from '../../services/destinacionesService.js';
import { tienePermiso } from '../../utils/permissions.js';
import { mostrarNotificacion } from '../../components/toast.js';

export async function cargarDestinaciones() {
    const epoch = getSesionEpoch();
    try {
        const { data, error } = await destinacionesService.listar();
        if (epoch !== getSesionEpoch()) return;
        if (error) {
            console.warn('Advertencia al cargar destinaciones:', error);
            return;
        }
        store.globalDestinacionesRegistros = data || [];
        store.globalDestinaciones = (data || []).map(d => d.nombre);
    } catch (err) {
        console.error('Error al cargar destinaciones:', err);
    }
}

export function renderizarDestinaciones() {
    const cont = document.getElementById('contenedor-destinaciones');
    if (!cont) return;
    cont.innerHTML = '';

    const puedeAdminDestinaciones = tienePermiso('administrar_destinaciones');

    store.globalDestinaciones.forEach((d, i) => {
        const item = document.createElement('div');
        item.className = 'inline-flex items-center gap-2 bg-subtle border border-line text-ink px-3 py-1.5 rounded-lg text-sm font-medium';

        const span = document.createElement('span');
        span.textContent = d;
        item.appendChild(span);

        if (puedeAdminDestinaciones) {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'ui-icon-btn danger !w-6 !h-6';
            btn.title = 'Eliminar Destinación';
            btn.setAttribute('aria-label', `Eliminar destinación ${d}`);
            btn.onclick = () => eliminarDestinacion(i);
            btn.innerHTML = '<i class="fa-solid fa-times text-xs" aria-hidden="true"></i>';
            item.appendChild(btn);
        }

        cont.appendChild(item);
    });

    const selF = document.getElementById('donacion-destinacion');
    const selT = document.getElementById('filtro-destinacion-donacion');
    if (selF) {
        selF.innerHTML = '';
        store.globalDestinaciones.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d;
            opt.textContent = d;
            selF.appendChild(opt);
        });
    }
    if (selT) {
        const valorPrevio = selT.value || '';
        selT.innerHTML = '<option value="">Cualquier Destinación</option><option value="incompletas">Con campos faltantes</option>';
        store.globalDestinaciones.forEach(d => {
            const opt = document.createElement('option');
            opt.value = d;
            opt.textContent = d;
            selT.appendChild(opt);
        });
        if (valorPrevio && Array.from(selT.options).some(opt => opt.value === valorPrevio)) {
            selT.value = valorPrevio;
        }
    }
}

export async function agregarDestinacion() {
    const epoch = getSesionEpoch();
    if (!tienePermiso('administrar_destinaciones')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para agregar destinaciones.');
        return;
    }
    const input = document.getElementById('nueva-destinacion');
    if (!input) return;
    const val = input.value.trim();

    if (!val) return;
    if (store.globalDestinaciones.some(d => d.localeCompare(val, 'es', { sensitivity: 'base' }) === 0)) {
        return mostrarNotificacion('alerta', 'Destinación existente', 'Ya existe una destinación con ese nombre.');
    }

    const { error } = await destinacionesService.crear(val);
    if (epoch !== getSesionEpoch()) return;
    if (error) {
        return mostrarNotificacion('peligro', error.titulo || 'No se pudo guardar', error.mensaje || 'No fue posible guardar la destinación.');
    }

    input.value = '';
    await cargarDestinaciones();
    if (epoch !== getSesionEpoch()) return;
    renderizarDestinaciones();
}

export async function eliminarDestinacion(i) {
    const epoch = getSesionEpoch();
    if (!tienePermiso('administrar_destinaciones')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para eliminar destinaciones.');
        return;
    }
    if (store.globalDestinaciones.length <= 1) {
        return mostrarNotificacion('alerta', 'No permitido', 'El sistema debe mantener como mínimo 1 destinación activa.');
    }

    const registro = store.globalDestinacionesRegistros[i];
    if (!registro) {
        return mostrarNotificacion('alerta', 'Migración pendiente', 'Aplica la migración de Supabase para administrar las destinaciones compartidas.');
    }

    const { error } = await destinacionesService.eliminar(registro.id);
    if (epoch !== getSesionEpoch()) return;
    if (error) {
        return mostrarNotificacion('peligro', error.titulo || 'No se pudo eliminar', error.mensaje || 'No fue posible eliminar la destinación.');
    }

    await cargarDestinaciones();
    if (epoch !== getSesionEpoch()) return;
    renderizarDestinaciones();
}
