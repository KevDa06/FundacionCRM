import { tienePermiso } from '../../utils/permissions.js';
import { escaparHTML as e } from '../../utils/formatters.js';
import { descargarInforme } from './archivos.js';

export function montarExportacion(contenedor, { nombre, columnas, alcances, leerFilas, permiteAgrupar = false }) {
    contenedor.replaceChildren();
    if (!tienePermiso('exportar_excel')) return;
    contenedor.innerHTML = `
        <details class="border border-line rounded-lg p-3">
            <summary class="cursor-pointer font-semibold text-link">Exportar informe</summary>
            <form class="mt-3 space-y-3">
                <div class="flex flex-wrap gap-3">
                    <label class="text-sm">Formato
                        <select name="formato" class="ui-select"><option value="xlsx">Excel</option><option value="csv">CSV</option></select>
                    </label>
                    <label class="text-sm max-w-full">Registros
                        <select name="alcance" class="ui-select max-w-full">${Object.entries(alcances).map(([valor, etiqueta]) =>
                            `<option value="${e(valor)}">${e(etiqueta)}</option>`).join('')}</select>
                    </label>
                    ${permiteAgrupar ? `<label class="text-sm">Agrupación
                        <select name="agrupacion" class="ui-select"><option value="">Sin agrupar</option><option value="moneda">Por moneda</option></select>
                    </label>` : ''}
                </div>
                <fieldset class="flex flex-wrap gap-x-4 gap-y-2">
                    <legend class="text-sm font-semibold mb-1">Columnas</legend>
                    ${columnas.map(({ titulo, opcional }, i) => `<label class="text-sm inline-flex gap-1 items-center">
                        <input type="checkbox" name="columna" value="${i}" ${opcional ? '' : 'checked'}> ${e(titulo)}</label>`).join('')}
                </fieldset>
                <button type="submit" class="btn btn-secondary btn-sm">Descargar informe</button>
                <p class="text-sm text-muted" role="status"></p>
            </form>
        </details>`;
    const form = contenedor.querySelector('form');
    form.addEventListener('submit', async event => {
        event.preventDefault();
        const datos = new FormData(form);
        const estado = form.querySelector('[role=status]');
        const boton = form.querySelector('button');
        const seleccionadas = datos.getAll('columna').map(i => columnas[Number(i)]);
        if (!seleccionadas.length) {
            estado.textContent = 'Selecciona al menos una columna.';
            return;
        }
        boton.disabled = true;
        estado.textContent = 'Preparando informe…';
        try {
            await descargarInforme({
                nombre, formato: datos.get('formato'), columnas: seleccionadas,
                agruparPorMoneda: datos.get('agrupacion') === 'moneda',
                leerFilas: vigente => leerFilas(datos.get('alcance'), vigente, seleccionadas)
            });
            estado.textContent = 'Descarga iniciada.';
        } catch (error) {
            estado.textContent = error instanceof Error ? error.message : 'No se pudo preparar el informe.';
        } finally {
            boton.disabled = false;
        }
    });
}
