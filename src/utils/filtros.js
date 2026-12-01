/**
 * Motor reutilizable de búsqueda, filtrado combinado, ordenamiento y renderizado seguro de chips activos
 * para los módulos de Donantes y Donaciones (FundaciónCRM).
 */
import { normalizarACOP, TASAS_CAMBIO_DEFAULT } from './formatters.js';
import { coincideFiltroVinculacion, formatearVinculacionesTexto } from './vinculaciones.js';

export const ETIQUETAS_VINCULACION_FILTRO = {
    padrino: 'Padrino',
    beneficiario: 'Beneficiario',
    solo_padrino: 'Solo Padrino',
    solo_beneficiario: 'Solo Beneficiario',
    ambos: 'Padrino y Beneficiario',
    sin_clasificacion: 'Sin clasificación'
};

export const ETIQUETAS_ORDEN_DONANTES = {
    nombre_asc: 'Nombre A → Z',
    nombre_desc: 'Nombre Z → A',
    creacion_desc: 'Más recientes primero',
    creacion_asc: 'Más antiguos primero',
    actualizacion_desc: 'Última actualización'
};

export const ETIQUETAS_ORDEN_DONACIONES = {
    fecha_desc: 'Fecha más reciente',
    fecha_asc: 'Fecha más antigua',
    monto_desc: 'Mayor monto',
    monto_asc: 'Menor monto',
    donante_asc: 'Donante A → Z',
    donante_desc: 'Donante Z → A'
};

