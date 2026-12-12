import { getSesionEpoch } from '../../services/auth.js';
import { consultarResumenRegistros, listarRegistros } from '../../services/seguimientoRegistros.js';
import { fechaActualColombia, fechaCortaCO } from '../../utils/dates.js';
import { escaparHTML as e, formatearMonedaEstatica } from '../../utils/formatters.js';
import { CAMPOS_VALIDOS_DONANTE, PERIODICIDADES_VALIDAS } from '../../utils/validation.js';
import { montarExportacion } from '../exportacion/controles.js';
import { recopilarPaginas } from '../exportacion/archivos.js';
import { calcularVariacion, construirPeriodosRegistros } from './periodosRegistros.js';

const columnas = [
    ['Nombre', d => d.nombre], ['Fecha de registro', d => d.fecha_registro], ['Tipo de persona', d => d.tipo],
    ['Vinculaciones', d => d.vinculaciones?.join(', ')], ['Periodicidad', d => d.periodicidad],
    ['Estado', d => d.estado], ['Donaciones', d => d.cantidad], ['Primera donación', d => d.primera],
    ...['COP', 'USD', 'EUR'].map(moneda => ['Total ' + moneda, d => d.totales?.[moneda] || 0])
].map(([titulo, valor]) => ({ titulo, valor }));

const tamano = 20;
const opciones = valores => valores.map(v => `<option>${e(v)}</option>`).join('');
const fechas = (desde, hasta) => fechaCortaCO(desde) + ' a ' + fechaCortaCO(hasta);
const mostrarTotales = d => Object.entries(d.totales || {}).map(([moneda, monto]) =>
    moneda + ' ' + formatearMonedaEstatica(monto, moneda)).join(' · ');

