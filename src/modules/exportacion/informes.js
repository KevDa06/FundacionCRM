import { store } from '../../state/store.js';
import { getSesionEpoch } from '../../services/auth.js';
import { consultarRpcVigente, resumirAportes } from '../../services/seguimientoRegistros.js';
import { isMockActive } from '../../services/supabase.js';
import { fechaActualColombia } from '../../utils/dates.js';
import { filtrarDonantes, filtrarDonaciones, normalizarTextoFiltro } from '../../utils/filtros.js';
import { tienePermiso } from '../../utils/permissions.js';
import { escaparHTML as e } from '../../utils/formatters.js';
import { obtenerCriteriosExportacion } from '../importacion/index.js';
import { montarExportacion } from './controles.js';
import { recopilarPaginas } from './archivos.js';

const titulos = {
    donantes: 'Listado general de donantes', nuevos: 'Nuevos donantes por período',
    resumen: 'Resumen de donaciones por donante', historial: 'Historial detallado de donaciones',
    destinaciones: 'Donaciones por destinación', seguimiento: 'Seguimiento de donantes',
    padrinos: 'Padrinos y sus aportes', actividad: 'Donantes que donaron y no donaron'
};
const columna = (titulo, valor, opcional = false) => ({
    titulo, campo: typeof valor === 'string' ? valor : null, valor: typeof valor === 'function' ? valor : fila => fila[valor], opcional
});
const persona = [columna('Nombre', 'nombre'), columna('Tipo de persona', 'tipo'), columna('Estado', 'estado'),
    columna('Vinculaciones', d => d.vinculaciones?.join(', ')), columna('Periodicidad', 'periodicidad'),
    columna('Fecha de registro', 'registro')];
const personal = [columna('Documento', 'documento', true), columna('Correo', 'correo', true), columna('Teléfono', 'telefono', true)];
const datosAportes = [
    columna('Donaciones', 'cantidad'), columna('Primera donación en el período', 'primera'),
    columna('Última donación en el período', 'ultima'),
    ...['COP', 'USD', 'EUR'].map(moneda => columna('Total ' + moneda, d => d.totales?.[moneda] || 0))
];
const donaciones = [columna('Nombre', 'nombre'), columna('Fecha', 'fecha'), columna('Monto', d => Number(d.monto)),
    columna('Moneda', 'moneda_aporte'), columna('Destinación', 'destinacion'), columna('Medio de pago', 'medio')];

function obtenerColumnas(tipo) {
    if (tipo === 'historial') return [...donaciones, columna('Comprobante', 'comprobante', true), columna('Observaciones', 'nota', true)];
    if (tipo === 'destinaciones') return [columna('Destinación', 'destinacion'), columna('Moneda', 'moneda_aporte'),
        columna('Donaciones', 'cantidad'), columna('Monto', d => Number(d.monto))];
    const columnas = [...persona];
    if (['resumen', 'seguimiento', 'padrinos', 'actividad'].includes(tipo)) columnas.push(...datosAportes);
    if (tipo === 'seguimiento') columnas.push(columna('Próxima donación programada', 'proxima_donacion'));
    if (tipo === 'actividad') columnas.push(columna('Donó durante el período', d => Number(d.cantidad) > 0 ? 'Sí' : 'No'));
    return [...columnas, ...personal];
}

function registrosMock({ tipo, desde, hasta, ids, offset, limite }) {
    const seleccion = ids ? new Set(ids.map(String)) : null;
    const esDonacion = ['historial', 'destinaciones'].includes(tipo);
    const personas = store.globalDonantes.filter(d => (!seleccion || esDonacion || seleccion.has(String(d.id))) &&
        (tipo !== 'padrinos' || d.vinculaciones?.includes('Padrino')));
    const personasPorId = new Map(personas.map(d => [d.id, d]));
    const periodo = fecha => (!desde || fecha >= desde) && (!hasta || fecha <= hasta);
    const aportes = store.globalDonaciones.filter(d => personasPorId.has(d.donante_id) &&
        (!seleccion || !esDonacion || seleccion.has(String(d.id))) && periodo(d.fecha));
    const porPersona = Map.groupBy(aportes, d => d.donante_id);
    let filas;
    if (tipo === 'historial') filas = aportes.map(d => ({ ...d, nombre: personasPorId.get(d.donante_id).nombre }));
    else if (tipo === 'destinaciones') {
        filas = [...Map.groupBy(aportes, d => JSON.stringify([d.destinacion || 'Sin destinación', d.moneda_aporte]))].map(([clave, grupo]) => {
            const [destinacion, moneda_aporte] = JSON.parse(clave);
            return { destinacion, moneda_aporte, cantidad: grupo.length, monto: resumirAportes(grupo).totales[moneda_aporte] };
        });
    } else {
        const agenda = new Map();
        if (tipo === 'seguimiento') for (const r of store.globalRecordatorios) {
            if (r.estado_recordatorio !== 'Pendiente') continue;
            const fecha = agenda.get(r.donante_id);
            if (!fecha || r.fecha_recordatorio < fecha) agenda.set(r.donante_id, r.fecha_recordatorio);
        }
        filas = personas.map(d => ({
            ...d, proxima_donacion: agenda.get(d.id) || d.proxima_donacion, registro: d.fecha_registro || (d.created_at && fechaActualColombia(new Date(d.created_at))),
            ...resumirAportes(porPersona.get(d.id) || [])
        }));
        if (['donantes', 'nuevos'].includes(tipo)) filas = filas.filter(d => periodo(d.registro));
    }
    return { filas: filas.slice(offset, offset + limite), total: filas.length };
}