export function normalizarTextoFiltro(texto = '') {
    return String(texto ?? '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();
}

function extraerFechaISOInterna(fecha) {
    if (!fecha) return '';
    const limpia = String(fecha).trim().split('T')[0].split(' ')[0];
    const match = limpia.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (!match) return '';
    return `${match[1]}-${match[2].padStart(2, '0')}-${match[3].padStart(2, '0')}`;
}

function obtenerTimestampOrden(valor) {
    if (!valor) return null;
    const str = String(valor).trim();
    if (!str) return null;
    const isoSolo = /^\d{4}-\d{2}-\d{2}$/.test(str) ? `${str}T00:00:00Z` : str;
    const ts = Date.parse(isoSolo);
    return Number.isFinite(ts) ? ts : null;
}

/**
 * Determina si un donante tiene campos base incompletos.
 * Nota: `vinculaciones` vacío (Sin clasificación) NO cuenta como campo faltante para mantener
 * 100% compatibilidad retroactiva con registros heredados.
 */
export function esDonanteIncompleto(d) {
    if (!d) return true;
    const docVacio = !d.documento || String(d.documento).trim() === '';
    const telVacio = !d.telefono || String(d.telefono).trim() === '';
    const correoVacio = !d.correo || String(d.correo).trim() === '';
    const nombreVacio = !d.nombre || String(d.nombre).trim() === '' || d.nombre === 'Sin nombre registrado';
    const tipoVacio = !d.tipo || String(d.tipo).trim() === '';
    const periVacia = !d.periodicidad || String(d.periodicidad).trim() === '';
    return docVacio || telVacio || correoVacio || nombreVacio || tipoVacio || periVacia;
}

/**
 * Filtra la lista de donantes combinando búsqueda general + vinculación + tipo + periodicidad + estado.
 */
export function filtrarDonantes(donantes = [], criterios = {}) {
    const lista = Array.isArray(donantes) ? donantes : [];
    const terminoNorm = normalizarTextoFiltro(criterios.termino || '');
    const estado = String(criterios.estado || '').trim();
    const tipo = String(criterios.tipo || '').trim();
    const peri = String(criterios.periodicidad || '').trim();
    const vinculacion = String(criterios.vinculacion || '').trim();

    return lista.filter(d => {
        if (!d) return false;

        const incompleto = esDonanteIncompleto(d);
        let coincideTexto = true;
        if (terminoNorm !== '') {
            const nombreNorm = normalizarTextoFiltro(d.nombre || '');
            const docNorm = normalizarTextoFiltro(d.documento || '');
            const telNorm = normalizarTextoFiltro(d.telefono || '');
            const correoNorm = normalizarTextoFiltro(d.correo || '');
            const notaNorm = normalizarTextoFiltro(d.nota || '');
            const vincNorm = normalizarTextoFiltro(formatearVinculacionesTexto(d));

            const esKeywordIncompleto =
                terminoNorm.includes('incomplet') ||
                terminoNorm.includes('sin') ||
                terminoNorm.includes('falt');

            coincideTexto =
                nombreNorm.includes(terminoNorm) ||
                docNorm.includes(terminoNorm) ||
                telNorm.includes(terminoNorm) ||
                correoNorm.includes(terminoNorm) ||
                notaNorm.includes(terminoNorm) ||
                vincNorm.includes(terminoNorm) ||
                (incompleto && esKeywordIncompleto);
        }

        let coincideEstado = true;
        if (estado === 'incompletos') {
            coincideEstado = incompleto;
        } else if (estado !== '') {
            coincideEstado = d.estado === estado;
        }

        const coincideTipo = tipo === '' || d.tipo === tipo;

        let coincidePeri = true;
        if (peri === 'proximas3dias') {
            coincidePeri = Boolean(d._flagProximaDonacion && d._flagProximaDonacion.activa);
        } else if (peri !== '') {
            coincidePeri = d.periodicidad === peri;
        }

        const coincideVinc = coincideFiltroVinculacion(d, vinculacion);

        return coincideTexto && coincideEstado && coincideTipo && coincidePeri && coincideVinc;
    });
}

/**
 * Ordena donantes sin mutar el arreglo original.
 */
export function ordenarDonantes(donantes = [], orden = 'nombre_asc') {
    const lista = Array.isArray(donantes) ? [...donantes] : [];
    const modo = String(orden || 'nombre_asc').trim();

    const compararNombre = (a, b, dir = 1) => {
        const nomA = String(a?.nombre || '').trim();
        const nomB = String(b?.nombre || '').trim();
        const cmp = nomA.localeCompare(nomB, 'es', { sensitivity: 'base' });
        if (cmp !== 0) return cmp * dir;
        return String(a?.documento || '').localeCompare(String(b?.documento || ''), 'es', { sensitivity: 'base' }) * dir;
    };

    const compararFecha = (a, b, campoPreferido, desc = true) => {
        const rawA = campoPreferido === 'updated_at'
            ? (a?.updated_at || a?.created_at || a?.fecha_registro || '')
            : (a?.created_at || a?.fecha_registro || '');
        const rawB = campoPreferido === 'updated_at'
            ? (b?.updated_at || b?.created_at || b?.fecha_registro || '')
            : (b?.created_at || b?.fecha_registro || '');

        const tsA = obtenerTimestampOrden(rawA);
        const tsB = obtenerTimestampOrden(rawB);

        if (tsA === null && tsB === null) return compararNombre(a, b, 1);
        if (tsA === null) return 1;
        if (tsB === null) return -1;
        if (tsA !== tsB) return desc ? tsB - tsA : tsA - tsB;
        return compararNombre(a, b, 1);
    };

    lista.sort((a, b) => {
        if (modo === 'nombre_desc') return compararNombre(a, b, -1);
        if (modo === 'creacion_desc') return compararFecha(a, b, 'created_at', true);
        if (modo === 'creacion_asc') return compararFecha(a, b, 'created_at', false);
        if (modo === 'actualizacion_desc') return compararFecha(a, b, 'updated_at', true);
        return compararNombre(a, b, 1);
    });

    return lista;
}

function crearMapaDonantes(donantesOMapa) {
    if (donantesOMapa instanceof Map) return donantesOMapa;
    const mapa = new Map();
    if (Array.isArray(donantesOMapa)) {
        for (const d of donantesOMapa) {
            if (d && d.id !== null && d.id !== undefined) {
                mapa.set(String(d.id), d);
            }
        }
    }
    return mapa;
}

/**
 * Evalúa si un registro de donación tiene campos faltantes.
 */
export function esDonacionIncompleta(d, donante = null) {
    if (!d) return true;
    const fechaVacia = !d.fecha || String(d.fecha).trim() === '' || d.fecha === 'Sin fecha';
    const donanteIncompleto = !donante || !d.donante_id || !donante.nombre ||
        donante.nombre.toLowerCase().includes('sin vincular') ||
        donante.nombre.toLowerCase().includes('sin registrar') ||
        !donante.documento;
    const montoIncompleto = !d.monto || Number(d.monto) <= 0;
    const medioIncompleto = !d.medio || String(d.medio).trim() === '' || d.medio === 'No especificado';
    const destIncompleta = !d.destinacion || String(d.destinacion).trim() === '' || d.destinacion === 'No especificada';
    const compIncompleto = !d.comprobante || String(d.comprobante).trim() === '' || d.comprobante === 'S/N' || d.comprobante === 'N/A';

    return fechaVacia || donanteIncompleto || montoIncompleto || medioIncompleto || destIncompleta || compIncompleto;
}

/**
 * Filtra donaciones combinando búsqueda general + destinación + vinculación del donante + medio + moneda + mes/rango.
 */
export function filtrarDonaciones(donaciones = [], donantesOMapa = [], criterios = {}) {
    const lista = Array.isArray(donaciones) ? donaciones : [];
    const mapaDonantes = crearMapaDonantes(donantesOMapa);

    const terminoNorm = normalizarTextoFiltro(criterios.termino || '');
    const filtroDest = String(criterios.destinacion || '').trim();
    const filtroVinc = String(criterios.vinculacion || '').trim();
    const filtroMedio = String(criterios.medio || '').trim();
    const filtroMoneda = String(criterios.moneda || '').trim().toUpperCase();
    const filtroMes = String(criterios.mes || '').trim();
    const fechaDesde = extraerFechaISOInterna(criterios.fechaDesde || '');
    const fechaHasta = extraerFechaISOInterna(criterios.fechaHasta || '');

    return lista.filter(d => {
        if (!d) return false;
        const donante = (d.donante_id !== null && d.donante_id !== undefined)
            ? (mapaDonantes.get(String(d.donante_id)) || null)
            : null;

        const incompleta = esDonacionIncompleta(d, donante);

        let matchBusqueda = true;
        if (terminoNorm !== '') {
            const nombreNorm = normalizarTextoFiltro(donante?.nombre || '');
            const docNorm = normalizarTextoFiltro(donante?.documento || '');
            const compNorm = normalizarTextoFiltro(d.comprobante || '');
            const destNorm = normalizarTextoFiltro(d.destinacion || '');
            const medioNorm = normalizarTextoFiltro(d.medio || '');
            const notaNorm = normalizarTextoFiltro(d.nota || '');
            const montoStr = String(d.monto ?? '').toLowerCase();
            const monedaNorm = normalizarTextoFiltro(d.moneda_aporte || 'COP');
            const vincNorm = donante ? normalizarTextoFiltro(formatearVinculacionesTexto(donante)) : '';

            const esKeywordIncompleto =
                terminoNorm.includes('incomplet') ||
                terminoNorm.includes('sin') ||
                terminoNorm.includes('falt');

            matchBusqueda =
                compNorm.includes(terminoNorm) ||
                nombreNorm.includes(terminoNorm) ||
                docNorm.includes(terminoNorm) ||
                destNorm.includes(terminoNorm) ||
                medioNorm.includes(terminoNorm) ||
                notaNorm.includes(terminoNorm) ||
                montoStr.includes(terminoNorm) ||
                monedaNorm.includes(terminoNorm) ||
                vincNorm.includes(terminoNorm) ||
                (incompleta && esKeywordIncompleto);
        }

        const fechaISO = extraerFechaISOInterna(d.fecha);
        const matchMes = filtroMes === '' || (d.fecha && String(d.fecha).startsWith(filtroMes));
        const matchDesde = !fechaDesde || (fechaISO !== '' && fechaISO >= fechaDesde);
        const matchHasta = !fechaHasta || (fechaISO !== '' && fechaISO <= fechaHasta);

        let matchDest = true;
        if (filtroDest === 'incompletas') {
            matchDest = incompleta;
        } else if (filtroDest !== '') {
            matchDest = Boolean(d.destinacion && String(d.destinacion) === filtroDest);
        }

        const matchMedio = filtroMedio === '' || normalizarTextoFiltro(d.medio || '') === normalizarTextoFiltro(filtroMedio);
        const matchMoneda = filtroMoneda === '' || String(d.moneda_aporte || 'COP').trim().toUpperCase() === filtroMoneda;

        let matchVinc = true;
        if (filtroVinc !== '') {
            matchVinc = donante ? coincideFiltroVinculacion(donante, filtroVinc) : false;
        }

        return matchBusqueda && matchMes && matchDesde && matchHasta && matchDest && matchMedio && matchMoneda && matchVinc;
    });
}

/**
 * Ordena donaciones sin mutar el arreglo original.
 */
export function ordenarDonaciones(
    donaciones = [],
    donantesOMapa = [],
    orden = 'fecha_desc',
    tasasCambio = TASAS_CAMBIO_DEFAULT
) {
    const lista = Array.isArray(donaciones) ? [...donaciones] : [];
    const mapaDonantes = crearMapaDonantes(donantesOMapa);
    const modo = String(orden || 'fecha_desc').trim();

    const obtenerNombreDonante = (d) => {
        const don = d?.donante_id !== null && d?.donante_id !== undefined
            ? mapaDonantes.get(String(d.donante_id))
            : null;
        return String(don?.nombre || 'ZZZ Sin vincular').trim();
    };

    const compararFecha = (a, b, desc = true) => {
        const fA = extraerFechaISOInterna(a?.fecha) || '';
        const fB = extraerFechaISOInterna(b?.fecha) || '';
        if (!fA && !fB) return 0;
        if (!fA) return 1;
        if (!fB) return -1;
        if (fA !== fB) return desc ? fB.localeCompare(fA) : fA.localeCompare(fB);

        const tsA = obtenerTimestampOrden(a?.created_at);
        const tsB = obtenerTimestampOrden(b?.created_at);
        if (tsA !== null && tsB !== null && tsA !== tsB) {
            return desc ? tsB - tsA : tsA - tsB;
        }
        return 0;
    };

    lista.sort((a, b) => {
        if (modo === 'fecha_asc') {
            return compararFecha(a, b, false);
        }
        if (modo === 'monto_desc' || modo === 'monto_asc') {
            const mA = normalizarACOP(a?.monto, a?.moneda_aporte || 'COP', tasasCambio);
            const mB = normalizarACOP(b?.monto, b?.moneda_aporte || 'COP', tasasCambio);
            if (mA !== mB) return modo === 'monto_desc' ? mB - mA : mA - mB;
            return compararFecha(a, b, true);
        }
        if (modo === 'donante_asc' || modo === 'donante_desc') {
            const cmp = obtenerNombreDonante(a).localeCompare(obtenerNombreDonante(b), 'es', { sensitivity: 'base' });
            if (cmp !== 0) return modo === 'donante_asc' ? cmp : -cmp;
            return compararFecha(a, b, true);
        }
        return compararFecha(a, b, true);
    });

    return lista;
}

/**
 * Construye los chips activos del módulo Donantes.
 */
export function construirChipsDonantes(criterios = {}, orden = 'nombre_asc') {
    const chips = [];
    if (String(criterios.termino || '').trim() !== '') {
        chips.push({ key: 'termino', etiqueta: 'Búsqueda', valor: String(criterios.termino).trim() });
    }
    if (criterios.vinculacion) {
        chips.push({
            key: 'vinculacion',
            etiqueta: 'Vinculación',
            valor: ETIQUETAS_VINCULACION_FILTRO[criterios.vinculacion] || criterios.vinculacion
        });
    }
    if (criterios.tipo) {
        chips.push({
            key: 'tipo',
            etiqueta: 'Tipo',
            valor: criterios.tipo === 'Juridica' ? 'Persona jurídica' : 'Persona natural'
        });
    }
    if (criterios.periodicidad) {
        chips.push({
            key: 'periodicidad',
            etiqueta: 'Periodicidad',
            valor: criterios.periodicidad === 'proximas3dias' ? 'Próximas (≤ 3 días)' : criterios.periodicidad
        });
    }
    if (criterios.estado) {
        chips.push({
            key: 'estado',
            etiqueta: 'Estado',
            valor: criterios.estado === 'incompletos' ? 'Con campos faltantes' : criterios.estado
        });
    }
    if (orden && orden !== 'nombre_asc') {
        chips.push({
            key: 'orden',
            etiqueta: 'Orden',
            valor: ETIQUETAS_ORDEN_DONANTES[orden] || orden
        });
    }
    return chips;
}

/**
 * Construye los chips activos del módulo Donaciones.
 */
export function construirChipsDonaciones(criterios = {}, orden = 'fecha_desc') {
    const chips = [];
    if (String(criterios.termino || '').trim() !== '') {
        chips.push({ key: 'termino', etiqueta: 'Búsqueda', valor: String(criterios.termino).trim() });
    }
    if (criterios.destinacion) {
        chips.push({
            key: 'destinacion',
            etiqueta: 'Destinación',
            valor: criterios.destinacion === 'incompletas' ? 'Con campos faltantes' : criterios.destinacion
        });
    }
    if (criterios.vinculacion) {
        chips.push({
            key: 'vinculacion',
            etiqueta: 'Vinculación',
            valor: ETIQUETAS_VINCULACION_FILTRO[criterios.vinculacion] || criterios.vinculacion
        });
    }
    if (criterios.medio) {
        chips.push({ key: 'medio', etiqueta: 'Medio', valor: criterios.medio });
    }
    if (criterios.moneda) {
        chips.push({ key: 'moneda', etiqueta: 'Moneda', valor: String(criterios.moneda).toUpperCase() });
    }
    if (criterios.mes) {
        chips.push({ key: 'mes', etiqueta: 'Mes', valor: criterios.mes });
    }
    if (criterios.fechaDesde) {
        chips.push({ key: 'fechaDesde', etiqueta: 'Desde', valor: criterios.fechaDesde });
    }
    if (criterios.fechaHasta) {
        chips.push({ key: 'fechaHasta', etiqueta: 'Hasta', valor: criterios.fechaHasta });
    }
    if (orden && orden !== 'fecha_desc') {
        chips.push({
            key: 'orden',
            etiqueta: 'Orden',
            valor: ETIQUETAS_ORDEN_DONACIONES[orden] || orden
        });
    }
    return chips;
}

/**
 * Renderiza chips removibles en el DOM de forma 100% segura contra XSS (createElement + textContent).
 */
export function renderizarChipsFiltros(containerEl, chips = [], onRemoveChip, onResetAll) {
    if (!containerEl || typeof document === 'undefined') return;

    if (containerEl.dataset && containerEl.dataset.delegado !== '1') {
        containerEl.dataset.delegado = '1';
        containerEl.addEventListener('click', (e) => {
            const btnReset = e.target.closest('button[data-chip-reset="1"]');
            if (btnReset) {
                if (typeof containerEl._onResetAll === 'function') containerEl._onResetAll();
                return;
            }
            const btnRemove = e.target.closest('button[data-chip-key]');
            if (btnRemove) {
                const key = btnRemove.getAttribute('data-chip-key');
                if (key && typeof containerEl._onRemoveChip === 'function') {
                    containerEl._onRemoveChip(key);
                }
            }
        });
    }

    containerEl._onRemoveChip = onRemoveChip;
    containerEl._onResetAll = onResetAll;
    containerEl.innerHTML = '';

    if (!Array.isArray(chips) || chips.length === 0) {
        containerEl.classList.add('hidden');
        return;
    }

    containerEl.classList.remove('hidden');

    const labelLead = document.createElement('span');
    labelLead.className = 'text-[11px] font-semibold text-slate-500 uppercase tracking-wider mr-1';
    labelLead.textContent = 'Filtros activos:';
    containerEl.appendChild(labelLead);

    chips.forEach(chip => {
        const pill = document.createElement('span');
        pill.className = 'inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-blue-50 text-[#003B73] border border-blue-200 text-xs font-semibold';

        const texto = document.createElement('span');
        texto.textContent = `${chip.etiqueta}: ${chip.valor}`;
        pill.appendChild(texto);

        const btn = document.createElement('button');
        btn.type = 'button';
        btn.setAttribute('data-chip-key', chip.key);
        btn.setAttribute('aria-label', `Quitar filtro ${chip.etiqueta}`);
        btn.className = 'text-[#003B73]/70 hover:text-rose-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded px-0.5 cursor-pointer leading-none';
        btn.textContent = '×';
        pill.appendChild(btn);

        containerEl.appendChild(pill);
    });

    if (chips.length > 1 && typeof onResetAll === 'function') {
        const btnAll = document.createElement('button');
        btnAll.type = 'button';
        btnAll.setAttribute('data-chip-reset', '1');
        btnAll.className = 'text-xs font-bold text-slate-600 hover:text-rose-600 underline underline-offset-2 ml-1 cursor-pointer';
        btnAll.textContent = 'Limpiar todo';
        containerEl.appendChild(btnAll);
    }
}
