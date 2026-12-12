/**
 * Módulo Donaciones
 * Registro, actualización y auditoría de transacciones financieras de recaudación, recibos e impresión.
 */
import { getSesionEpoch, permiteDescargarInforme } from '../../services/auth.js';
import { rotularFila } from '../../components/table.js';
import { store } from '../../state/store.js';
import * as donacionesService from '../../services/donacionesService.js';
import { clasificarErrorSupabase } from '../../utils/supabaseErrors.js';
import { escapeHTML, escaparHTML, formatearMonedaEstatica, formatearMoneda, normalizarACOP, normalizarDocumento } from '../../utils/formatters.js';
import { fechaCortaCO, obtenerFechaActualLocal, esFechaValida, esFechaFutura } from '../../utils/dates.js';
import { tienePermiso } from '../../utils/permissions.js';
import { mostrarNotificacion } from '../../components/toast.js';
import { cerrarModal, capturarEstadoInicialFormulario } from '../../components/modal.js';
import { crearBotonNombreDonanteHTML } from '../../utils/ui.js';
import {
    construirChipsDonaciones,
    renderizarChipsFiltros
} from '../../utils/filtros.js';
import { actualizarKPIs, renderizarGraficos } from '../dashboard/index.js';
import {
    renderizarControlesPaginacion,
    REGISTROS_POR_PAGINA_DEFAULT
} from '../../utils/paginacion.js';
import {
    crearAvatarInicialesHTML,
    renderizarSkeletonTabla,
    mostrarErrorCampo,
    limpiarErroresFormulario,
    actualizarEstadoBotonLimpiar
} from '../../components/ui/helpers.js';

let paginaActualDonaciones = 1;
let consultaDonacionesSeq = 0;

function actualizarIndicadoresOrdenDonaciones(ordenActual = 'fecha_desc') {
    if (typeof document === 'undefined') return;
    const tablaWrap = document.getElementById('tabla-donaciones-wrap');
    const botones = tablaWrap?.querySelectorAll?.('.ui-th-sort[data-sort-col]') || [];
    const [campoActivo, dirActiva] = String(ordenActual || 'fecha_desc').split('_');

    botones.forEach((btn) => {
        const col = btn.getAttribute('data-sort-col');
        const esActivo = col === campoActivo;
        btn.setAttribute('data-sort-active', esActivo ? 'true' : 'false');
        const header = btn.closest?.('th');
        if (esActivo) header?.setAttribute('aria-sort', dirActiva === 'asc' ? 'ascending' : 'descending');
        else header?.removeAttribute('aria-sort');
        const icono = btn.querySelector?.('i');
        if (icono) {
            if (!esActivo) {
                icono.className = 'fa-solid fa-sort text-xs text-muted';
            } else if (dirActiva === 'asc') {
                icono.className = 'fa-solid fa-sort-up text-xs text-link';
            } else {
                icono.className = 'fa-solid fa-sort-down text-xs text-link';
            }
        }
    });
}

export function toggleFiltrosAvanzadosDonaciones(forzarEstado = null) {
    if (typeof document === 'undefined') return;
    const panel = document.getElementById('donaciones-filtros-avanzados');
    const btn = document.getElementById('btn-toggle-filtros-avanzados-donaciones');
    if (!panel) return;
    const mostrar = forzarEstado !== null ? Boolean(forzarEstado) : panel.classList.contains('hidden');
    panel.classList.toggle('hidden', !mostrar);
    if (btn) {
        btn.setAttribute('aria-expanded', mostrar ? 'true' : 'false');
        btn.classList.toggle('bg-info', mostrar);
        btn.classList.toggle('border-link', mostrar);
        btn.classList.toggle('text-link', mostrar);
    }
}

export function ordenarDonacionesPorColumna(campo = 'fecha') {
    if (typeof document === 'undefined') return;
    const selectOrden = document.getElementById('orden-donaciones');
    if (!selectOrden) return;

    const actual = String(selectOrden.value || 'fecha_desc');
    let siguiente = `${campo}_desc`;
    if (campo === 'fecha') {
        siguiente = actual === 'fecha_desc' ? 'fecha_asc' : 'fecha_desc';
    } else if (campo === 'monto') {
        siguiente = actual === 'monto_desc' ? 'monto_asc' : 'monto_desc';
    }

    const existeOpcion = Array.from(selectOrden.options || []).some(opt => opt.value === siguiente);
    if (existeOpcion) {
        selectOrden.value = siguiente;
    }
    paginaActualDonaciones = 1;
    return renderizarTablaDonaciones();
}

export function limpiarBusquedaDonaciones() {
    if (typeof document === 'undefined') return;
    const input = document.getElementById('buscar-donacion');
    if (input) {
        input.value = '';
        input.focus?.();
    }
    actualizarEstadoBotonLimpiar('buscar-donacion', 'btn-limpiar-buscar-donacion');
    paginaActualDonaciones = 1;
    return renderizarTablaDonaciones();
}

export function resetearPaginacionDonaciones() {
    consultaDonacionesSeq++;
    comboboxOpcionesActuales = [];
    comboboxOpcionesFiltradas = [];
    comboboxIndiceActivo = -1;
    comboboxAbierto = false;
    paginaActualDonaciones = 1;
}

export function cambiarPaginaDonaciones(nuevaPagina) {
    const p = parseInt(nuevaPagina, 10);
    paginaActualDonaciones = Number.isFinite(p) && p >= 1 ? p : 1;
    return renderizarTablaDonaciones();
}

let comboboxOpcionesActuales = [];
let comboboxOpcionesFiltradas = [];
let comboboxIndiceActivo = -1;
let comboboxAbierto = false;
let comboboxDocListenerRegistrado = false;

