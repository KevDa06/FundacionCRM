import { getSesionEpoch } from '../../services/auth.js';
import { listarAportesInforme } from '../../services/donacionesService.js';
import { store } from '../../state/store.js';
import { tienePermiso } from '../../utils/permissions.js';
import { fechaCortaCO } from '../../utils/dates.js';
import { escaparHTML as e, formatearMonedaEstatica } from '../../utils/formatters.js';
import { MEDIOS_PAGO_VALIDOS } from '../../utils/validation.js';
import { recopilarPaginas } from '../exportacion/archivos.js';
import { montarExportacion } from '../exportacion/controles.js';

const columnasBase = [
    { titulo: 'Fecha', valor: d => d.fecha },
    { titulo: 'Monto', valor: d => Number(d.monto) },
    { titulo: 'Moneda', valor: d => d.moneda_aporte },
    { titulo: 'Destinación', valor: d => d.destinacion },
    { titulo: 'Medio de pago', valor: d => d.medio },
    { titulo: 'Comprobante', valor: d => d.comprobante, opcional: true },
    { titulo: 'Observaciones', valor: d => d.nota, opcional: true }
];

export function limpiarHistorialAportes() {
    document.getElementById('detalle-historial-aportes')?.replaceChildren();
}

export function montarHistorialAportes(id) {
    const panel = document.getElementById('detalle-historial-aportes');
    if (!panel) return;
    const notas = tienePermiso('editar_donaciones');
    const columnas = columnasBase.filter(c => notas || c.titulo !== 'Observaciones');
    const epoch = getSesionEpoch();
    const opciones = valores => valores.map(v => `<option>${e(v)}</option>`).join('');
    panel.innerHTML = `
        <label class="text-sm">Vista de donaciones
            <select class="ui-select" data-vista><option value="resumen">Resumida</option><option value="detalle">Detallada</option></select>
        </label>
        <div data-detalle hidden class="mt-3 space-y-3">
            <form class="flex flex-wrap items-end gap-3">
                <label class="text-sm">Desde <input type="date" name="fechaDesde" class="ui-input"></label>
                <label class="text-sm">Hasta <input type="date" name="fechaHasta" class="ui-input"></label>
                <label class="text-sm">Moneda <select class="ui-select" name="moneda"><option value="">Todas</option>${opciones(['COP', 'USD', 'EUR'])}</select></label>
                <label class="text-sm">Destinación <input class="ui-input" name="destinacion" list="detalle-destinaciones" maxlength="120"></label>
                <datalist id="detalle-destinaciones">${opciones(store.globalDestinaciones || [])}</datalist>
                <label class="text-sm">Medio <select class="ui-select" name="medio"><option value="">Todos</option>${opciones(MEDIOS_PAGO_VALIDOS)}</select></label>
                <label class="text-sm">Orden <select class="ui-select" name="orden">
                    <option value="recientes">Más recientes</option><option value="antiguos">Más antiguas</option><option value="monto">Mayor monto</option>
                </select></label>
                <button type="submit" class="btn btn-secondary btn-sm">Filtrar historial</button>
            </form>
            <p role="status" class="text-sm text-muted"></p>
            <div class="overflow-x-auto" role="region" tabindex="0" aria-label="Tabla del historial de aportes">
                <table class="w-full text-sm text-left text-ink divide-y divide-line">
                    <thead><tr>${columnas.map(c => `<th scope="col" class="p-2">${e(c.titulo)}</th>`).join('')}</tr></thead>
                    <tbody class="divide-y divide-line"></tbody>
                </table>
            </div>
            <div class="flex gap-2">
                <button data-prev type="button" class="btn btn-secondary btn-sm" disabled>Anterior</button>
                <button data-next type="button" class="btn btn-secondary btn-sm" disabled>Siguiente</button>
            </div>
            <div data-exportar></div>
        </div>`;
    const detalle = panel.querySelector('[data-detalle]');
    const form = detalle.querySelector('form');
    const tbody = detalle.querySelector('tbody');
    const estado = detalle.querySelector('[role=status]');
    const anterior = detalle.querySelector('[data-prev]');
    const siguiente = detalle.querySelector('[data-next]');
    let consulta = { id, notas };
    let pagina = 0;
    let secuencia = 0;
    const limite = 20;
    async function cargar() {
        const intento = ++secuencia;
        const vigente = () => intento === secuencia && epoch === getSesionEpoch() && panel.contains(detalle);
        anterior.disabled = true;
        siguiente.disabled = true;
        tbody.replaceChildren();
        estado.textContent = 'Cargando historial…';
        try {
            const { filas, total } = await listarAportesInforme({ ...consulta, offset: pagina * limite, limite });
            if (!vigente()) return;
            estado.textContent = total
                ? `${pagina * limite + 1}–${pagina * limite + filas.length} de ${total} donaciones`
                : 'No hay donaciones para los filtros elegidos.';
            tbody.innerHTML = filas.map(d => `<tr>${columnas.map(c => {
                let valor = c.valor(d) || '—';
                if (c.titulo === 'Fecha') valor = fechaCortaCO(d.fecha);
                if (c.titulo === 'Monto') valor = formatearMonedaEstatica(d.monto, d.moneda_aporte);
                return `<td class="p-2 align-top">${e(valor)}</td>`;
            }).join('')}</tr>`).join('');
            anterior.disabled = pagina <= 0;
            siguiente.disabled = (pagina + 1) * limite >= total;
        } catch {
            if (vigente()) estado.textContent = 'No se pudo cargar el historial.';
        }
    }
    panel.querySelector('[data-vista]').addEventListener('change', event => {
        detalle.hidden = event.target.value !== 'detalle';
        if (!detalle.hidden) cargar();
        else {
            secuencia++;
            tbody.replaceChildren();
        }
    });
    form.addEventListener('submit', event => {
        event.preventDefault();
        const criterios = Object.fromEntries(new FormData(form));
        if (criterios.fechaDesde && criterios.fechaHasta && criterios.fechaDesde > criterios.fechaHasta) {
            estado.textContent = 'La fecha inicial debe ser anterior o igual a la final.';
            return;
        }
        consulta = { id, notas, ...criterios, destinacion: criterios.destinacion.trim() };
        pagina = 0;
        cargar();
    });
    anterior.onclick = () => { pagina--; cargar(); };
    siguiente.onclick = () => { pagina++; cargar(); };
    montarExportacion(detalle.querySelector('[data-exportar]'), {
        nombre: 'Informe_historial_individual', columnas,
        alcances: { filtrados: 'Historial filtrado', todos: 'Historial completo' },
        leerFilas: (alcance, vigente, seleccionadas) => {
            const parametros = alcance === 'filtrados' ? { ...consulta } : { id };
            parametros.notas = notas && seleccionadas.includes(columnasBase[6]);
            parametros.incluirComprobante = seleccionadas.includes(columnasBase[5]);
            return recopilarPaginas((offset, limite) => listarAportesInforme({ ...parametros, offset, limite }), { vigente });
        }
    });
}
