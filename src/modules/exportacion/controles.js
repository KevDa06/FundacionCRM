import { tienePermiso } from '../../utils/permissions.js';
import { escaparHTML as e } from '../../utils/formatters.js';
import { descargarInforme } from './archivos.js';

export function montarExportacion(contenedor, {
    nombre, columnas, alcances, leerFilas, leerHojas, hojasCsv = [], seleccion, permiteAgrupar = false
}) {
    contenedor.replaceChildren();
    if (!tienePermiso('exportar_excel')) return;
    const porModulo = hojasCsv.length > 0;
    const formulario = `
        <form class="space-y-3">
            <div class="flex flex-wrap items-end gap-3">
                <label class="text-sm">Formato
                    <select name="formato" class="ui-select">
                        <option value="xlsx">${porModulo ? 'Excel · todas las hojas' : 'Excel'}</option>
                        <option value="csv">${porModulo ? 'CSV · una hoja' : 'CSV'}</option>
                    </select>
                </label>
                ${porModulo ? `<label class="text-sm" data-hoja-csv hidden>Hoja para CSV
                    <select name="hoja" class="ui-select">${hojasCsv.map(({ clave, nombre }) =>
                        `<option value="${e(clave)}">${e(nombre)}</option>`).join('')}</select>
                </label>` : ''}
                <label class="text-sm max-w-full">Registros
                    <select name="alcance" class="ui-select max-w-full">${Object.entries(alcances).map(([valor, etiqueta]) =>
                        `<option value="${e(valor)}">${e(etiqueta)}</option>`).join('')}</select>
                </label>
                ${permiteAgrupar ? `<label class="text-sm">Agrupación
                    <select name="agrupacion" class="ui-select"><option value="">Sin agrupar</option><option value="moneda">Por moneda</option></select>
                </label>` : ''}
            </div>
            ${seleccion ? '<div data-espacio-seleccion hidden></div>' : ''}
            ${porModulo
                ? '<details class="border border-line rounded-lg p-3"><summary class="cursor-pointer font-semibold text-link">Personalizar columnas</summary><div data-columnas class="mt-2"></div></details>'
                : '<div data-columnas></div>'}
            <button type="submit" class="btn ${porModulo ? 'btn-primary' : 'btn-secondary btn-sm'}">Descargar informe</button>
            <p class="text-sm text-muted" role="status"></p>
        </form>`;
    contenedor.innerHTML = porModulo ? formulario : `
        <details class="border border-line rounded-lg p-3">
            <summary class="cursor-pointer font-semibold text-link">Exportar informe</summary>
            <div class="mt-3">${formulario}</div>
        </details>`;

    const form = contenedor.querySelector('form');
    const estado = form.querySelector('p[role=status]');
    const formato = form.elements.formato;
    const hoja = form.elements.hoja;
    const agrupacion = form.elements.agrupacion;
    const boton = form.querySelector('[type=submit]');
    const columnasEl = form.querySelector('[data-columnas]');
    let columnasVisibles;
    const recordadas = new Map();
    function actualizarOpciones() {
        const esCsv = formato.value === 'csv';
        const activa = esCsv && hojasCsv.find(opcion => opcion.clave === hoja?.value);
        const hojaEl = form.querySelector('[data-hoja-csv]');
        if (hojaEl) hojaEl.hidden = !esCsv;
        if (agrupacion) agrupacion.disabled = Boolean(activa && activa.agrupar === false);
        const nuevas = activa?.columnas || columnas;
        if (columnasVisibles === nuevas) return;
        if (columnasVisibles) {
            recordadas.set(columnasVisibles, new Set(new FormData(form).getAll('columna').map(Number)));
        }
        columnasVisibles = nuevas;
        const marcadas = recordadas.get(nuevas);
        columnasEl.innerHTML = `<fieldset class="flex flex-wrap gap-x-4 gap-y-2">
            <legend class="text-sm font-semibold mb-1">Columnas</legend>
            ${nuevas.map(({ titulo, opcional }, i) => `<label class="text-sm inline-flex gap-1 items-center">
                <input type="checkbox" name="columna" value="${i}" ${(marcadas?.has(i) ?? !opcional) ? 'checked' : ''}> ${e(titulo)}</label>`).join('')}
        </fieldset>`;
    }
    if (seleccion) {
        const espacio = form.querySelector('[data-espacio-seleccion]');
        seleccion.open = false;
        espacio.append(seleccion);
        form.elements.alcance.addEventListener('change', () => {
            espacio.hidden = form.elements.alcance.value !== 'seleccionados';
            seleccion.open = !espacio.hidden;
        });
    }
    formato.addEventListener('change', actualizarOpciones);
    hoja?.addEventListener('change', actualizarOpciones);
    actualizarOpciones();

    form.addEventListener('submit', async event => {
        event.preventDefault();
        const datos = new FormData(form);
        const seleccionadas = datos.getAll('columna').map(i => columnasVisibles[Number(i)]);
        if (!seleccionadas.length) {
            estado.textContent = 'Selecciona al menos una columna.';
            return;
        }
        boton.disabled = true;
        estado.textContent = 'Preparando informe…';
        const formato = datos.get('formato');
        const alcance = datos.get('alcance');
        const hojaCsv = formato === 'csv' ? datos.get('hoja') : null;
        const agruparPorMoneda = datos.get('agrupacion') === 'moneda';
        try {
            await descargarInforme({
                nombre: hojaCsv ? nombre + '_' + hojaCsv : nombre, formato, columnas: seleccionadas, agruparPorMoneda,
                leerFilas: vigente => leerFilas(alcance, vigente, seleccionadas),
                leerHojas: leerHojas && (vigente => leerHojas({
                    alcance, vigente, columnas: seleccionadas, hojaCsv,
                    agrupar: agruparPorMoneda
                }))
            });
            estado.textContent = 'Descarga iniciada.';
        } catch (error) {
            estado.textContent = error instanceof Error ? error.message : 'No se pudo preparar el informe.';
        } finally {
            boton.disabled = false;
        }
    });
}