export function normalizarTextoBusqueda(texto = '') {
    return String(texto || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

export function formatearEtiquetaDonante(donante) {
    if (!donante) return '';
    const nombre = donante.nombre || 'Sin nombre registrado';
    const doc = donante.documento ? ` (${donante.documento})` : ' (Sin documento)';
    const estadoExtra = donante.estado && donante.estado !== 'Activo' ? ` [${donante.estado}]` : '';
    return `${nombre}${doc}${estadoExtra}`;
}

export function obtenerOpcionesDonantesParaDonacion(donantes = [], donanteIdSeleccionado = null) {
    const lista = Array.isArray(donantes) ? donantes : [];
    const activos = lista.filter(d => d && d.estado === 'Activo');
    const opciones = [...activos];

    if (donanteIdSeleccionado) {
        const yaIncluido = activos.some(d => String(d.id) === String(donanteIdSeleccionado));
        if (!yaIncluido) {
            const donanteExistente = lista.find(d => d && String(d.id) === String(donanteIdSeleccionado));
            if (donanteExistente) {
                opciones.push(donanteExistente);
            }
        }
    }

    return opciones;
}

export function filtrarDonantesCombobox(opciones = [], termino = '') {
    const lista = Array.isArray(opciones) ? opciones : [];
    const queryNorm = normalizarTextoBusqueda(termino);
    if (!queryNorm) return lista;

    const tokens = queryNorm.split(/\s+/).filter(Boolean);
    return lista.filter(d => {
        if (!d) return false;
        const textoCombinado = normalizarTextoBusqueda(
            `${d.nombre || ''} ${d.documento || ''} ${d.correo || ''}`
        );
        return tokens.every(token => textoCombinado.includes(token));
    });
}

export function resolverCoincidenciaExactaDonante(opciones = [], termino = '') {
    const lista = Array.isArray(opciones) ? opciones : [];
    const texto = String(termino || '').trim();
    if (!texto) return null;

    const textoNorm = normalizarTextoBusqueda(texto);
    const docNorm = normalizarDocumento(texto);

    const exactos = lista.filter(d => {
        if (!d) return false;
        const etiquetaNorm = normalizarTextoBusqueda(formatearEtiquetaDonante(d));
        const nombreNorm = normalizarTextoBusqueda(d.nombre || '');
        const dDocNorm = normalizarDocumento(d.documento);
        return (
            etiquetaNorm === textoNorm ||
            (nombreNorm !== '' && nombreNorm === textoNorm) ||
            (docNorm !== '' && dDocNorm !== '' && dDocNorm === docNorm)
        );
    });

    return exactos.length === 1 ? exactos[0] : null;
}

function obtenerDonantePorId(donanteId) {
    if (!donanteId) return null;
    const target = String(donanteId);
    return comboboxOpcionesActuales.find(d => d && String(d.id) === target)
        || (Array.isArray(store.globalDonantes) ? store.globalDonantes.find(d => d && String(d.id) === target) : null);
}

function actualizarBotonLimpiarCombobox() {
    if (typeof document === 'undefined') return;
    const btnLimpiar = document.getElementById('btn-limpiar-donacion-donante');
    const buscarInput = document.getElementById('donacion-donante-buscar');
    const hiddenInput = document.getElementById('donacion-donante');
    if (!btnLimpiar) return;
    const hayTextoOValor = Boolean((buscarInput?.value || '').trim() || (hiddenInput?.value || '').trim());
    btnLimpiar.classList.toggle('hidden', !hayTextoOValor);
}

function sincronizarTextoComboboxConSeleccion(donanteIdSeleccionado = null) {
    if (typeof document === 'undefined') return;
    const hiddenInput = document.getElementById('donacion-donante');
    const buscarInput = document.getElementById('donacion-donante-buscar');
    const donante = obtenerDonantePorId(donanteIdSeleccionado);

    if (hiddenInput) {
        hiddenInput.value = donante ? String(donante.id) : (donanteIdSeleccionado ? String(donanteIdSeleccionado) : '');
    }
    if (buscarInput) {
        buscarInput.value = donante ? formatearEtiquetaDonante(donante) : '';
    }
    actualizarBotonLimpiarCombobox();
}

export function cerrarListaDonantesCombobox() {
    if (typeof document === 'undefined') return;
    const listaEl = document.getElementById('donacion-donante-lista');
    const buscarInput = document.getElementById('donacion-donante-buscar');
    const btnToggle = document.getElementById('btn-toggle-donacion-donante');
    const chevron = btnToggle?.querySelector('i');

    if (listaEl) listaEl.classList.add('hidden');
    if (buscarInput) {
        buscarInput.setAttribute('aria-expanded', 'false');
        buscarInput.removeAttribute('aria-activedescendant');
    }
    if (chevron) chevron.classList.remove('rotate-180');
    comboboxIndiceActivo = -1;
    comboboxAbierto = false;
}

function actualizarResaltadoCombobox() {
    if (typeof document === 'undefined') return;
    const listaEl = document.getElementById('donacion-donante-lista');
    const buscarInput = document.getElementById('donacion-donante-buscar');
    if (!listaEl) return;

    const items = listaEl.querySelectorAll('[role="option"]');
    items.forEach((item, idx) => {
        const esActivo = idx === comboboxIndiceActivo;
        item.classList.toggle('bg-info', esActivo);
        item.classList.toggle('text-link', esActivo);
        if (esActivo) {
            item.scrollIntoView({ block: 'nearest' });
            if (buscarInput && item.id) {
                buscarInput.setAttribute('aria-activedescendant', item.id);
            }
        }
    });
}

function renderizarListaDonantesCombobox(terminoFiltro = '') {
    if (typeof document === 'undefined') return;
    const listaEl = document.getElementById('donacion-donante-lista');
    const hiddenInput = document.getElementById('donacion-donante');
    if (!listaEl) return;

    const seleccionadoId = hiddenInput ? String(hiddenInput.value || '') : '';
    comboboxOpcionesFiltradas = filtrarDonantesCombobox(comboboxOpcionesActuales, terminoFiltro);

    if (comboboxOpcionesFiltradas.length === 0) {
        comboboxIndiceActivo = -1;
        const terminoSeguro = escaparHTML(String(terminoFiltro || '').trim());
        listaEl.innerHTML = `
            <li class="px-4 py-4 text-center text-xs text-muted">
                <div class="font-semibold text-ink mb-0.5">
                    ${terminoSeguro ? `No se encontraron donantes para "${terminoSeguro}"` : 'No hay donantes activos registrados'}
                </div>
                <div class="text-xs text-muted">Verifica el nombre o documento, o registra primero al donante en el módulo Donantes.</div>
            </li>
        `;
        return;
    }

    const idxSeleccionado = seleccionadoId
        ? comboboxOpcionesFiltradas.findIndex(d => String(d.id) === seleccionadoId)
        : -1;
    comboboxIndiceActivo = idxSeleccionado >= 0 ? idxSeleccionado : 0;

    listaEl.innerHTML = comboboxOpcionesFiltradas.map((d, idx) => {
        const idSeguro = escaparHTML(d.id);
        const esSeleccionado = seleccionadoId !== '' && String(d.id) === seleccionadoId;
        const esActivo = idx === comboboxIndiceActivo;
        const badgeEstado = d.estado && d.estado !== 'Activo'
            ? `<span class="ml-1.5 px-1.5 py-0.5 rounded text-xs font-bold bg-caution text-warning">${escaparHTML(d.estado)}</span>`
            : '';
        const docTexto = d.documento ? `Doc: ${escaparHTML(d.documento)}` : 'Sin documento';
        const contactoExtra = d.telefono ? ` • ${escaparHTML(d.telefono)}` : '';

        return `
            <li
                id="donacion-donante-opt-${idx}"
                role="option"
                aria-selected="${esSeleccionado ? 'true' : 'false'}"
                data-donante-id="${idSeguro}"
                data-option-index="${idx}"
                class="px-3.5 py-2.5 cursor-pointer flex items-center justify-between gap-2 text-sm transition-colors hover:bg-info ${esActivo ? 'bg-info text-link' : 'text-ink'}"
            >
                <div class="min-w-0 flex-1">
                    <div class="font-semibold truncate flex items-center">
                        <span class="truncate">${escaparHTML(d.nombre || 'Sin nombre registrado')}</span>
                        ${badgeEstado}
                    </div>
                    <div class="text-xs text-muted font-mono truncate">${docTexto}${contactoExtra}</div>
                </div>
                ${esSeleccionado ? '<i class="fa-solid fa-check text-xs text-link shrink-0" aria-hidden="true"></i>' : ''}
            </li>
        `;
    }).join('');

    actualizarResaltadoCombobox();
}

export function abrirListaDonantesCombobox(terminoFiltro = null) {
    if (typeof document === 'undefined') return;
    const listaEl = document.getElementById('donacion-donante-lista');
    const buscarInput = document.getElementById('donacion-donante-buscar');
    const hiddenInput = document.getElementById('donacion-donante');
    const btnToggle = document.getElementById('btn-toggle-donacion-donante');
    const chevron = btnToggle?.querySelector('i');
    if (!listaEl || !buscarInput) return;

    if (comboboxOpcionesActuales.length === 0 && Array.isArray(store.globalDonantes)) {
        comboboxOpcionesActuales = obtenerOpcionesDonantesParaDonacion(store.globalDonantes, hiddenInput?.value || null);
    }

    let filtro = terminoFiltro;
    if (filtro === null) {
        const seleccionado = obtenerDonantePorId(hiddenInput?.value || '');
        if (seleccionado && buscarInput.value.trim() === formatearEtiquetaDonante(seleccionado)) {
            filtro = '';
        } else {
            filtro = buscarInput.value || '';
        }
    }

    renderizarListaDonantesCombobox(filtro);
    listaEl.classList.remove('hidden');
    buscarInput.setAttribute('aria-expanded', 'true');
    if (chevron) chevron.classList.add('rotate-180');
    comboboxAbierto = true;
}

export function seleccionarDonanteCombobox(donanteId) {
    sincronizarTextoComboboxConSeleccion(donanteId);
    cerrarListaDonantesCombobox();
}

export function inicializarComboboxDonacion() {
    if (typeof document === 'undefined') return;
    const buscarInput = document.getElementById('donacion-donante-buscar');
    const hiddenInput = document.getElementById('donacion-donante');
    const btnToggle = document.getElementById('btn-toggle-donacion-donante');
    const btnLimpiar = document.getElementById('btn-limpiar-donacion-donante');
    const listaEl = document.getElementById('donacion-donante-lista');

    if (!buscarInput || !listaEl) return;

    if (buscarInput.dataset.comboboxInit !== '1') {
        buscarInput.dataset.comboboxInit = '1';

        buscarInput.addEventListener('focus', () => {
            abrirListaDonantesCombobox(null);
        });

        buscarInput.addEventListener('click', () => {
            if (!comboboxAbierto) {
                abrirListaDonantesCombobox(null);
            }
        });

        buscarInput.addEventListener('input', () => {
            const seleccionadoActual = obtenerDonantePorId(hiddenInput?.value || '');
            if (hiddenInput && (!seleccionadoActual || buscarInput.value !== formatearEtiquetaDonante(seleccionadoActual))) {
                hiddenInput.value = '';
            }
            actualizarBotonLimpiarCombobox();
            abrirListaDonantesCombobox(buscarInput.value);
        });

        buscarInput.addEventListener('keydown', (e) => {
            if (e.key === 'ArrowDown') {
                e.preventDefault();
                if (!comboboxAbierto) {
                    abrirListaDonantesCombobox(null);
                    return;
                }
                if (comboboxOpcionesFiltradas.length > 0) {
                    comboboxIndiceActivo = (comboboxIndiceActivo + 1) % comboboxOpcionesFiltradas.length;
                    actualizarResaltadoCombobox();
                }
            } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                if (!comboboxAbierto) {
                    abrirListaDonantesCombobox(null);
                    return;
                }
                if (comboboxOpcionesFiltradas.length > 0) {
                    comboboxIndiceActivo = comboboxIndiceActivo <= 0
                        ? comboboxOpcionesFiltradas.length - 1
                        : comboboxIndiceActivo - 1;
                    actualizarResaltadoCombobox();
                }
            } else if (e.key === 'Enter') {
                if (comboboxAbierto) {
                    e.preventDefault();
                    const elegido = comboboxOpcionesFiltradas[comboboxIndiceActivo] || comboboxOpcionesFiltradas[0];
                    if (elegido) {
                        seleccionarDonanteCombobox(elegido.id);
                    }
                }
            } else if (e.key === 'Escape') {
                if (comboboxAbierto) {
                    e.preventDefault();
                    e.stopPropagation();
                    cerrarListaDonantesCombobox();
                }
            } else if (e.key === 'Tab') {
                cerrarListaDonantesCombobox();
            }
        });

        if (btnToggle) {
            btnToggle.addEventListener('click', () => {
                if (comboboxAbierto) {
                    cerrarListaDonantesCombobox();
                } else {
                    abrirListaDonantesCombobox(null);
                    buscarInput.focus();
                }
            });
        }

        if (btnLimpiar) {
            btnLimpiar.addEventListener('click', () => {
                if (hiddenInput) hiddenInput.value = '';
                buscarInput.value = '';
                actualizarBotonLimpiarCombobox();
                abrirListaDonantesCombobox('');
                buscarInput.focus();
            });
        }

        listaEl.addEventListener('mousedown', (e) => {
            const optionEl = e.target.closest('[data-donante-id]');
            if (!optionEl) return;
            e.preventDefault();
            seleccionarDonanteCombobox(optionEl.getAttribute('data-donante-id'));
        });

        listaEl.addEventListener('mousemove', (e) => {
            const optionEl = e.target.closest('[data-option-index]');
            if (!optionEl) return;
            const idx = parseInt(optionEl.getAttribute('data-option-index'), 10);
            if (!isNaN(idx) && idx !== comboboxIndiceActivo) {
                comboboxIndiceActivo = idx;
                actualizarResaltadoCombobox();
            }
        });
    }

    if (!comboboxDocListenerRegistrado) {
        comboboxDocListenerRegistrado = true;
        document.addEventListener('mousedown', (e) => {
            const comboboxWrap = document.getElementById('donacion-donante-combobox');
            if (comboboxAbierto && comboboxWrap && !comboboxWrap.contains(e.target)) {
                cerrarListaDonantesCombobox();
            }
        });
    }
}

export function poblarSelectDonantes(donanteIdSeleccionado = undefined) {
    inicializarComboboxDonacion();

    let idEfectivo = donanteIdSeleccionado;
    if (idEfectivo === undefined) {
        const modal = typeof document !== 'undefined' ? document.getElementById('modal-donacion') : null;
        const hiddenInput = typeof document !== 'undefined' ? document.getElementById('donacion-donante') : null;
        const modalAbierto = Boolean(modal && !modal.classList.contains('hidden'));
        idEfectivo = modalAbierto && hiddenInput?.value ? hiddenInput.value : null;
    }

    comboboxOpcionesActuales = obtenerOpcionesDonantesParaDonacion(store.globalDonantes, idEfectivo);
    sincronizarTextoComboboxConSeleccion(idEfectivo);
    cerrarListaDonantesCombobox();
}

export function abrirModalDonacion(id = null, preselectedDonanteId = null) {
    if (id ? !tienePermiso('editar_donaciones') : !tienePermiso('crear_donaciones')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para registrar o modificar aportes.');
        return;
    }
    const form = document.getElementById('form-donacion');
    if (form) {
        form.reset();
        form.noValidate = true;
        limpiarErroresFormulario(form);
    }
    store.editandoDonacionId = id;

    const hoyLocal = obtenerFechaActualLocal();
    const fechaInput = document.getElementById('donacion-fecha');
    if (fechaInput) {
        fechaInput.max = hoyLocal;
    }

    const tituloEl = document.getElementById('titulo-modal-donacion');
    const btnGuardarEl = document.getElementById('btn-guardar-donacion');
    const setBtnLabel = (texto) => {
        if (!btnGuardarEl) return;
        btnGuardarEl.disabled = false;
        btnGuardarEl.classList?.remove('is-loading', 'opacity-70', 'cursor-not-allowed');
        const labelSpan = btnGuardarEl.querySelector?.('.btn-content');
        if (labelSpan) labelSpan.textContent = texto;
        else btnGuardarEl.innerText = texto;
    };

    if (id) {
        if (tituloEl) tituloEl.innerText = 'Editar donación';
        setBtnLabel('Guardar Cambios');

        const d = store.globalDonaciones.find(x => x.id === id);
        if (d) {
            poblarSelectDonantes(d.donante_id);

            const montoInput = document.getElementById('donacion-monto');
            if (montoInput) montoInput.value = d.monto;

            const monedaSelect = document.getElementById('donacion-moneda');
            if (monedaSelect) monedaSelect.value = d.moneda_aporte || 'COP';

            if (fechaInput) fechaInput.value = d.fecha || hoyLocal;

            const medioSelect = document.getElementById('donacion-medio');
            if (medioSelect) medioSelect.value = d.medio || 'Transferencia';

            const compInput = document.getElementById('donacion-comprobante');
            if (compInput) compInput.value = d.comprobante === 'S/N' ? '' : (d.comprobante || '');

            const destSelect = document.getElementById('donacion-destinacion');
            if (destSelect && d.destinacion) {
                const existe = Array.from(destSelect.options).some(opt => opt.value === d.destinacion);
                if (!existe) {
                    const opt = document.createElement('option');
                    opt.value = d.destinacion;
                    opt.textContent = d.destinacion;
                    destSelect.appendChild(opt);
                }
                destSelect.value = d.destinacion;
            }

            const notaInput = document.getElementById('donacion-nota');
            if (notaInput) notaInput.value = d.nota || '';
        } else {
            poblarSelectDonantes(null);
        }
    } else {
        if (tituloEl) tituloEl.innerText = 'Registrar donación';
        setBtnLabel('Registrar donación');
        poblarSelectDonantes(preselectedDonanteId || null);
        if (fechaInput) fechaInput.value = hoyLocal;
        const monedaSelect = document.getElementById('donacion-moneda');
        if (monedaSelect) monedaSelect.value = 'COP';
        const medioSelect = document.getElementById('donacion-medio');
        if (medioSelect) medioSelect.value = 'Transferencia';
    }

    const modal = document.getElementById('modal-donacion');
    if (modal) modal.classList.remove('hidden');
    capturarEstadoInicialFormulario('form-donacion');
}

export async function guardarDonacion() {
    const epoch = getSesionEpoch();
    if (store.editandoDonacionId ? !tienePermiso('editar_donaciones') : !tienePermiso('crear_donaciones')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'No cuentas con los permisos requeridos para registrar o modificar donaciones.');
        return;
    }
    const form = document.getElementById('form-donacion');
    if (form) {
        form.noValidate = true;
        limpiarErroresFormulario(form);
    }

    const donanteInput = document.getElementById('donacion-donante');
    const buscarDonanteInput = document.getElementById('donacion-donante-buscar');
    let donanteId = donanteInput ? donanteInput.value : '';

    if (!donanteId && buscarDonanteInput && buscarDonanteInput.value.trim() !== '') {
        const coincidencia = resolverCoincidenciaExactaDonante(comboboxOpcionesActuales, buscarDonanteInput.value);
        if (coincidencia) {
            seleccionarDonanteCombobox(coincidencia.id);
            donanteId = String(coincidencia.id);
        }
    }

    if (!donanteId) {
        if (buscarDonanteInput) mostrarErrorCampo(buscarDonanteInput, 'Selecciona un donante válido de la lista.');
        mostrarNotificacion('alerta', 'Faltan Datos', 'Debes seleccionar un donante de la lista.');
        if (buscarDonanteInput) {
            buscarDonanteInput.focus();
            abrirListaDonantesCombobox(buscarDonanteInput.value || '');
        }
        return;
    }

    const montoInput = document.getElementById('donacion-monto');
    const montoVal = parseFloat(montoInput ? montoInput.value : '');
    if (isNaN(montoVal) || montoVal <= 0) {
        if (montoInput) mostrarErrorCampo(montoInput, 'Ingresa un monto mayor a 0.');
        return mostrarNotificacion('alerta', 'Monto Inválido', 'El monto de la donación debe ser un número mayor a 0.');
    }

    const inputFecha = document.getElementById('donacion-fecha');
    const fechaVal = inputFecha && inputFecha.value ? inputFecha.value.trim() : '';
    if (!fechaVal) {
        if (inputFecha) mostrarErrorCampo(inputFecha, 'Indica la fecha de recepción.');
        return mostrarNotificacion('alerta', 'Faltan Datos', 'Debes indicar la fecha de recepción.');
    }

    if (!esFechaValida(fechaVal)) {
        if (inputFecha) mostrarErrorCampo(inputFecha, 'Fecha no válida.');
        mostrarNotificacion('alerta', 'Fecha Inválida', 'Ingresa una fecha de donación válida.');
        if (inputFecha) {
            inputFecha.focus();
            if (typeof inputFecha.select === 'function') inputFecha.select();
        }
        return;
    }

    if (esFechaFutura(fechaVal)) {
        if (inputFecha) mostrarErrorCampo(inputFecha, 'La fecha no puede ser futura.');
        mostrarNotificacion('alerta', 'Fecha Inválida', 'La fecha de donación no puede ser futura.');
        if (inputFecha) {
            inputFecha.focus();
            if (typeof inputFecha.select === 'function') inputFecha.select();
        }
        return;
    }

    const destSelect = document.getElementById('donacion-destinacion');
    const destinacionVal = destSelect ? destSelect.value : '';
    if (!destinacionVal) {
        if (destSelect) mostrarErrorCampo(destSelect, 'Selecciona una destinación.');
        return mostrarNotificacion('alerta', 'Faltan Datos', 'Debes seleccionar una destinación.');
    }

    if (store.guardandoDonacion) return;
    store.guardandoDonacion = true;

    const btnGuardar = document.getElementById('btn-guardar-donacion');
    const labelSpan = btnGuardar?.querySelector?.('.btn-content');
    const textoOriginal = labelSpan ? labelSpan.textContent : (btnGuardar ? btnGuardar.innerText : (store.editandoDonacionId ? 'Guardar Cambios' : 'Registrar donación'));
    if (btnGuardar) {
        btnGuardar.setAttribute?.('aria-busy', 'true');
        btnGuardar.disabled = true;
        if (labelSpan) {
            btnGuardar.classList?.add('is-loading');
        } else {
            btnGuardar.classList?.add('opacity-70', 'cursor-not-allowed');
            btnGuardar.innerText = 'Guardando...';
        }
    }

    const payload = {
        donante_id: donanteId,
        monto: montoVal,
        moneda_aporte: document.getElementById('donacion-moneda').value || 'COP',
        fecha: fechaVal,
        medio: document.getElementById('donacion-medio').value || 'Transferencia',
        comprobante: (document.getElementById('donacion-comprobante').value || '').trim() || 'S/N',
        destinacion: destinacionVal,
        nota: (document.getElementById('donacion-nota').value || '').trim()
    };

    try {
        if (store.editandoDonacionId) {
            const { error } = await donacionesService.actualizar(store.editandoDonacionId, payload);
            if (epoch !== getSesionEpoch()) return;
            if (error) {
                const infoError = clasificarErrorSupabase(error);
                return mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
            }
            cerrarModal('modal-donacion', true);
            mostrarNotificacion('exito', 'Donación Actualizada', 'Los cambios han sido guardados correctamente en la base de datos.');
        } else {
            const { error } = await donacionesService.insertar([payload]);
            if (epoch !== getSesionEpoch()) return;
            if (error) {
                const infoError = clasificarErrorSupabase(error);
                return mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
            }
            cerrarModal('modal-donacion', true);
            mostrarNotificacion('exito', 'Aporte Aprobado', 'Se insertó en la base de datos.');
        }

        if (window.cargarDatosSupabase) {
            await window.cargarDatosSupabase();
        }
    } catch (err) {
        if (epoch !== getSesionEpoch()) return;
        const infoError = clasificarErrorSupabase(err);
        mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
    } finally {
        store.guardandoDonacion = false;
        if (btnGuardar) {
            btnGuardar.removeAttribute?.('aria-busy');
            btnGuardar.disabled = false;
            btnGuardar.classList?.remove('is-loading', 'opacity-70', 'cursor-not-allowed');
            if (labelSpan) labelSpan.textContent = textoOriginal;
            else btnGuardar.innerText = textoOriginal;
        }
    }
}

