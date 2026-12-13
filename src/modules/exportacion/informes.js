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

const modulos = {
    donantes: {
        nombre: 'Donantes', consulta: 'donantes',
        periodo: 'El período se usa para la hoja de nuevos donantes. El directorio incluye todos los registros del alcance elegido.',
        hojas: [
            { clave: 'directorio', nombre: 'Directorio' },
            { clave: 'nuevos', nombre: 'Nuevos en el período' }
        ]
    },
    donaciones: {
        nombre: 'Donaciones', consulta: 'historial',
        periodo: 'El período se aplica a la fecha del aporte. Deja las fechas en blanco para incluir todo el historial del alcance elegido.',
        hojas: [
            { clave: 'detalle', nombre: 'Detalle de donaciones' },
            { clave: 'destinaciones', nombre: 'Totales por destinación', agrupar: false }
        ]
    },
    seguimiento: {
        nombre: 'Seguimiento', consulta: 'seguimiento',
        periodo: 'El período determina qué aportes se cuentan. El resumen incluye la próxima fecha programada cuando está disponible.',
        hojas: [
            { clave: 'resumen', nombre: 'Resumen por donante' },
            { clave: 'padrinos', nombre: 'Padrinos y aportes' },
            { clave: 'con_aportes', nombre: 'Con aportes' },
            { clave: 'sin_aportes', nombre: 'Sin aportes' }
        ]
    }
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

const columnasPorTipo = {
    donantes: [...persona, ...personal],
    historial: [...donaciones, columna('Comprobante', 'comprobante', true), columna('Observaciones', 'nota', true)],
    destinaciones: [columna('Destinación', 'destinacion'), columna('Moneda', 'moneda_aporte'),
        columna('Donaciones', 'cantidad'), columna('Monto', d => Number(d.monto))],
    seguimiento: [...persona, ...datosAportes, columna('Próxima donación programada', 'proxima_donacion'), ...personal]
};

export async function leerHojasModulo(modulo, { columnas, hojaCsv, desde, hasta, agrupar, cargar }) {
    const { consulta, hojas } = modulos[modulo];
    const elegidas = hojaCsv ? hojas.filter(h => h.clave === hojaCsv) : hojas;
    const periodo = { desde, hasta };
    if (hojaCsv === 'nuevos') {
        return [{ nombre: elegidas[0].nombre, columnas, filas: await cargar('nuevos', periodo) }];
    }

    const base = hojaCsv === 'destinaciones' ? [] : await cargar(consulta, modulo === 'donantes' ? {} : periodo);
    const resultado = [];
    for (const { nombre, clave } of elegidas) {
        if (clave === 'destinaciones') {
            resultado.push({
                nombre, columnas: hojaCsv ? columnas : columnasPorTipo.destinaciones,
                filas: await cargar('destinaciones', periodo)
            });
            continue;
        }
        let filas = base;
        if (clave === 'nuevos') filas = base.filter(d => d.registro && d.registro >= desde && d.registro <= hasta);
        if (clave === 'padrinos') filas = base.filter(d => d.vinculaciones?.includes('Padrino'));
        if (clave === 'con_aportes') filas = base.filter(d => d.cantidad > 0);
        if (clave === 'sin_aportes') filas = base.filter(d => Number(d.cantidad) === 0);
        resultado.push({ nombre, columnas, filas, agrupar: clave === 'detalle' && agrupar });
    }
    return resultado;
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
        <h3 class="text-base font-bold text-ink">Informes por módulo</h3>
        <div class="flex flex-wrap items-end gap-3">
            <label class="text-sm max-w-full">Módulo <select data-tipo class="ui-select max-w-full">
                ${Object.entries(modulos).map(([k, { nombre }]) => `<option value="${k}">${e(nombre)}</option>`).join('')}
            </select></label>
            <label class="text-sm">Desde <input data-desde type="date" class="ui-input"></label>
            <label class="text-sm">Hasta <input data-hasta type="date" class="ui-input"></label>
        </div>
        <p data-fechas class="text-sm text-muted"></p>
        <div class="space-y-1">
            <p class="text-sm font-semibold text-ink">Hojas del Excel</p>
            <ul data-hojas class="flex flex-wrap gap-2 text-sm"></ul>
        </div>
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
        const filtrarAportes = tipoEl.value === 'donaciones';
        const termino = seleccionEl.querySelector('[data-buscar]').value.trim();
        const filtros = termino ? { termino } : null;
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
        } catch (error) {
            if (vigente()) estado.textContent = error instanceof Error ? error.message : 'No se pudo consultar la selección.';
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
        const modulo = tipoEl.value;
        const { consulta, hojas, periodo } = modulos[modulo];
        elegidos.clear();
        pagina = 0;
        ++consultaSeleccion;
        clearTimeout(esperaBusqueda);
        seleccionEl.querySelector('[data-buscar]').value = '';
        const esDonacion = modulo === 'donaciones';
        desdeEl.value = esDonacion ? '' : hoy.slice(0, 7) + '-01';
        hastaEl.value = esDonacion ? '' : hoy;
        panel.querySelector('[data-fechas]').textContent = periodo;
        panel.querySelector('[data-hojas]').innerHTML = hojas.map(h =>
            `<li class="rounded-md border border-line bg-canvas px-2 py-1">${e(h.nombre)}</li>`).join('');

        montarExportacion(panel.querySelector('[data-exportar]'), {
            nombre: 'Informe_' + modulo, columnas: columnasPorTipo[consulta], seleccion: seleccionEl,
            hojasCsv: hojas.map(h => ({ ...h, columnas: columnasPorTipo[h.clave] })),
            permiteAgrupar: esDonacion,
            alcances: { todos: 'Todos los autorizados', filtrados: 'Con los filtros activos del listado', seleccionados: 'Seleccionados' },
            leerHojas: ({ alcance, vigente, columnas, hojaCsv, agrupar }) => {
                const desde = desdeEl.value;
                const hasta = hastaEl.value;
                const necesitaPeriodo = modulo === 'seguimiento' || (modulo === 'donantes' && hojaCsv !== 'directorio');
                if (desde && hasta && desde > hasta) throw new Error('El rango de fechas es inválido.');
                if (necesitaPeriodo && (!desde || !hasta)) throw new Error('Completa las fechas del período.');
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

                const personal = columnas.filter(c => c.opcional).map(c => c.campo);
                const cargar = (tipo, rango) => recopilarInforme(pagina => consultar({
                    tipo, ...rango, filtros, personal, ...pagina
                }), { ids, tipo, vigente });
                return leerHojasModulo(modulo, { columnas, hojaCsv, desde, hasta, agrupar, cargar });
            }
        });
    }
    tipoEl.addEventListener('change', aplicarTipo);
    aplicarTipo();
}
