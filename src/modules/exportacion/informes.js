import { store } from '../../state/store.js';
import { getSesionEpoch } from '../../services/auth.js';
import { consultarRpcVigente, resumirAportes } from '../../services/seguimientoRegistros.js';
import { isMockActive } from '../../services/supabase.js';
import { fechaActualColombia, obtenerFechaActualLocal } from '../../utils/dates.js';
import { filtrarDonantes, filtrarDonaciones } from '../../utils/filtros.js';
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

function registrosMock({ tipo, desde, hasta, ids, filtros, offset, limite }) {
    const seleccion = ids ? new Set(ids.map(String)) : null;
    const esDonacion = ['historial', 'destinaciones'].includes(tipo);
    const origenPersonas = filtros && !esDonacion ? filtrarDonantes(store.globalDonantes, filtros) : store.globalDonantes;
    const origenAportes = filtros && esDonacion
        ? filtrarDonaciones(store.globalDonaciones, store.globalDonantes, filtros) : store.globalDonaciones;
    const personas = origenPersonas.filter(d => (!seleccion || esDonacion || seleccion.has(String(d.id))) &&
        (tipo !== 'padrinos' || d.vinculaciones?.includes('Padrino')));
    const personasPorId = new Map(personas.map(d => [d.id, d]));
    const periodo = fecha => (!desde || fecha >= desde) && (!hasta || fecha <= hasta);
    const aportes = origenAportes.filter(d => personasPorId.has(d.donante_id) &&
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

async function consultar({ tipo, desde, hasta, ids = null, filtros = null, personal: conPersonal = [], offset, limite }) {
    if (isMockActive) return registrosMock({ tipo, desde, hasta, ids, filtros, offset, limite });
    const parametros = {
        p_tipo: tipo, p_desde: desde || null, p_hasta: hasta || null, p_personal: conPersonal, p_ids: ids,
        p_nombre: '', p_tipo_persona: '', p_vinculo: '', p_estado: '', p_periodicidad: '',
        p_moneda: '', p_destinacion: '', p_medio: '', p_offset: offset, p_limite: limite
    };
    if (filtros) parametros.p_filtros = filtros;
    try {
        return await consultarRpcVigente('listar_informe_crm', parametros);
    } catch (error) {
        if (error?.code !== 'PGRST202') throw error;
        throw new Error(filtros
            ? 'El servidor necesita la actualización de informes para aplicar filtros. Comunícalo a administración.'
            : 'El servidor necesita la actualización de informes. Comunícalo a administración.', { cause: error });
    }
}

const maximoIdsPorConsulta = 200;

function sumarMontosAgrupados(grupo) {
    if (!grupo.every(f => typeof f.monto_decimal === 'string')) return grupo.reduce((suma, f) => suma + Number(f.monto), 0);
    const partes = grupo.map(f => f.monto_decimal.split('.'));
    const escala = partes.reduce((maximo, [, decimal = '']) => Math.max(maximo, decimal.length), 0);
    const unidades = partes.reduce((suma, [entero, decimal = '']) =>
        suma + BigInt(entero + decimal.padEnd(escala, '0')), 0n);
    return Number(`${unidades}e-${escala}`);
}

export async function recopilarInforme(consultarPagina, { ids, tipo, vigente, limite = 500 }) {
    const lote = ids ? [...new Set(ids)].sort() : null;
    const cargar = seleccion => recopilarPaginas((offset, limite) =>
        consultarPagina({ ids: seleccion, offset, limite }), { vigente, limite });
    if (!lote || lote.length <= maximoIdsPorConsulta) return cargar(lote);

    const filas = [];
    for (let i = 0; i < lote.length; i += maximoIdsPorConsulta) {
        filas.push(...await cargar(lote.slice(i, i + maximoIdsPorConsulta)));
    }
    if (tipo !== 'destinaciones') {
        const etiqueta = tipo === 'historial' ? 'fecha' : 'nombre';
        return filas.sort((a, b) => String(a[etiqueta] ?? '').localeCompare(String(b[etiqueta] ?? '')) ||
            a.id.localeCompare(b.id));
    }

    return [...Map.groupBy(filas, f => JSON.stringify([f.destinacion, f.moneda_aporte])).values()].map(grupo => ({
        ...grupo[0],
        cantidad: grupo.reduce((suma, f) => suma + Number(f.cantidad), 0),
        monto: sumarMontosAgrupados(grupo)
    })).sort((a, b) => a.destinacion.localeCompare(b.destinacion) || a.moneda_aporte.localeCompare(b.moneda_aporte));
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
    let consultaSeleccion = 0;
    let esperaBusqueda;
    async function verSeleccion() {
        const solicitud = ++consultaSeleccion;
        if (!seleccionEl.open) return;
        const filtrarAportes = ['historial', 'destinaciones'].includes(tipoEl.value);
        const termino = seleccionEl.querySelector('[data-buscar]').value.trim();
        const vinculacion = tipoEl.value === 'padrinos' ? 'padrino' : '';
        const filtros = termino || vinculacion ? { termino, vinculacion } : null;
        const estado = seleccionEl.querySelector('[data-estado-seleccion]');
        const listado = seleccionEl.querySelector('[data-candidatos]');
        const anterior = seleccionEl.querySelector('[data-prev]');
        const siguiente = seleccionEl.querySelector('[data-next]');
        anterior.disabled = siguiente.disabled = true;
        listado.replaceChildren();
        estado.textContent = 'Consultando registros…';
        const vigente = () => solicitud === consultaSeleccion && sesion === getSesionEpoch();
        try {
            const { filas, total } = await consultar({
                tipo: filtrarAportes ? 'historial' : 'donantes', filtros,
                personal: filtrarAportes ? ['comprobante'] : [], offset: pagina * limiteSeleccion, limite: limiteSeleccion
            });
            if (!vigente()) return;
            const nombre = r => filtrarAportes
                ? [r.fecha, r.nombre || 'Sin nombre', r.moneda_aporte, r.monto, r.comprobante].filter(Boolean).join(' · ')
                : r.nombre || 'Sin nombre';
            const actualizarConteo = () => {
                estado.textContent = `${elegidos.size} seleccionados · ${total} coincidencias`;
            };
            listado.innerHTML = filas.map(r =>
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
            anterior.disabled = pagina <= 0;
            siguiente.disabled = (pagina + 1) * limiteSeleccion >= total;
        } catch {
            if (vigente()) estado.textContent = 'No se pudo consultar la selección.';
        }
    }
    seleccionEl.addEventListener('toggle', verSeleccion);
    seleccionEl.querySelector('[data-buscar]').oninput = () => {
        pagina = 0;
        ++consultaSeleccion;
        clearTimeout(esperaBusqueda);
        esperaBusqueda = setTimeout(() => {
            if (sesion === getSesionEpoch()) verSeleccion();
        }, 250);
    };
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
                let filtros = null;
                if (alcance === 'filtrados') {
                    filtros = obtenerCriteriosExportacion(esDonacion ? 'donaciones' : 'donantes').criterios;
                    if (!Object.values(filtros).some(Boolean)) filtros = null;
                    if (filtros?.periodicidad === 'proximas3dias') filtros.hoy = obtenerFechaActualLocal();
                }
                if (alcance === 'seleccionados') {
                    if (!elegidos.size) throw new Error('Selecciona los registros que quieres exportar.');
                    ids = [...elegidos];
                }
                const conPersonal = columnas.filter(c => c.opcional).map(c => c.campo);
                return recopilarInforme(pagina => consultar({
                    tipo, desde, hasta, filtros, personal: conPersonal, ...pagina
                }), { ids, tipo, vigente });
            }
        });
    }
    tipoEl.addEventListener('change', aplicarTipo);
    aplicarTipo();
}