export function confirmarEliminarDonacion(id) {
    const epoch = getSesionEpoch();
    if (!tienePermiso('eliminar_donaciones')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para eliminar donaciones.');
        return;
    }
    mostrarNotificacion('peligro', 'Reversar Transacción', '¿Desea eliminar la transacción de la base de datos?', async () => {
        if (store.eliminandoDonacion) return;
        store.eliminandoDonacion = true;
        try {
            store.globalDonaciones = store.globalDonaciones.filter(d => d.id !== id);
            store.totalDonacionesBD = Math.max(0, (Number(store.totalDonacionesBD) || store.globalDonaciones.length + 1) - 1);

            await renderizarTablaDonaciones();
            if (epoch !== getSesionEpoch()) return;
            actualizarKPIs();
            renderizarGraficos();

            const { error } = await donacionesService.eliminar(id);
            if (epoch !== getSesionEpoch()) return;
            if (error) {
                const info = clasificarErrorSupabase(error);
                mostrarNotificacion('peligro', info.titulo, info.mensaje);
                if (window.cargarDatosSupabase) await window.cargarDatosSupabase();
            } else {
                mostrarNotificacion('exito', 'Transacción Eliminada', 'Se borró la donación de la base de datos.');
            }
        } catch (err) {
            if (epoch !== getSesionEpoch()) return;
            const info = clasificarErrorSupabase(err);
            mostrarNotificacion('peligro', info.titulo, info.mensaje);
            if (window.cargarDatosSupabase) await window.cargarDatosSupabase();
        } finally {
            store.eliminandoDonacion = false;
        }
    });
}