function instalar(panel) {
    const buscar = selector => panel.querySelector(selector);
    const periodoForm = buscar('[data-periodo]');
    const filtros = buscar('[data-filtros]');
    const lista = buscar('[data-lista]');
    const resultado = buscar('[data-resultado]');
    const tabla = lista.querySelector('tbody');
    const seleccion = new Map();
    let periodo;
    let indicador = null;
    let pagina = 0;
    let peticionResumen = 0;
    let peticionLista = 0;
    let epoch = getSesionEpoch();

    for (const [campo, valores] of [
        ['tipo', CAMPOS_VALIDOS_DONANTE.tipo], ['estado', CAMPOS_VALIDOS_DONANTE.estado],
        ['periodicidad', PERIODICIDADES_VALIDAS], ['vinculo', ['Padrino', 'Beneficiario']]
    ]) {
        filtros.elements[campo].insertAdjacentHTML('beforeend', opciones(valores));
    }
    const criterios = () => ({
        ...Object.fromEntries(new FormData(filtros)),
        desde: indicador === 'anterior' ? periodo.anteriorDesde : periodo.desde,
        hasta: indicador === 'anterior' ? periodo.anteriorHasta : periodo.hasta,
        aportes: indicador === 'con' || indicador === 'sin' ? indicador : ''
    });
    async function cargarLista() {
        const peticion = ++peticionLista;
        const sesion = getSesionEpoch();
        const estado = buscar('[data-estado-lista]');
        const parametros = criterios();
        estado.textContent = 'Cargando registros…';
        tabla.replaceChildren();
        buscar('[data-anterior]').disabled = true;
        buscar('[data-siguiente]').disabled = true;
        try {
            const { filas, total } = await listarRegistros({ ...parametros, offset: pagina * tamano, limite: tamano });
            if (peticion !== peticionLista || sesion !== getSesionEpoch()) return;
            estado.textContent = total
                ? `${fechas(parametros.desde, parametros.hasta)} · ${pagina * tamano + 1}–${pagina * tamano + filas.length} de ${total}`
                : 'Sin donantes para los filtros seleccionados.';
            tabla.innerHTML = filas.map(d => `<tr>
                <td class="p-2"><input type="checkbox" aria-label="Seleccionar ${e(d.nombre || 'donante')}" data-seleccionar="${e(d.id)}" ${seleccion.has(d.id) ? 'checked' : ''}></td>
                <th scope="row" class="p-2"><button class="text-link underline" type="button" data-ficha="${e(d.id)}">${e(d.nombre || 'Sin nombre')}</button></th>
                <td class="p-2">${e(fechaCortaCO(d.fecha_registro))}</td><td class="p-2">${e(d.tipo)}</td>
                <td class="p-2">${e(d.vinculaciones?.join(', ') || '—')}</td><td class="p-2">${e(d.periodicidad)}</td>
                <td class="p-2">${e(d.estado)}</td><td class="p-2">${e(d.cantidad)}</td>
                <td class="p-2">${e(fechaCortaCO(d.primera))}</td><td class="p-2">${e(mostrarTotales(d) || '—')}</td>
            </tr>`).join('');
            tabla.onchange = event => {
                const id = event.target.dataset.seleccionar;
                const fila = filas.find(d => d.id === id);
                if (fila && event.target.checked) seleccion.set(id, fila);
                else seleccion.delete(id);
            };
            buscar('[data-anterior]').disabled = pagina <= 0;
            buscar('[data-siguiente]').disabled = (pagina + 1) * tamano >= total;
        } catch {
            if (peticion === peticionLista && sesion === getSesionEpoch()) estado.textContent = 'No se pudo cargar el listado.';
        }
    }

    async function cargarResumen() {
        const peticion = ++peticionResumen;
        ++peticionLista;
        const sesion = getSesionEpoch();
        if (sesion !== epoch || !periodoForm.elements.mes.value) {
            const hoy = fechaActualColombia();
            periodoForm.reset();
            filtros.reset();
            periodoForm.elements.mes.value = hoy.slice(0, 7);
            periodoForm.elements.anio.value = hoy.slice(0, 4);
            periodoForm.elements.desde.value = hoy.slice(0, 7) + '-01';
            periodoForm.elements.hasta.value = hoy;
            indicador = null;
            seleccion.clear();
            epoch = sesion;
            montarDescarga();
        }
        const entradas = Object.fromEntries(new FormData(periodoForm));
        for (const campo of periodoForm.querySelectorAll('[data-modo]')) {
            campo.hidden = campo.dataset.modo !== entradas.modo;
        }
        periodo = construirPeriodosRegistros(entradas);
        buscar('[data-indicadores]').hidden = true;
        buscar('[data-serie]').replaceChildren();
        lista.hidden = true;
        tabla.replaceChildren();
        if (!periodo) {
            resultado.textContent = 'Selecciona un período válido hasta hoy, con un máximo de cinco años en el rango personalizado.';
            return;
        }
        resultado.textContent = 'Calculando indicadores…';
        try {
            const data = await consultarResumenRegistros(periodo);
            if (peticion !== peticionResumen || sesion !== getSesionEpoch()) return;
            for (const [clave, valor] of Object.entries({
                actual: data.actual, anterior: data.anterior, con: data.con_aportes, sin: data.actual - data.con_aportes
            })) buscar(`[data-indicador="${clave}"] strong`).textContent = valor;
            const variacion = calcularVariacion(data.actual_comparable, data.anterior_comparable);
            buscar('[data-variacion]').textContent = variacion === null
                ? 'Variación no disponible (base de comparación igual a cero).'
                : `Variación: ${variacion.toLocaleString('es-CO', { maximumFractionDigits: 1, signDisplay: 'exceptZero' })} %`;
            buscar('[data-comparacion]').textContent =
                `Comparación: ${fechas(periodo.desde, periodo.comparableHasta)} frente a ${fechas(periodo.anteriorDesde, periodo.anteriorCorte)}.`;
            buscar('[data-indicadores]').hidden = false;
            resultado.textContent = `Registros del ${fechas(periodo.desde, periodo.hasta)}. Período anterior: ${fechas(periodo.anteriorDesde, periodo.anteriorHasta)}.`;
            const maximo = Math.max(1, ...Object.values(data.serie));
            buscar('[data-serie]').innerHTML = periodo.meses.map(mes => {
                const cantidad = data.serie[mes] || 0;
                return `<tr><th scope="row" class="text-left p-1 whitespace-nowrap">${e(mes.slice(0, 7))}</th>
                    <td class="w-full p-1"><meter aria-hidden="true" class="w-full" min="0" max="${maximo}" value="${cantidad}"></meter></td>
                    <td class="p-1 tabular-nums">${cantidad}</td></tr>`;
            }).join('');
            if (indicador) {
                lista.hidden = false;
                pagina = 0;
                await cargarLista();
            }
        } catch {
            if (peticion === peticionResumen && sesion === getSesionEpoch()) resultado.textContent = 'No se pudieron calcular los indicadores.';
        }
    }
    periodoForm.addEventListener('submit', event => { event.preventDefault(); cargarResumen(); });
    periodoForm.elements.modo.addEventListener('change', cargarResumen);
    filtros.addEventListener('submit', event => { event.preventDefault(); pagina = 0; seleccion.clear(); cargarLista(); });
    buscar('[data-anterior]').onclick = () => { pagina--; cargarLista(); };
    buscar('[data-siguiente]').onclick = () => { pagina++; cargarLista(); };
    panel.addEventListener('click', event => {
        const boton = event.target.closest('button[data-indicador], button[data-ficha]');
        if (boton?.dataset.ficha) window.verDetalleDonante(boton.dataset.ficha);
        if (!boton?.dataset.indicador || !periodo) return;
        indicador = boton.dataset.indicador;
        pagina = 0;
        seleccion.clear();
        lista.hidden = false;
        lista.querySelector('h4').focus();
        cargarLista();
    });
    function montarDescarga() {
        montarExportacion(buscar('[data-exportacion]'), {
            nombre: 'Informe_nuevos_donantes', columnas,
            alcances: { filtrados: 'Registros filtrados', seleccionados: 'Registros seleccionados', todos: 'Todos los del período' },
            leerFilas: (alcance, vigente) => {
                if (alcance === 'seleccionados') return [...seleccion.values()];
                const filtrosActuales = criterios();
                const parametros = alcance === 'todos' ? { desde: filtrosActuales.desde, hasta: filtrosActuales.hasta } : filtrosActuales;
                return recopilarPaginas((offset, limite) => listarRegistros({ ...parametros, offset, limite }), { vigente });
            }
        });
    }
    return {
        cargarResumen,
        limpiar() {
            ++peticionResumen;
            ++peticionLista;
            indicador = null;
            seleccion.clear();
            filtros.reset();
            periodoForm.reset();
            resultado.replaceChildren();
            buscar('[data-indicadores]').hidden = true;
            buscar('[data-serie]').replaceChildren();
            buscar('[data-estado-lista]').replaceChildren();
            buscar('[data-exportacion]').replaceChildren();
            tabla.replaceChildren();
            lista.hidden = true;
            for (const el of panel.querySelectorAll('[data-indicador] strong, [data-variacion], [data-comparacion]')) el.replaceChildren();
        }
    };
}

let controles;
export function actualizarNuevosDonantes() {
    const panel = document.getElementById('dashboard-nuevos-donantes');
    if (!panel) return;
    controles ||= instalar(panel);
    return controles.cargarResumen();
}

export function limpiarNuevosDonantes() {
    controles?.limpiar();
}
