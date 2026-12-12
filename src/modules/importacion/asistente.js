import { getSesionEpoch, permiteDescargarInforme } from '../../services/auth.js';
import { store } from '../../state/store.js';
import { listar as listarDestinaciones } from '../../services/destinacionesService.js';
import { tienePermiso } from '../../utils/permissions.js';
import { escaparHTML as e } from '../../utils/formatters.js';
import { descargarInforme } from '../exportacion/archivos.js';
import { idImportacion } from './conciliacion.js';
import { hojasImportacion, MODOS_IMPORTACION, sugerirCorrespondencia } from './definiciones.js';
import { descargarPlantillaNueva, VERSION_PLANTILLAS } from './plantillas.js';
import { aplicarCorrespondencia, guardarAltas, guardarCambios, guardarLotes, prepararActualizaciones,
    prepararAltas, prepararAportes } from './preparacion.js';

const pasos = ['Tipo de importación', 'Plantilla', 'Cargar archivo', 'Correspondencia de columnas',
    'Validación', 'Vista previa', 'Confirmación', 'Resultados'];

let limpiar = () => {};

export function limpiarAsistenteImportacion() {
    limpiar();
}

export function instalarAsistenteImportacion(onCompletado) {
    const dialogo = document.getElementById('asistente-importacion');
    if (!dialogo) return;
    const titulo = dialogo.querySelector('h2');
    const salida = dialogo.querySelector('[data-contenido]');
    const estado = dialogo.querySelector('[role=status]');
    const avanzar = dialogo.querySelector('[data-avanzar]');
    const atras = dialogo.querySelector('[data-atras]');
    const cerrar = dialogo.querySelector('[data-cerrar]');
    let numeroFlujo = 0;
    let trabajador;
    let trabajo;
    let ocupado = false;
    let sesion;
    let tipo;
    let paso;
    let tablas;
    let definiciones;
    let resultados;
    let listadoErrores;
    let mensajeFinal;
    let nombreArchivo;
    let correspondencias;
    let referencia;
    let modoAnterior;

    function vigente() {
        return dialogo.open && sesion === getSesionEpoch() && tienePermiso('importar_donaciones');
    }
    function verificar() {
        if (!vigente()) throw new Error('La sesión cambió durante la importación.');
    }
    function resetear() {
        numeroFlujo++;
        trabajador?.terminate();
        trabajador = null;
        trabajo?.reject(new Error('Lectura cancelada.'));
        trabajo = null;
        ocupado = false;
        tablas = null;
        definiciones = null;
        resultados = null;
        listadoErrores = [];
        nombreArchivo = '';
        mensajeFinal = '';
        correspondencias = {};
        referencia = '';
        modoAnterior = '';
        salida.replaceChildren();
        estado.replaceChildren();
    }
    limpiar = () => {
        resetear();
        if (dialogo.open) dialogo.close();
    };
    dialogo.addEventListener('close', () => { if (!dialogo.open) resetear(); });
    dialogo.addEventListener('cancel', event => { if (ocupado) event.preventDefault(); });
    cerrar.onclick = () => { dialogo.close(); };
    for (const boton of document.querySelectorAll('[data-abrir-asistente]')) {
        boton.addEventListener('click', () => {
            if (!tienePermiso('importar_donaciones') || dialogo.open) return;
            resetear();
            sesion = getSesionEpoch();
            tipo = boton.dataset.abrirAsistente || 'donantes';
            paso = 1;
            dialogo.showModal();
            renderizar();
        });
    }

    const tablaPorHoja = nombre => tablas[nombre] || tablas.principal;
    const describir = (hoja, fila, campo, motivo) => ({ hoja, fila, campo, motivo });
    function tablaErrores() {
        if (!listadoErrores.length) return '<p class="text-sm text-muted">No se detectaron filas rechazadas.</p>';
        return `<p class="text-sm">${listadoErrores.length} observaciones de error. La tabla muestra hasta 25.</p>
            <div class="overflow-x-auto" tabindex="0" role="region" aria-label="Errores por fila">
                <table class="w-full text-sm text-left divide-y divide-line"><thead><tr>
                    <th scope="col" class="p-2">Hoja</th><th scope="col" class="p-2">Fila</th>
                    <th scope="col" class="p-2">Campo</th><th scope="col" class="p-2">Motivo</th>
                </tr></thead><tbody>${listadoErrores.slice(0, 25).map(r => `<tr>
                    <td class="p-2">${e(r.hoja)}</td><td class="p-2">${e(r.fila)}</td><td class="p-2">${e(r.campo)}</td><td class="p-2">${e(r.motivo)}</td>
                </tr>`).join('')}</tbody></table>
            </div>
            <button class="btn btn-secondary btn-sm" type="button" data-exportar-errores>Descargar informe de errores (CSV)</button>`;
    }

    function renderizar() {
        titulo.textContent = `Paso ${paso} de 8 · ${pasos[paso - 1]}`;
        estado.textContent = '';
        avanzar.hidden = paso === 8;
        avanzar.disabled = false;
        avanzar.textContent = paso === 4 ? 'Validar datos' : paso === 7 ? 'Confirmar y guardar' : 'Continuar';
        atras.hidden = paso <= 1 || paso === 8;
        cerrar.disabled = false;
        if (paso === 1) salida.innerHTML = `
            <label class="block text-sm">¿Qué quieres importar?
                <select data-tipo class="ui-select ml-2">${Object.entries(MODOS_IMPORTACION).map(([k, v]) =>
                    `<option value="${k}" ${tipo === k ? 'selected' : ''}>${e(v)}</option>`).join('')}</select>
            </label>`;
        if (paso === 2) salida.innerHTML = `
            <p class="text-sm">Usa la plantilla ${VERSION_PLANTILLAS}, con instrucciones y ejemplos ficticios. Puedes continuar con un archivo anterior y relacionar sus columnas.</p>
            <div class="flex flex-wrap gap-2">
                <button class="btn btn-secondary" type="button" data-plantilla="xlsx">Descargar plantilla XLSX</button>
                ${tipo === 'combinado' ? '' : '<button class="btn btn-secondary" type="button" data-plantilla="csv">Descargar plantilla CSV</button>'}
            </div>`;
        if (paso === 3) salida.innerHTML = `
            <label class="block text-sm font-semibold">Archivo
                <input type="file" data-archivo class="ui-input w-full mt-2" accept="${tipo === 'combinado' ? '.xlsx' : '.csv,.xlsx'}">
            </label>
            <p class="text-sm text-muted">Hasta 10 MiB y 1000 filas por hoja. Usa documentos como texto y pega únicamente valores.</p>
            ${tablas ? `<p class="text-sm">Archivo cargado: ${e(nombreArchivo)}</p>` : ''}`;
        if (paso === 4) salida.innerHTML = Object.entries(definiciones).map(([hoja, campos]) => {
            const tabla = tablaPorHoja(hoja);
            const sugeridos = correspondencias[hoja] || sugerirCorrespondencia(campos, tabla.cabeceras);
            return `<fieldset class="border border-line p-3 rounded-lg">
                <legend class="text-sm font-bold">${e(hoja)}</legend>
                <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">${campos.map((c, i) => `<label class="block text-sm">
                    ${e(c.nombre.replaceAll('_', ' '))}${c.requerido ? ' *' : ''}
                    <select class="ui-select block w-full" data-hoja="${e(hoja)}" data-campo="${i}">
                        <option value="-1">Sin columna</option>
                        ${tabla.cabeceras.map((cabecera, indice) =>
                            `<option value="${indice}" ${indice === sugeridos[i] ? 'selected' : ''}>${e(cabecera || 'Columna ' + (indice + 1))}</option>`).join('')}
                    </select></label>`).join('')}</div>
                </fieldset>`;
        }).join('');
        if (paso === 5) salida.innerHTML = `
            <p class="text-sm font-semibold">${resultados.total} filas elegibles para procesar.</p>${tablaErrores()}`;
        if (paso === 6) {
            salida.innerHTML = `
                <p class="text-sm">Muestra de hasta 20 filas por tipo. Las coincidencias entre aportes requieren revisión.</p>
                <ul class="text-sm list-disc pl-5 space-y-1">
                    ${resultados.altas.candidatos.slice(0, 20).map(r =>
                        `<li>Donantes, fila ${r.fila}: ${e(r.payload.nombre)}${r.previo ? ' · ya procesada' : ''}</li>`).join('')}
                    ${resultados.aportes.candidatos.slice(0, 20).map(r =>
                        `<li>Donaciones, fila ${r.fila}: ${e(r.payload.fecha)} · ${e(r.payload.monto)} ${e(r.payload.moneda_aporte)} · ${e(r.payload.destinacion || 'Sin destinación')} ${e(r.warnings.join(' '))}</li>`).join('')}
                    ${resultados.cambios.slice(0, 20).map(r =>
                        `<li>Actualizar, fila ${r.fila}, documento ${e(r.documento)}: ${e(Object.entries(r.payload)
                            .map(([k, v]) => k + ' de ' + (r.antes[k] || 'vacío') + ' a ' + v).join(', ') || 'Sin cambios')}</li>`).join('')}
                </ul>`;
        }
        if (paso === 7) salida.innerHTML = `
            <p class="text-sm">Se procesarán hasta ${resultados.total} filas elegibles. Confirma después de revisar la vista previa.</p>
            ${resultados.aportes.candidatos.length ? `
                <label class="block text-sm">Referencia del lote (opcional)
                    <input data-referencia class="ui-input block" maxlength="80" value="${e(referencia)}">
                </label>
                <p class="text-sm text-muted">Usa la misma referencia y el mismo archivo al reintentar. Usa otra referencia para aportes de un lote distinto que tenga el mismo contenido.</p>
                <label class="block text-sm">Coincidencias con importaciones anteriores
                    <select data-modo-anterior class="ui-select block">
                        <option value="">Solicitar decisión si se detectan coincidencias</option>
                        <option value="reanudar" ${modoAnterior === 'reanudar' ? 'selected' : ''}>Reanudar el lote anterior</option>
                        <option value="nuevo" ${modoAnterior === 'nuevo' ? 'selected' : ''}>Registrar como un lote nuevo</option>
                    </select>
                </label>` : ''}
            <label class="flex items-start gap-2 text-sm"><input data-confirmar type="checkbox">
                Confirmo el procesamiento de las filas elegibles y, si corresponde, los cambios mostrados en la vista previa.</label>`;
        if (paso === 8) {
            salida.innerHTML = `<p class="text-sm font-semibold">${e(mensajeFinal)}</p>${tablaErrores()}
                <button data-reiniciar class="btn btn-secondary" type="button">Nueva importación</button>`;
        }
        if (paso === 5 || paso === 6) avanzar.disabled = resultados.total === 0;
        titulo.focus();
    }
    function leer(archivo) {
        trabajador = new Worker(new URL('../archivosWorker.js', import.meta.url), { type: 'module' });
        return new Promise((resolve, reject) => {
            trabajo = { reject };
            trabajador.onmessage = ({ data }) => data.error ? reject(new Error(data.error)) : resolve(data.resultado);
            trabajador.onerror = () => reject(new Error('El lector del archivo no pudo iniciarse.'));
            trabajador.postMessage({ operacion: 'importar', archivo, tipo });
        }).finally(() => {
            trabajador?.terminate();
            trabajador = null;
            trabajo = null;
        });
    }
    async function cargarCatalogo(comprobar = verificar) {
        const catalogo = await listarDestinaciones();
        comprobar();
        if (catalogo.error) throw new Error('No se pudo verificar el catálogo de destinaciones.');
        return catalogo.data.map(d => d.nombre);
    }

    async function preparar(comprobar) {
        const registros = {};
        let catalogo = [];
        let fuente = null;
        listadoErrores = [];
        for (const [hoja, campos] of Object.entries(definiciones)) {
            const seleccion = [...salida.querySelectorAll('[data-campo]')].filter(s => s.dataset.hoja === hoja).map(s => Number(s.value));
            correspondencias[hoja] = seleccion;
            const mapeo = aplicarCorrespondencia(tablaPorHoja(hoja), campos, seleccion, hoja);
            registros[hoja] = mapeo.registros;
            listadoErrores.push(...mapeo.errores);
        }
        if (registros.Donaciones) {
            fuente = JSON.stringify({ correspondencia: correspondencias.Donaciones, tabla: tablaPorHoja('Donaciones') });
            catalogo = await cargarCatalogo(comprobar);
            for (const [i, r] of registros.Donaciones.entries()) {
                if (r?.Destinacion && !catalogo.some(d => d.toLowerCase() === r.Destinacion.toLowerCase())) {
                    listadoErrores.push(describir('Donaciones', i + 2, 'Destinacion', 'La destinación no está disponible.'));
                    registros.Donaciones[i] = null;
                }
            }
        }
        const donantes = store.globalDonantes;
        const altas = await prepararAltas(registros.Donantes || [], donantes);
        comprobar();
        const actualizaciones = prepararActualizaciones(registros.Actualizar || [], donantes);
        const aportes = prepararAportes(registros.Donaciones || [], [...donantes, ...altas.candidatos.map(r => r.payload)],
            store.globalDonaciones, catalogo);
        listadoErrores.push(...altas.errores, ...actualizaciones.errores, ...aportes.errores);
        const total = altas.candidatos.length + actualizaciones.cambios.length + aportes.candidatos.length;
        return { altas, aportes, cambios: actualizaciones.cambios, total, fuente };
    }

    async function guardar(comprobar) {
        if (!await permiteDescargarInforme(sesion, 'importar_donaciones')) throw new Error('Verifica la sesión y el permiso de importación.');
        comprobar();
        const { altas, cambios, aportes, fuente } = resultados;
        const catalogo = aportes.candidatos.length ? await cargarCatalogo(comprobar) : [];
        const origen = await idImportacion('archivo-donaciones-v2', [fuente, referencia]);
        comprobar();
        const { confirmados, nuevas } = await guardarAltas(altas.candidatos, comprobar, listadoErrores);
        const actualizadas = await guardarCambios(cambios, comprobar, listadoErrores);
        const recordatorios = altas.recordatorios.filter(r => confirmados.has(r.payload.donante_id));
        const agenda = await guardarLotes('recordatorios', recordatorios, null, comprobar, listadoErrores);
        const idsAlta = new Set(altas.candidatos.map(d => d.payload.id));
        const donaciones = aportes.candidatos.filter(r => {
            const d = r.payload;
            if (idsAlta.has(d.donante_id) && !confirmados.has(d.donante_id)) {
                listadoErrores.push(describir('Donaciones', r.fila, 'Documento_Donante', 'No se confirmó el alta relacionada.'));
                return false;
            }
            if (d.destinacion && !catalogo.includes(d.destinacion)) {
                listadoErrores.push(describir('Donaciones', r.fila, 'Destinacion', 'La destinación dejó de estar disponible.'));
                return false;
            }
            return true;
        });
        const aportesGuardados = await guardarLotes('donaciones', donaciones, { origen, modoAnterior }, comprobar, listadoErrores);
        comprobar();
        return `Altas confirmadas: ${confirmados.size} (${nuevas} nuevas). Cambios aplicados: ${actualizadas}. Donaciones confirmadas: ${aportesGuardados.confirmadas}. Recordatorios confirmados: ${agenda.confirmadas}.`;
    }

    avanzar.onclick = async () => {
        if (ocupado || !vigente()) return;
        ocupado = true;
        avanzar.disabled = true;
        atras.disabled = true;
        cerrar.disabled = true;
        const flujo = numeroFlujo;
        const coincide = () => flujo === numeroFlujo && vigente();
        const comprobar = () => {
            if (!coincide()) throw new Error('La sesión cambió durante la importación.');
        };
        try {
            if (paso === 1) {
                tipo = salida.querySelector('[data-tipo]').value;
                definiciones = hojasImportacion(tipo, store.globalDestinaciones);
            }
            if (paso === 3) {
                const archivo = salida.querySelector('[data-archivo]').files[0];
                if (archivo) {
                    estado.textContent = 'Leyendo el archivo…';
                    tablas = await leer(archivo);
                    comprobar();
                    nombreArchivo = archivo.name;
                    correspondencias = {};
                }
                if (!tablas) throw new Error('Selecciona un archivo.');
            }
            if (paso === 4) {
                estado.textContent = 'Validando registros…';
                resultados = await preparar(comprobar);
            }
            if (paso === 7) {
                if (!salida.querySelector('[data-confirmar]').checked) throw new Error('Marca la casilla de confirmación.');
                referencia = salida.querySelector('[data-referencia]')?.value.trim() || '';
                modoAnterior = salida.querySelector('[data-modo-anterior]')?.value || '';
                estado.textContent = 'Guardando y conciliando los registros…';
                try {
                    mensajeFinal = await guardar(comprobar);
                } catch (error) {
                    if (!coincide()) throw error;
                    mensajeFinal = 'El proceso se interrumpió. Puede haber registros guardados. Reintenta con el mismo archivo y referencia.';
                }
                comprobar();
                await onCompletado?.();
            }
            comprobar();
            paso++;
            renderizar();
        } catch (error) {
            if (coincide()) estado.textContent = error instanceof Error ? error.message : 'La operación no pudo completarse.';
        } finally {
            if (flujo === numeroFlujo) {
                ocupado = false;
                atras.disabled = false;
                cerrar.disabled = false;
                avanzar.disabled = (paso === 5 || paso === 6) && !resultados?.total;
            }
        }
    };
    atras.onclick = () => {
        if (ocupado || paso <= 1) return;
        if (paso === 2) resetear();
        paso--;
        renderizar();
    };
    salida.addEventListener('click', async event => {
        const boton = event.target.closest('button');
        if (!boton || !vigente()) return;
        if (boton.matches('[data-reiniciar]')) {
            resetear();
            paso = 1;
            renderizar();
        }
        try {
            if (boton.dataset.plantilla) await descargarPlantillaNueva(tipo, store.globalDestinaciones, boton.dataset.plantilla, verificar);
            if (boton.matches('[data-exportar-errores]')) {
                const columnas = [['Hoja', 'hoja'], ['Fila', 'fila'], ['Campo', 'campo'], ['Motivo', 'motivo']]
                    .map(([titulo, k]) => ({ titulo, valor: fila => fila[k] }));
                const errores = listadoErrores.slice();
                await descargarInforme({ nombre: 'Errores_importacion_CRM', formato: 'csv', columnas, leerFilas: () => errores });
            }
        } catch {
            if (vigente()) estado.textContent = 'No se pudo preparar la descarga.';
        }
    });
}