function sincronizarOpcionesFiltroMedioDonaciones(listaDonaciones = []) {
    if (typeof document === 'undefined') return;
    const selectMedio = document.getElementById('filtro-medio-donacion');
    if (!selectMedio) return;

    const valorActual = selectMedio.value || '';
    const mediosSet = new Set(['Transferencia', 'PSE', 'Tarjeta', 'Efectivo', 'Cheque']);
    listaDonaciones.forEach(d => {
        const m = String(d?.medio || '').trim();
        if (m && m !== 'No especificado') mediosSet.add(m);
    });

    const mediosOrdenados = Array.from(mediosSet).sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
    selectMedio.innerHTML = '<option value="">Todos los medios</option>';
    mediosOrdenados.forEach(medio => {
        const opt = document.createElement('option');
        opt.value = medio;
        opt.textContent = medio;
        selectMedio.appendChild(opt);
    });

    if (valorActual && mediosSet.has(valorActual)) {
        selectMedio.value = valorActual;
    }
}

export function restablecerFiltrosDonaciones() {
    if (typeof document === 'undefined') return;
    const buscarInput = document.getElementById('buscar-donacion');
    const filtroDestInput = document.getElementById('filtro-destinacion-donacion');
    const filtroVincInput = document.getElementById('filtro-vinculacion-donacion');
    const filtroMedioInput = document.getElementById('filtro-medio-donacion');
    const filtroMonedaInput = document.getElementById('filtro-moneda-donacion');
    const filtroMesInput = document.getElementById('filtro-mes-tabla-donaciones');
    const filtroDesdeInput = document.getElementById('filtro-fecha-desde-donaciones');
    const filtroHastaInput = document.getElementById('filtro-fecha-hasta-donaciones');
    const ordenInput = document.getElementById('orden-donaciones');

    if (buscarInput) buscarInput.value = '';
    if (filtroDestInput) filtroDestInput.value = '';
    if (filtroVincInput) filtroVincInput.value = '';
    if (filtroMedioInput) filtroMedioInput.value = '';
    if (filtroMonedaInput) filtroMonedaInput.value = '';
    if (filtroMesInput) filtroMesInput.value = '';
    if (filtroDesdeInput) filtroDesdeInput.value = '';
    if (filtroHastaInput) filtroHastaInput.value = '';
    if (ordenInput) ordenInput.value = 'fecha_desc';

    paginaActualDonaciones = 1;
    return renderizarTablaDonaciones();
}