async function consultar({ tipo, desde, hasta, ids, personal: conPersonal, offset, limite }) {
    if (isMockActive) return registrosMock({ tipo, desde, hasta, ids, offset, limite });
    return consultarRpcVigente('listar_informe_crm', {
        p_tipo: tipo, p_desde: desde || null, p_hasta: hasta || null, p_personal: conPersonal, p_ids: ids,
        p_nombre: '', p_tipo_persona: '', p_vinculo: '', p_estado: '', p_periodicidad: '',
        p_moneda: '', p_destinacion: '', p_medio: '', p_offset: offset, p_limite: limite
    });
}

export function limpiarInformes() {
    document.getElementById('informes-configurables')?.replaceChildren();
}

export function montarInformes() {
    const panel = document.getElementById('informes-configurables');
    if (!panel || !tienePermiso('exportar_excel')) return;
    const sesion = getSesionEpoch();
    if (panel.dataset.sesion === String(sesion) && panel.firstChild) return;
    panel.dataset.sesion = String(sesion);
    const hoy = fechaActualColombia();
    panel.innerHTML = `
        <h3 class="text-base font-bold text-ink">Informes configurables</h3>
        <p class="text-sm text-muted">Los informes contienen datos de consulta. Para cargar datos, usa una plantilla del asistente.</p>
        <div class="flex flex-wrap items-end gap-3">
            <label class="text-sm max-w-full">Informe <select data-tipo class="ui-select max-w-full">
                ${Object.entries(titulos).map(([k, v]) => `<option value="${k}">${e(v)}</option>`).join('')}
            </select></label>
            <label class="text-sm">Desde <input data-desde type="date" class="ui-input"></label>
            <label class="text-sm">Hasta <input data-hasta type="date" class="ui-input"></label>
        </div>
        <p data-fechas class="text-sm text-muted"></p>
        <details data-seleccion class="p-3 border border-line rounded-lg">
            <summary class="cursor-pointer text-link font-semibold">Seleccionar registros</summary>
            <label class="block text-sm mt-2">Buscar en la selección
                <input data-buscar type="search" class="ui-input max-w-full" maxlength="100">
            </label>
            <p data-estado-seleccion class="text-sm text-muted mt-2" role="status"></p>
            <ul data-candidatos class="space-y-1 my-2"></ul>
            <div class="flex flex-wrap gap-2">
                <button data-prev type="button" class="btn btn-secondary btn-sm">Anterior</button>
                <button data-next type="button" class="btn btn-secondary btn-sm">Siguiente</button>
                <button data-limpiar type="button" class="btn btn-secondary btn-sm">Quitar selección</button>
            </div>
        </details>
        <div data-exportar></div>`;
    const tipoEl = panel.querySelector('[data-tipo]');
    const desdeEl = panel.querySelector('[data-desde]');
    const hastaEl = panel.querySelector('[data-hasta]');
    const seleccionEl = panel.querySelector('[data-seleccion]');
    const elegidos = new Set();
    const limiteSeleccion = 15;
    let pagina = 0;
    function verSeleccion() {
        if (!seleccionEl.open) return;
        const filtrarAportes = ['historial', 'destinaciones'].includes(tipoEl.value);
        const termino = normalizarTextoFiltro(seleccionEl.querySelector('[data-buscar]').value);
        const personas = new Map(store.globalDonantes.map(d => [d.id, d.nombre]));
        const nombre = r => filtrarAportes
            ? [r.fecha, personas.get(r.donante_id) || 'Sin nombre', r.moneda_aporte, r.monto, r.comprobante].filter(Boolean).join(' · ')
            : r.nombre || 'Sin nombre';
        const disponibles = (filtrarAportes ? store.globalDonaciones : store.globalDonantes).filter(r =>
            (!r.vinculaciones || tipoEl.value !== 'padrinos' || r.vinculaciones.includes('Padrino')) &&
            normalizarTextoFiltro(nombre(r)).includes(termino));
        const estado = seleccionEl.querySelector('[data-estado-seleccion]');
        const actualizarConteo = () => {
            estado.textContent = `${elegidos.size} seleccionados · ${disponibles.length} coincidencias`;
        };
        const listado = seleccionEl.querySelector('[data-candidatos]');
        listado.innerHTML = disponibles.slice(pagina * limiteSeleccion, (pagina + 1) * limiteSeleccion).map(r =>
            `<li><label class="text-sm inline-flex gap-2 items-start break-words">
                <input type="checkbox" value="${e(r.id)}" ${elegidos.has(r.id) ? 'checked' : ''}> ${e(nombre(r))}
            </label></li>`).join('');
        listado.onchange = event => {
            const id = event.target.value;
            if (event.target.checked) elegidos.add(id);
            else elegidos.delete(id);
            actualizarConteo();
        };
        actualizarConteo();
        seleccionEl.querySelector('[data-prev]').disabled = pagina <= 0;
        seleccionEl.querySelector('[data-next]').disabled = (pagina + 1) * limiteSeleccion >= disponibles.length;
    }
    seleccionEl.addEventListener('toggle', verSeleccion);
    seleccionEl.querySelector('[data-buscar]').oninput = () => { pagina = 0; verSeleccion(); };
    seleccionEl.querySelector('[data-prev]').onclick = () => { pagina--; verSeleccion(); };
    seleccionEl.querySelector('[data-next]').onclick = () => { pagina++; verSeleccion(); };
    seleccionEl.querySelector('[data-limpiar]').onclick = () => { elegidos.clear(); verSeleccion(); };
    function aplicarTipo() {
        const tipo = tipoEl.value;
        elegidos.clear();
        pagina = 0;
        verSeleccion();
        const requiereRango = ['nuevos', 'actividad', 'seguimiento'].includes(tipo);
        desdeEl.value = requiereRango ? hoy.slice(0, 7) + '-01' : '';
        hastaEl.value = requiereRango ? hoy : '';
        const porRegistro = ['donantes', 'nuevos'].includes(tipo);
        panel.querySelector('[data-fechas]').textContent = porRegistro ? 'Rango de fecha de registro.' : 'Rango de fecha de las donaciones.';
        montarExportacion(panel.querySelector('[data-exportar]'), {
            nombre: 'Informe_' + tipo, columnas: obtenerColumnas(tipo),
            permiteAgrupar: ['historial', 'destinaciones'].includes(tipo),
            alcances: { todos: 'Todos los autorizados', filtrados: 'Con los filtros activos del listado', seleccionados: 'Seleccionados' },
            leerFilas: (alcance, vigente, columnas) => {
                const desde = desdeEl.value;
                const hasta = hastaEl.value;
                if (desde && hasta && desde > hasta) throw new Error('El rango de fechas es inválido.');
                if (requiereRango && (!desde || !hasta)) throw new Error('Este informe requiere ambas fechas.');
                const esDonacion = ['historial', 'destinaciones'].includes(tipo);
                let ids = null;
                if (alcance === 'filtrados') {
                    const { criterios } = obtenerCriteriosExportacion(esDonacion ? 'donaciones' : 'donantes');
                    const filas = esDonacion
                        ? filtrarDonaciones(store.globalDonaciones, store.globalDonantes, criterios)
                        : filtrarDonantes(store.globalDonantes, criterios);
                    ids = filas.map(d => d.id);
                }
                if (alcance === 'seleccionados') {
                    if (!elegidos.size) throw new Error('Selecciona los registros que quieres exportar.');
                    ids = [...elegidos];
                }
                const conPersonal = columnas.filter(c => c.opcional).map(c => c.campo);
                return recopilarPaginas((offset, limite) =>
                    consultar({ tipo, desde, hasta, ids, personal: conPersonal, offset, limite }), { vigente });
            }
        });
    }
    tipoEl.addEventListener('change', aplicarTipo);
    aplicarTipo();
}