export function filtrarTablaDonaciones() {
    paginaActualDonaciones = 1;
    return renderizarTablaDonaciones();
}

export async function renderizarTablaDonaciones() {
    const reqId = ++consultaDonacionesSeq;
    const listaDonaciones = Array.isArray(store.globalDonaciones) ? store.globalDonaciones : [];
    sincronizarOpcionesFiltroMedioDonaciones(listaDonaciones);

    const buscarInput = document.getElementById('buscar-donacion');
    const filtroMesInput = document.getElementById('filtro-mes-tabla-donaciones');
    const filtroDestInput = document.getElementById('filtro-destinacion-donacion');
    const filtroVincInput = document.getElementById('filtro-vinculacion-donacion');
    const filtroMedioInput = document.getElementById('filtro-medio-donacion');
    const filtroMonedaInput = document.getElementById('filtro-moneda-donacion');
    const filtroDesdeInput = document.getElementById('filtro-fecha-desde-donaciones');
    const filtroHastaInput = document.getElementById('filtro-fecha-hasta-donaciones');
    const ordenInput = document.getElementById('orden-donaciones');

    const criterios = {
        termino: buscarInput?.value || '',
        destinacion: filtroDestInput?.value || '',
        vinculacion: filtroVincInput?.value || '',
        medio: filtroMedioInput?.value || '',
        moneda: filtroMonedaInput?.value || '',
        mes: filtroMesInput?.value || '',
        fechaDesde: filtroDesdeInput?.value || '',
        fechaHasta: filtroHastaInput?.value || ''
    };
    const orden = ordenInput?.value || 'fecha_desc';

    actualizarEstadoBotonLimpiar('buscar-donacion', 'btn-limpiar-buscar-donacion');
    actualizarIndicadoresOrdenDonaciones(orden);

    const tbody = document.getElementById('tbody-donaciones');
    if (!tbody) return;
    if (tbody.dataset && tbody.dataset.delegado !== '1') {
        tbody.dataset.delegado = '1';
        tbody.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-accion][data-donacion-id]');
            if (!btn) return;
            const id = btn.getAttribute('data-donacion-id');
            const accion = btn.getAttribute('data-accion');
            if (!id) return;
            if (accion === 'imprimir') imprimirRecibo(id);
            else if (accion === 'editar') abrirModalDonacion(id);
            else if (accion === 'eliminar') confirmarEliminarDonacion(id);
        });
    }

    const donantesLista = Array.isArray(store.globalDonantes) ? store.globalDonantes : [];
    const mapaDonantes = new Map();
    for (const d of donantesLista) {
        if (d && d.id !== null && d.id !== undefined) {
            mapaDonantes.set(String(d.id), d);
        }
    }

    const chips = construirChipsDonaciones(criterios, orden);
    const btnLimpiar = document.getElementById('btn-limpiar-filtros-donaciones');
    if (btnLimpiar) btnLimpiar.classList.toggle('hidden', chips.length === 0);

    const chipsEl = document.getElementById('donaciones-filtros-activos');
    renderizarChipsFiltros(
        chipsEl,
        chips,
        (key) => {
            if (key === 'termino' && buscarInput) buscarInput.value = '';
            else if (key === 'destinacion' && filtroDestInput) filtroDestInput.value = '';
            else if (key === 'vinculacion' && filtroVincInput) filtroVincInput.value = '';
            else if (key === 'medio' && filtroMedioInput) filtroMedioInput.value = '';
            else if (key === 'moneda' && filtroMonedaInput) filtroMonedaInput.value = '';
            else if (key === 'mes' && filtroMesInput) filtroMesInput.value = '';
            else if (key === 'fechaDesde' && filtroDesdeInput) filtroDesdeInput.value = '';
            else if (key === 'fechaHasta' && filtroHastaInput) filtroHastaInput.value = '';
            else if (key === 'orden' && ordenInput) ordenInput.value = 'fecha_desc';
            paginaActualDonaciones = 1;
            renderizarTablaDonaciones();
        },
        restablecerFiltrosDonaciones
    );

    const tamanoPagina = REGISTROS_POR_PAGINA_DEFAULT;
    const indicadorCarga = typeof document !== 'undefined' ? document.getElementById('donaciones-buscando-indicador') : null;
    if (indicadorCarga) indicadorCarga.classList?.remove('hidden');
    renderizarSkeletonTabla(tbody, 7, 5);

    let resPag;
    let totalFiltrados;
    try {
        resPag = await donacionesService.listarPaginado({
            pagina: paginaActualDonaciones,
            porPagina: tamanoPagina,
            ...criterios,
            orden,
            tasasCambio: store.tasasCambio,
            donantesMemoria: donantesLista
        });

        if (reqId !== consultaDonacionesSeq) return;

        if (resPag?.error) {
            const infoError = clasificarErrorSupabase(resPag.error);
            mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
            return;
        }

        totalFiltrados = Number.isFinite(Number(resPag?.count))
            ? Number(resPag.count)
            : (Array.isArray(resPag?.data) ? resPag.data.length : 0);

        const totalPaginasCalc = Math.max(1, Math.ceil(totalFiltrados / tamanoPagina));
        if (paginaActualDonaciones > totalPaginasCalc && totalFiltrados > 0) {
            paginaActualDonaciones = totalPaginasCalc;
            resPag = await donacionesService.listarPaginado({
                pagina: paginaActualDonaciones,
                porPagina: tamanoPagina,
                ...criterios,
                orden,
                tasasCambio: store.tasasCambio,
                donantesMemoria: donantesLista
            });
            if (reqId !== consultaDonacionesSeq) return;
            if (resPag?.error) {
                const infoError = clasificarErrorSupabase(resPag.error);
                mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
                return;
            }
            totalFiltrados = Number.isFinite(Number(resPag?.count)) ? Number(resPag.count) : totalFiltrados;
        }
    } finally {
        if (reqId === consultaDonacionesSeq && indicadorCarga) {
            indicadorCarga.classList?.add('hidden');
        }
    }

    if (reqId !== consultaDonacionesSeq) return;
    tbody.innerHTML = '';

    const itemsPagina = Array.isArray(resPag?.data) ? resPag.data : [];
    const totalPaginas = Math.max(1, Math.ceil(totalFiltrados / tamanoPagina));
    paginaActualDonaciones = Math.min(Math.max(1, paginaActualDonaciones), totalPaginas);
    const desdeIndice = totalFiltrados === 0 ? 0 : ((paginaActualDonaciones - 1) * tamanoPagina) + 1;
    const hastaIndice = totalFiltrados === 0 ? 0 : Math.min(desdeIndice + itemsPagina.length - 1, totalFiltrados);

    const paginacion = {
        itemsPagina,
        totalRegistros: totalFiltrados,
        totalPaginas,
        paginaActual: paginaActualDonaciones,
        desdeIndice,
        hastaIndice,
        porPagina: tamanoPagina
    };

    const paginacionEl = document.getElementById('donaciones-paginacion');
    renderizarControlesPaginacion(paginacionEl, paginacion, (nuevaPagina) => {
        cambiarPaginaDonaciones(nuevaPagina);
    });

    const tieneFiltrosActivos = Boolean(
        String(criterios.termino || '').trim() ||
        criterios.destinacion ||
        criterios.vinculacion ||
        criterios.medio ||
        criterios.moneda ||
        criterios.mes ||
        criterios.fechaDesde ||
        criterios.fechaHasta
    );
    const totalBaseMemoria = Number.isFinite(Number(store.totalDonacionesBD)) && Number(store.totalDonacionesBD) > 0
        ? Number(store.totalDonacionesBD)
        : listaDonaciones.length;
    const totalBase = (!tieneFiltrosActivos && totalFiltrados > 0)
        ? totalFiltrados
        : Math.max(totalBaseMemoria, totalFiltrados);

    const resumenEl = document.getElementById('donaciones-resumen-resultados');
    if (resumenEl) {
        const sufijo = totalFiltrados === 1 ? 'registro' : 'registros';
        if (paginacion.totalPaginas > 1) {
            resumenEl.textContent = `Mostrando ${paginacion.desdeIndice}–${paginacion.hastaIndice} de ${totalFiltrados} ${sufijo} (Total: ${totalBase})`;
        } else {
            resumenEl.textContent = `Mostrando ${totalFiltrados} de ${totalBase} ${sufijo}`;
        }
    }

    if (totalFiltrados === 0 || itemsPagina.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="px-6 py-12 text-center"><div class="flex flex-col items-center justify-center max-w-sm mx-auto"><div class="w-12 h-12 rounded-xl bg-subtle text-muted flex items-center justify-center mb-3"><i class="fa-solid fa-receipt text-xl" aria-hidden="true"></i></div><p class="font-bold text-ink text-sm mb-1">No hay donaciones registradas</p><p class="text-xs text-muted">No se encontraron aportes que coincidan con los filtros aplicados.</p></div></td></tr>`;
        return;
    }

    paginacion.itemsPagina.forEach(d => {
        const donante = d.donante_id !== null && d.donante_id !== undefined
            ? (mapaDonantes.get(String(d.donante_id)) || d.donantes || null)
            : (d.donantes || null);
        const moneda = d.moneda_aporte || 'COP';
        
        // Convert to COP then to the global currency
        const montoCOP = normalizarACOP(d.monto, moneda, store.tasasCambio);
        const montoConvertidoFormateado = formatearMoneda(montoCOP, store.monedaActual, store.tasasCambio, store.locMoneda);
        
        const fechaVacia = !d.fecha || String(d.fecha).trim() === '' || d.fecha === 'Sin fecha';
        const donanteIncompleto = !donante || !d.donante_id || !donante.nombre || donante.nombre.toLowerCase().includes('sin vincular') || donante.nombre.toLowerCase().includes('sin registrar');
        const montoIncompleto = !d.monto || Number(d.monto) <= 0;
        const medioIncompleto = !d.medio || String(d.medio).trim() === '' || d.medio === 'No especificado';
        const destIncompleta = !d.destinacion || String(d.destinacion).trim() === '' || d.destinacion === 'No especificada';
        const compIncompleto = !d.comprobante || String(d.comprobante).trim() === '' || d.comprobante === 'S/N' || d.comprobante === 'N/A';

        const esIncompleta = fechaVacia || donanteIncompleto || montoIncompleto || medioIncompleto || destIncompleta || compIncompleto;
        const donacionId = d.id || '';

        const idSeguro = escapeHTML(donacionId);
        let botonesAcciones = `<button type="button" data-accion="imprimir" data-donacion-id="${idSeguro}" class="ui-icon-btn" title="Imprimir Recibo" aria-label="Imprimir recibo"><i class="fa-solid fa-print"></i></button>`;
        if (tienePermiso('editar_donaciones')) {
            botonesAcciones += `<button type="button" data-accion="editar" data-donacion-id="${idSeguro}" class="ui-icon-btn" title="Editar donación" aria-label="Editar donación"><i class="fa-solid fa-pen"></i></button>`;
        }
        if (tienePermiso('eliminar_donaciones')) {
            botonesAcciones += `<button type="button" data-accion="eliminar" data-donacion-id="${idSeguro}" class="ui-icon-btn danger" title="Eliminar" aria-label="Eliminar donación"><i class="fa-solid fa-trash"></i></button>`;
        }

        const fechaHtml = fechaVacia
            ? `<span class="ui-badge ui-badge-danger"><i class="fa-solid fa-calendar-xmark text-xs"></i> Sin fecha</span>`
            : `<span class="font-medium text-ink tabular-nums">${escaparHTML(fechaCortaCO(d.fecha))}</span>`;

        let donanteHtml;
        if (donanteIncompleto) {
            if (donante && donante.id) {
                const nombreMostrar = donante.nombre && !donante.nombre.toLowerCase().includes('sin vincular') && !donante.nombre.toLowerCase().includes('sin registrar')
                    ? donante.nombre
                    : 'Donante sin registrar';
                const contenidoIncompleto = `<span class="inline-flex items-center gap-1 text-danger bg-critical border border-line px-2 py-0.5 rounded-md text-xs font-semibold"><i class="fa-solid fa-user-pen text-xs"></i> ${escaparHTML(nombreMostrar)}</span>`;
                donanteHtml = `<div class="flex items-center gap-2.5">${crearAvatarInicialesHTML(nombreMostrar, donante.id, 'sm')}${crearBotonNombreDonanteHTML(donante.id, nombreMostrar, {
                    className: 'font-semibold text-xs',
                    title: 'Ver ficha completa del donante',
                    contenidoHtml: contenidoIncompleto
                })}</div>`;
            } else {
                donanteHtml = `<div class="ui-badge ui-badge-danger"><i class="fa-solid fa-user-xmark text-xs"></i> Donante sin vincular</div>`;
            }
        } else {
            const docDetalle = !donante.documento
                ? '<span class="text-xs text-danger font-bold block">(Sin documento)</span>'
                : `<div class="text-xs text-muted font-mono-tabular">${escaparHTML(donante.documento)}</div>`;
            donanteHtml = `<div class="flex items-center gap-2.5">${crearAvatarInicialesHTML(donante.nombre, donante.id, 'sm')}<div class="min-w-0">${crearBotonNombreDonanteHTML(donante.id, donante.nombre, { className: 'font-semibold text-ink text-sm' })}${docDetalle}</div></div>`;
        }

        const montoHtml = montoIncompleto
            ? `<span class="ui-badge ui-badge-danger"><i class="fa-solid fa-circle-exclamation text-xs"></i> Sin monto ($0)</span>`
            : `<div class="font-bold text-success tabular-nums">${escapeHTML(montoConvertidoFormateado)}</div>${moneda !== store.monedaActual ? `<div class="text-xs text-muted tabular-nums">Original: ${escapeHTML(formatearMonedaEstatica(d.monto, moneda))}</div>` : ''}`;

        const medioHtml = medioIncompleto
            ? `<span class="ui-badge ui-badge-danger"><i class="fa-solid fa-credit-card text-xs"></i> Sin medio</span>`
            : `<span class="text-sm text-ink font-medium">${escaparHTML(d.medio)}</span>`;

        const destHtml = destIncompleta
            ? `<span class="ui-badge ui-badge-danger"><i class="fa-solid fa-tag text-xs"></i> Sin destinación</span>`
            : `<span class="ui-badge ui-badge-neutral">${escaparHTML(d.destinacion)}</span>`;

        const compHtml = compIncompleto
            ? `<span class="ui-badge ui-badge-danger font-mono-tabular"><i class="fa-solid fa-receipt text-xs"></i> Sin comprobante</span>`
            : `<span class="font-mono-tabular text-xs text-muted">${escaparHTML(d.comprobante)}</span>`;

        const tr = document.createElement('tr');
        if (esIncompleta) {
            tr.className = 'border-b border-line bg-critical/30 hover:bg-critical/50 transition-colors';
        } else {
            tr.className = 'border-b border-line hover:bg-canvas transition-colors';
        }

        tr.innerHTML = `
            <td class="px-5 py-3.5">${fechaHtml}</td>
            <td class="px-5 py-3.5">${donanteHtml}</td>
            <td class="px-5 py-3.5 text-right">${montoHtml}</td>
            <td class="px-5 py-3.5">${medioHtml}</td>
            <td class="px-5 py-3.5">${destHtml}</td>
            <td class="px-5 py-3.5">${compHtml}</td>
            <td class="px-5 py-3.5 text-right whitespace-nowrap space-x-1">
                ${botonesAcciones}
            </td>
        `;
        rotularFila(tr, tbody);
        tbody.appendChild(tr);
    });
}

export async function imprimirRecibo(id) {
    if (!await permiteDescargarInforme(getSesionEpoch(), 'ver_donaciones')) return;
    const d = store.globalDonaciones.find(x => x.id === id);
    if (!d) return;
    const donante = store.globalDonantes.find(x => x.id === d.donante_id);

    document.getElementById('recibo-comp').innerText = d.comprobante || `REF-${d.id.substring(0, 8)}`;
    document.getElementById('recibo-fecha').innerText = d.fecha;
    document.getElementById('recibo-donante-nombre').innerText = donante ? donante.nombre : 'Donante Desconocido';
    document.getElementById('recibo-donante-doc').innerText = donante ? donante.documento : '-';
    document.getElementById('recibo-destinacion').innerText = d.destinacion;
    document.getElementById('recibo-medio').innerText = d.medio;
    document.getElementById('recibo-monto').innerText = `${formatearMonedaEstatica(d.monto, d.moneda_aporte)} ${d.moneda_aporte}`;

    window.print();
}
