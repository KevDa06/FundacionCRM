/**
 * Módulo Donantes
 * Gestión integral de perfiles de donantes (CRUD), validaciones de identidad, historial de aportes y métricas.
 */
import { getSesionEpoch } from '../../services/auth.js';
import { rotularFila } from '../../components/table.js';
import { store } from '../../state/store.js';
import * as donantesService from '../../services/donantesService.js';
import * as recordatoriosService from '../../services/recordatoriosService.js';
import { clasificarErrorSupabase } from '../../utils/supabaseErrors.js';
import { escapeHTML, escaparHTML, sanitizarUrlSegura, normalizarDocumento } from '../../utils/formatters.js';
import { fechaActualColombia, fechaCortaCO, obtenerFechaActualLocal, esFechaValida, normalizarFechaNacimiento } from '../../utils/dates.js';
import { validarEmail, validarTelefono } from '../../utils/validation.js';
import { tienePermiso } from '../../utils/permissions.js';
import { mostrarNotificacion } from '../../components/toast.js';
import { cerrarModal, capturarEstadoInicialFormulario } from '../../components/modal.js';
import { crearBotonNombreDonanteHTML } from '../../utils/ui.js';
import {
    obtenerVinculacionesPersona,
    renderizarBadgesVinculacionHTML
} from '../../utils/vinculaciones.js';
import {
    filtrarDonantes,
    ordenarDonantes,
    construirChipsDonantes,
    renderizarChipsFiltros
} from '../../utils/filtros.js';
import {
    verDetalleDonante,
    actualizarMetricasDetalle,
    editarDonanteDesdeDetalle,
    registrarDonacionDesdeDetalle
} from './detalleModal.js';
import {
    paginarLista,
    renderizarControlesPaginacion,
    REGISTROS_POR_PAGINA_DEFAULT
} from '../../utils/paginacion.js';
import {
    crearAvatarInicialesHTML,
    crearBadgeEstadoHTML,
    renderizarSkeletonTabla,
    mostrarErrorCampo,
    limpiarErroresFormulario,
    actualizarEstadoBotonLimpiar
} from '../../components/ui/helpers.js';

let paginaActualDonantes = 1;
let consultaDonantesSeq = 0;

function actualizarIndicadoresOrdenDonantes(ordenActual = 'nombre_asc') {
    if (typeof document === 'undefined') return;
    const tablaWrap = document.getElementById('tabla-donantes-wrap');
    const botones = tablaWrap?.querySelectorAll?.('.ui-th-sort[data-sort-col]') || [];
    const [campoActivo, dirActiva] = String(ordenActual || 'nombre_asc').split('_');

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
            } else if (dirActiva === 'desc') {
                icono.className = 'fa-solid fa-sort-down text-xs text-link';
            } else {
                icono.className = 'fa-solid fa-sort-up text-xs text-link';
            }
        }
    });
}

export function toggleFiltrosAvanzadosDonantes(forzarEstado = null) {
    if (typeof document === 'undefined') return;
    const panel = document.getElementById('donantes-filtros-avanzados');
    const btn = document.getElementById('btn-toggle-filtros-avanzados-donantes');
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

export function ordenarDonantesPorColumna(campo = 'nombre') {
    if (typeof document === 'undefined') return;
    const selectOrden = document.getElementById('orden-donantes');
    if (!selectOrden) return;

    const actual = String(selectOrden.value || 'nombre_asc');
    let siguiente = `${campo}_asc`;
    if (campo === 'nombre') {
        siguiente = actual === 'nombre_asc' ? 'nombre_desc' : 'nombre_asc';
    } else if (campo === 'fecha_registro' || campo === 'registro') {
        siguiente = actual === 'registro_desc' ? 'registro_asc' : 'registro_desc';
    } else if (campo === 'estado') {
        siguiente = actual === 'estado_asc' ? 'estado_desc' : 'estado_asc';
    }

    const existeOpcion = Array.from(selectOrden.options || []).some(opt => opt.value === siguiente);
    if (existeOpcion) {
        selectOrden.value = siguiente;
    }
    paginaActualDonantes = 1;
    return renderizarTablaDonantes();
}

export function limpiarBusquedaDonantes() {
    if (typeof document === 'undefined') return;
    const input = document.getElementById('buscar-donante');
    if (input) {
        input.value = '';
        input.focus?.();
    }
    actualizarEstadoBotonLimpiar('buscar-donante', 'btn-limpiar-buscar-donante');
    paginaActualDonantes = 1;
    return renderizarTablaDonantes();
}

export function resetearPaginacionDonantes() {
    consultaDonantesSeq++;
    paginaActualDonantes = 1;
}

export function cambiarPaginaDonantes(nuevaPagina) {
    const p = parseInt(nuevaPagina, 10);
    paginaActualDonantes = Number.isFinite(p) && p >= 1 ? p : 1;
    return renderizarTablaDonantes();
}

export function abrirModalDonante(id = null) {
    if (id ? !tienePermiso('editar_donantes') : !tienePermiso('crear_donantes')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para crear o modificar donantes.');
        return;
    }
    const form = document.getElementById('form-donante');
    if (form) {
        form.reset();
        form.noValidate = true;
        limpiarErroresFormulario(form);
    }
    const hoyLocal = obtenerFechaActualLocal();
    const inputFechaNac = document.getElementById('donante-fecha-nac');
    if (inputFechaNac) {
        inputFechaNac.max = hoyLocal;
    }
    store.editandoDonanteId = id;
    const tituloModal = document.getElementById('titulo-modal-donante');
    const btnGuardar = document.getElementById('btn-guardar-donante');
    const setBtnLabel = (texto) => {
        if (!btnGuardar) return;
        btnGuardar.disabled = false;
        btnGuardar.classList?.remove('is-loading', 'opacity-70', 'cursor-not-allowed');
        const labelSpan = btnGuardar.querySelector?.('.btn-content');
        if (labelSpan) labelSpan.textContent = texto;
        else btnGuardar.innerText = texto;
    };

    const chkPadrino = document.getElementById('donante-vinculacion-padrino');
    const chkBeneficiario = document.getElementById('donante-vinculacion-beneficiario');

    if (id) {
        if (tituloModal) tituloModal.innerText = 'Editar donante';
        setBtnLabel('Guardar Cambios');
        const d = store.globalDonantes.find(x => x.id === id);
        if (d) {
            document.getElementById('donante-nombre').value = d.nombre;
            document.getElementById('donante-documento').value = d.documento;
            document.getElementById('donante-fecha-nac').value = d.fecha_nac || '';
            document.getElementById('donante-telefono').value = d.telefono || '';
            document.getElementById('donante-correo').value = d.correo || '';
            document.getElementById('donante-tipo').value = d.tipo || 'Natural';
            document.getElementById('donante-periodicidad').value = d.periodicidad || 'Ocasional';
            document.getElementById('donante-estado').value = d.estado || 'Activo';
            document.getElementById('donante-nota').value = d.nota || '';

            const roles = obtenerVinculacionesPersona(d);
            if (chkPadrino) chkPadrino.checked = roles.includes('Padrino');
            if (chkBeneficiario) chkBeneficiario.checked = roles.includes('Beneficiario');

            const recExistente = store.globalRecordatorios.find(r => r.donante_id === id && r.estado_recordatorio !== 'Gestionado') ||
                store.globalRecordatorios.find(r => r.donante_id === id);
            const recFechaInput = document.getElementById('donante-fecha-recordatorio');
            if (recFechaInput) recFechaInput.value = recExistente?.fecha_recordatorio || '';
            const recEstadoSelect = document.getElementById('donante-estado-recordatorio');
            if (recEstadoSelect) recEstadoSelect.value = recExistente?.estado_recordatorio || 'Pendiente';
            const recMontoInput = document.getElementById('donante-monto-recordatorio');
            if (recMontoInput) recMontoInput.value = recExistente?.monto_recordatorio || '';
        }
    } else {
        if (tituloModal) tituloModal.innerText = 'Nuevo donante';
        setBtnLabel('Guardar datos');
        if (chkPadrino) chkPadrino.checked = false;
        if (chkBeneficiario) chkBeneficiario.checked = false;
        const recFechaInput = document.getElementById('donante-fecha-recordatorio');
        if (recFechaInput) recFechaInput.value = '';
        const recEstadoSelect = document.getElementById('donante-estado-recordatorio');
        if (recEstadoSelect) recEstadoSelect.value = 'Pendiente';
        const recMontoInput = document.getElementById('donante-monto-recordatorio');
        if (recMontoInput) recMontoInput.value = '';
    }
    const modal = document.getElementById('modal-donante');
    if (modal) modal.classList.remove('hidden');
    capturarEstadoInicialFormulario('form-donante');
}

export async function guardarDonante() {
    // También bloquear Enter mientras se consulta el documento, antes de la escritura.
    const form = document.getElementById('form-donante');
    if (form?.getAttribute?.('aria-busy') === 'true') return;
    form?.setAttribute?.('aria-busy', 'true');
    try {
        await validarYGuardarDonante();
    } finally {
        form?.removeAttribute?.('aria-busy');
    }
}

async function validarYGuardarDonante() {
    const epoch = getSesionEpoch();
    if (store.editandoDonanteId ? !tienePermiso('editar_donantes') : !tienePermiso('crear_donantes')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'No cuentas con los permisos necesarios para guardar datos de donantes.');
        return;
    }
    const form = document.getElementById('form-donante');
    if (form) {
        form.noValidate = true;
        limpiarErroresFormulario(form);
    }

    const inputNombre = document.getElementById('donante-nombre');
    const inputDoc = document.getElementById('donante-documento');
    const inputFechaNac = document.getElementById('donante-fecha-nac');
    const inputTel = document.getElementById('donante-telefono');
    const inputCorreo = document.getElementById('donante-correo');

    const nombreTrimmed = (inputNombre ? inputNombre.value : '').trim();
    const rawDocumento = inputDoc ? inputDoc.value : '';
    const documentoTrimmed = String(rawDocumento || '').trim();
    const fechaNacValor = inputFechaNac && inputFechaNac.value ? inputFechaNac.value.trim() : '';
    const telefonoTrimmed = (inputTel ? inputTel.value : '').trim();
    const correoTrimmed = (inputCorreo ? inputCorreo.value : '').trim();

    if (!nombreTrimmed || !documentoTrimmed) {
        if (!nombreTrimmed && inputNombre) mostrarErrorCampo(inputNombre, 'Ingresa el nombre o razón social.');
        if (!documentoTrimmed && inputDoc) mostrarErrorCampo(inputDoc, 'Ingresa la cédula o NIT.');
        return mostrarNotificacion('alerta', 'Datos Incompletos', 'Completa los campos requeridos con (*).');
    }

    if (inputFechaNac && inputFechaNac.required && !fechaNacValor) {
        mostrarErrorCampo(inputFechaNac, 'Indica la fecha de nacimiento o creación.');
        return mostrarNotificacion('alerta', 'Datos Incompletos', 'Completa los campos requeridos con (*).');
    }

    let fechaNacNormalizada = null;
    if (fechaNacValor) {
        fechaNacNormalizada = normalizarFechaNacimiento(fechaNacValor);
        if (!fechaNacNormalizada) {
            mostrarErrorCampo(inputFechaNac, 'Usa formato YYYY-MM-DD o ----MM-DD.');
            mostrarNotificacion('alerta', 'Fecha Inválida', 'Ingresa una fecha de nacimiento válida (YYYY-MM-DD o sin año como ----MM-DD).');
            if (inputFechaNac) {
                inputFechaNac.focus();
                if (typeof inputFechaNac.select === 'function') inputFechaNac.select();
            }
            return;
        }
    }

    if (!validarTelefono(telefonoTrimmed)) {
        if (inputTel) mostrarErrorCampo(inputTel, 'Número de teléfono no válido.');
        mostrarNotificacion('alerta', 'Teléfono Inválido', 'Ingresa un número de teléfono válido.');
        if (inputTel) {
            inputTel.focus();
            inputTel.select();
        }
        return;
    }

    if (!validarEmail(correoTrimmed)) {
        if (inputCorreo) mostrarErrorCampo(inputCorreo, 'Formato de correo no válido.');
        mostrarNotificacion('alerta', 'Correo Inválido', 'Ingresa un correo electrónico válido.');
        if (inputCorreo) {
            inputCorreo.focus();
            inputCorreo.select();
        }
        return;
    }

    const docNorm = normalizarDocumento(documentoTrimmed);

    if (docNorm !== '') {
        const duplicadoEnMemoria = store.globalDonantes.find(d => {
            if (store.editandoDonanteId && String(d.id) === String(store.editandoDonanteId)) {
                return false;
            }
            const dNorm = normalizarDocumento(d.documento);
            return dNorm !== '' && dNorm === docNorm;
        });

        if (duplicadoEnMemoria) {
            if (inputDoc) mostrarErrorCampo(inputDoc, 'Documento ya registrado en el sistema.');
            mostrarNotificacion('alerta', 'Documento Duplicado', 'Ya existe un donante registrado con este documento.');
            if (inputDoc) {
                inputDoc.focus();
                inputDoc.select();
            }
            return;
        }

        try {
            const { data: coincidenciasBD, error: errVerif } = await donantesService.buscarPorDocumento(documentoTrimmed);
            if (epoch !== getSesionEpoch()) return;
            if (!errVerif && Array.isArray(coincidenciasBD) && coincidenciasBD.length > 0) {
                const duplicadoBD = coincidenciasBD.find(d => {
                    if (store.editandoDonanteId && String(d.id) === String(store.editandoDonanteId)) {
                        return false;
                    }
                    const dDocNorm = normalizarDocumento(d.documento);
                    return dDocNorm !== '' && dDocNorm === docNorm;
                });
                if (duplicadoBD) {
                    if (inputDoc) mostrarErrorCampo(inputDoc, 'Documento ya registrado en la base de datos.');
                    mostrarNotificacion('alerta', 'Documento Duplicado', 'Ya existe un donante registrado con este documento en la base de datos.');
                    if (inputDoc) {
                        inputDoc.focus();
                        inputDoc.select();
                    }
                    return;
                }
            }
        } catch (errRemoto) {
            if (epoch !== getSesionEpoch()) return;
            console.warn('Advertencia en verificación remota de documento:', errRemoto);
        }
    }

    if (store.guardandoDonante) return;
    store.guardandoDonante = true;

    const btnGuardar = document.getElementById('btn-guardar-donante');
    const labelSpan = btnGuardar?.querySelector?.('.btn-content');
    const textoOriginal = labelSpan ? labelSpan.textContent : (btnGuardar ? btnGuardar.innerText : (store.editandoDonanteId ? 'Guardar Cambios' : 'Guardar datos'));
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

    const vinculaciones = [];
    if (document.getElementById('donante-vinculacion-padrino')?.checked) {
        vinculaciones.push('Padrino');
    }
    if (document.getElementById('donante-vinculacion-beneficiario')?.checked) {
        vinculaciones.push('Beneficiario');
    }

    const payload = {
        nombre: nombreTrimmed || 'Sin nombre registrado',
        documento: docNorm !== '' ? documentoTrimmed : null,
        fecha_nac: fechaNacNormalizada,
        telefono: telefonoTrimmed,
        correo: correoTrimmed,
        tipo: document.getElementById('donante-tipo').value,
        periodicidad: document.getElementById('donante-periodicidad').value,
        estado: document.getElementById('donante-estado').value,
        vinculaciones,
        nota: (document.getElementById('donante-nota').value || '').trim()
    };

    try {
        let targetId = store.editandoDonanteId;
        if (store.editandoDonanteId) {
            const { error } = await donantesService.actualizar(store.editandoDonanteId, payload);
            if (epoch !== getSesionEpoch()) return;
            if (error) {
                const infoError = clasificarErrorSupabase(error);
                return mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
            }
            cerrarModal('modal-donante', true);
            mostrarNotificacion('exito', 'Perfil Actualizado', 'Modificaciones guardadas en la base de datos.');
        } else {
            payload.fecha_registro = fechaActualColombia();
            const { data: resInsert, error } = await donantesService.insertar([payload]);
            if (epoch !== getSesionEpoch()) return;
            if (error) {
                const infoError = clasificarErrorSupabase(error);
                return mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
            }
            if (resInsert) {
                targetId = Array.isArray(resInsert) ? resInsert[0]?.id : resInsert?.id;
            }
            cerrarModal('modal-donante', true);
            mostrarNotificacion('exito', 'Registro Exitoso', 'Donante ingresado a la base de datos.');
        }

        const fechaRecVal = (document.getElementById('donante-fecha-recordatorio')?.value || '').trim();
        if (fechaRecVal && esFechaValida(fechaRecVal)) {
            const estadoRecVal = document.getElementById('donante-estado-recordatorio')?.value || 'Pendiente';
            const montoRecVal = parseFloat(document.getElementById('donante-monto-recordatorio')?.value) || null;
            const recExistente = targetId ? (store.globalRecordatorios.find(r => r.donante_id === targetId && r.estado_recordatorio !== 'Gestionado') ||
                store.globalRecordatorios.find(r => r.donante_id === targetId)) : null;

            const campos = {
                fecha_recordatorio: fechaRecVal,
                estado_recordatorio: estadoRecVal,
                monto_recordatorio: montoRecVal
            };
            const resultado = recExistente
                ? await recordatoriosService.actualizarRecordatorio(recExistente.id, campos)
                : targetId && await recordatoriosService.crearRecordatorio({ donante_id: targetId, ...campos });
            if (epoch !== getSesionEpoch()) return;
            if (!resultado || resultado.error) {
                mostrarNotificacion('alerta', 'Donante guardado',
                    'No se pudo confirmar el recordatorio. Revisa los recordatorios antes de volver a guardarlo.');
            }

        }

        if (window.cargarDatosSupabase) {
            await window.cargarDatosSupabase();
        }
    } catch (err) {
        if (epoch !== getSesionEpoch()) return;
        const infoError = clasificarErrorSupabase(err);
        mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
    } finally {
        store.guardandoDonante = false;
        if (btnGuardar) {
            btnGuardar.removeAttribute?.('aria-busy');
            btnGuardar.disabled = false;
            btnGuardar.classList?.remove('is-loading', 'opacity-70', 'cursor-not-allowed');
            if (labelSpan) labelSpan.textContent = textoOriginal;
            else btnGuardar.innerText = textoOriginal;
        }
    }
}

export function confirmarEliminarDonante(id) {
    const epoch = getSesionEpoch();
    if (!tienePermiso('eliminar_donantes')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Tu rol no tiene autorización para eliminar donantes.');
        return;
    }
    mostrarNotificacion('peligro', 'Eliminar Permanente', '¿Borrar permanentemente este donante, sus donaciones y sus recordatorios asociados?', async () => {
        if (store.eliminandoDonante) return;
        store.eliminandoDonante = true;
        try {
            // Las claves foráneas existentes hacen la cascada en una sola transacción.
            const { error: errDonante } = await donantesService.eliminar(id);
            if (epoch !== getSesionEpoch()) return;
            if (errDonante) {
                const info = clasificarErrorSupabase(errDonante);
                return mostrarNotificacion('peligro', info.titulo, info.mensaje);
            }

            mostrarNotificacion('exito', 'Eliminado', 'Registro borrado permanentemente.');
            if (window.cargarDatosSupabase) {
                await window.cargarDatosSupabase();
            }
        } catch (err) {
            if (epoch !== getSesionEpoch()) return;
            const info = clasificarErrorSupabase(err);
            mostrarNotificacion('peligro', info.titulo, info.mensaje);
        } finally {
            store.eliminandoDonante = false;
        }
    });
}

export function restablecerFiltrosDonantes() {
    if (typeof document === 'undefined') return;
    const inputBuscar = document.getElementById('buscar-donante');
    const selectVinc = document.getElementById('filtro-vinculacion-donante');
    const selectTipo = document.getElementById('filtro-tipo-donante');
    const selectPeri = document.getElementById('filtro-periodicidad-donante');
    const selectEstado = document.getElementById('filtro-estado-donante');
    const selectOrden = document.getElementById('orden-donantes');

    if (inputBuscar) inputBuscar.value = '';
    if (selectVinc) selectVinc.value = '';
    if (selectTipo) selectTipo.value = '';
    if (selectPeri) selectPeri.value = '';
    if (selectEstado) selectEstado.value = '';
    if (selectOrden) selectOrden.value = 'nombre_asc';

    paginaActualDonantes = 1;
    return renderizarTablaDonantes();
}

export function filtrarTablaDonantes() {
    paginaActualDonantes = 1;
    return renderizarTablaDonantes();
}

export async function renderizarTablaDonantes() {
    const reqId = ++consultaDonantesSeq;

    const inputBuscar = document.getElementById('buscar-donante');
    const selectVinc = document.getElementById('filtro-vinculacion-donante');
    const selectEstado = document.getElementById('filtro-estado-donante');
    const selectTipo = document.getElementById('filtro-tipo-donante');
    const selectPeri = document.getElementById('filtro-periodicidad-donante');
    const selectOrden = document.getElementById('orden-donantes');

    const criterios = {
        termino: inputBuscar ? inputBuscar.value : '',
        vinculacion: selectVinc ? selectVinc.value : '',
        estado: selectEstado ? selectEstado.value : '',
        tipo: selectTipo ? selectTipo.value : '',
        periodicidad: selectPeri ? selectPeri.value : ''
    };
    const orden = selectOrden ? selectOrden.value : 'nombre_asc';

    actualizarEstadoBotonLimpiar('buscar-donante', 'btn-limpiar-buscar-donante');
    actualizarIndicadoresOrdenDonantes(orden);

    const tbody = document.getElementById('tbody-donantes');
    if (!tbody) return;
    if (tbody.dataset && tbody.dataset.delegado !== '1') {
        tbody.dataset.delegado = '1';
        tbody.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-accion][data-donante-id]');
            if (!btn) return;
            const id = btn.getAttribute('data-donante-id');
            const accion = btn.getAttribute('data-accion');
            if (!id) return;
            if (accion === 'ver') verDetalleDonante(id);
            else if (accion === 'editar') abrirModalDonante(id);
            else if (accion === 'eliminar') confirmarEliminarDonante(id);
        });
    }

    const chips = construirChipsDonantes(criterios, orden);
    const btnLimpiar = document.getElementById('btn-limpiar-filtros-donantes');
    if (btnLimpiar) btnLimpiar.classList.toggle('hidden', chips.length === 0);

    const chipsEl = document.getElementById('donantes-filtros-activos');
    renderizarChipsFiltros(
        chipsEl,
        chips,
        (key) => {
            if (key === 'termino' && inputBuscar) inputBuscar.value = '';
            else if (key === 'vinculacion' && selectVinc) selectVinc.value = '';
            else if (key === 'tipo' && selectTipo) selectTipo.value = '';
            else if (key === 'periodicidad' && selectPeri) selectPeri.value = '';
            else if (key === 'estado' && selectEstado) selectEstado.value = '';
            else if (key === 'orden' && selectOrden) selectOrden.value = 'nombre_asc';
            paginaActualDonantes = 1;
            renderizarTablaDonantes();
        },
        restablecerFiltrosDonantes
    );

    const tamanoPagina = REGISTROS_POR_PAGINA_DEFAULT;
    let itemsPagina;
    let totalFiltrados;
    const indicadorCarga = typeof document !== 'undefined' ? document.getElementById('donantes-buscando-indicador') : null;

    if (criterios.periodicidad === 'proximas3dias') {
        if (indicadorCarga) indicadorCarga.classList?.add('hidden');
        const filtradosLocal = ordenarDonantes(filtrarDonantes(store.globalDonantes, criterios), orden);
        const pagLocal = paginarLista(filtradosLocal, paginaActualDonantes, tamanoPagina);
        paginaActualDonantes = pagLocal.paginaActual;
        itemsPagina = pagLocal.itemsPagina;
        totalFiltrados = pagLocal.totalRegistros;
    } else {
        if (indicadorCarga) indicadorCarga.classList?.remove('hidden');
        renderizarSkeletonTabla(tbody, 7, 5);
        try {
            let resPag = await donantesService.listarPaginado({
                pagina: paginaActualDonantes,
                porPagina: tamanoPagina,
                ...criterios,
                orden
            });

            if (reqId !== consultaDonantesSeq) return;

            if (resPag?.error) {
                const infoError = clasificarErrorSupabase(resPag.error);
                mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
                return;
            }

            totalFiltrados = Number.isFinite(Number(resPag?.count))
                ? Number(resPag.count)
                : (Array.isArray(resPag?.data) ? resPag.data.length : 0);

            const totalPaginasCalc = Math.max(1, Math.ceil(totalFiltrados / tamanoPagina));
            if (paginaActualDonantes > totalPaginasCalc && totalFiltrados > 0) {
                paginaActualDonantes = totalPaginasCalc;
                resPag = await donantesService.listarPaginado({
                    pagina: paginaActualDonantes,
                    porPagina: tamanoPagina,
                    ...criterios,
                    orden
                });
                if (reqId !== consultaDonantesSeq) return;
                if (resPag?.error) {
                    const infoError = clasificarErrorSupabase(resPag.error);
                    mostrarNotificacion('peligro', infoError.titulo, infoError.mensaje);
                    return;
                }
                totalFiltrados = Number.isFinite(Number(resPag?.count)) ? Number(resPag.count) : totalFiltrados;
            }

            const flagsPorId = new Map(
                (Array.isArray(store.globalDonantes) ? store.globalDonantes : [])
                    .filter(d => d && d.id !== null && d.id !== undefined && d._flagProximaDonacion)
                    .map(d => [String(d.id), d._flagProximaDonacion])
            );

            itemsPagina = (Array.isArray(resPag?.data) ? resPag.data : []).map(d => {
                const flagMemoria = flagsPorId.get(String(d?.id));
                return flagMemoria && !d._flagProximaDonacion
                    ? { ...d, _flagProximaDonacion: flagMemoria }
                    : d;
            });
        } finally {
            if (reqId === consultaDonantesSeq && indicadorCarga) {
                indicadorCarga.classList?.add('hidden');
            }
        }
    }

    if (reqId !== consultaDonantesSeq) return;
    tbody.innerHTML = '';

    const totalPaginas = Math.max(1, Math.ceil(totalFiltrados / tamanoPagina));
    paginaActualDonantes = Math.min(Math.max(1, paginaActualDonantes), totalPaginas);
    const desdeIndice = totalFiltrados === 0 ? 0 : ((paginaActualDonantes - 1) * tamanoPagina) + 1;
    const hastaIndice = totalFiltrados === 0 ? 0 : Math.min(desdeIndice + itemsPagina.length - 1, totalFiltrados);

    const paginacion = {
        itemsPagina,
        totalRegistros: totalFiltrados,
        totalPaginas,
        paginaActual: paginaActualDonantes,
        desdeIndice,
        hastaIndice,
        porPagina: tamanoPagina
    };

    const paginacionEl = document.getElementById('donantes-paginacion');
    renderizarControlesPaginacion(paginacionEl, paginacion, (nuevaPagina) => {
        cambiarPaginaDonantes(nuevaPagina);
    });

    const tieneFiltrosActivos = Boolean(
        String(criterios.termino || '').trim() ||
        criterios.vinculacion ||
        criterios.tipo ||
        criterios.periodicidad ||
        criterios.estado
    );
    const totalBaseMemoria = Number.isFinite(Number(store.totalDonantesBD)) && Number(store.totalDonantesBD) > 0
        ? Number(store.totalDonantesBD)
        : (Array.isArray(store.globalDonantes) ? store.globalDonantes.length : 0);
    const totalBase = (!tieneFiltrosActivos && totalFiltrados > 0)
        ? totalFiltrados
        : Math.max(totalBaseMemoria, totalFiltrados);

    const resumenEl = document.getElementById('donantes-resumen-resultados');
    if (resumenEl) {
        const sufijo = totalFiltrados === 1 ? 'registro' : 'registros';
        if (paginacion.totalPaginas > 1) {
            resumenEl.textContent = `Mostrando ${paginacion.desdeIndice}–${paginacion.hastaIndice} de ${totalFiltrados} ${sufijo} (Total: ${totalBase})`;
        } else {
            resumenEl.textContent = `Mostrando ${totalFiltrados} de ${totalBase} ${sufijo}`;
        }
    }

    if (totalFiltrados === 0 || itemsPagina.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="px-6 py-12 text-center"><div class="flex flex-col items-center justify-center max-w-sm mx-auto"><div class="w-12 h-12 rounded-xl bg-subtle text-muted flex items-center justify-center mb-3"><i class="fa-solid fa-users-slash text-xl" aria-hidden="true"></i></div><p class="font-bold text-ink text-sm mb-1">No se encontraron personas</p><p class="text-xs text-muted">Verifica los filtros o el término de búsqueda ingresado.</p></div></td></tr>`;
        return;
    }

    paginacion.itemsPagina.forEach(d => {
        const tr = document.createElement('tr');

        const docVacio = !d.documento || String(d.documento).trim() === '';
        const telVacio = !d.telefono || String(d.telefono).trim() === '';
        const correoVacio = !d.correo || String(d.correo).trim() === '';
        const nombreVacio = !d.nombre || d.nombre.trim() === '' || d.nombre === 'Sin nombre registrado';
        const tipoVacio = !d.tipo || String(d.tipo).trim() === '';
        const periVacia = !d.periodicidad || String(d.periodicidad).trim() === '';
        const estadoVacio = !d.estado || String(d.estado).trim() === '';

        const tieneCamposFaltantes = docVacio || telVacio || correoVacio || nombreVacio || tipoVacio || periVacia;

        if (tieneCamposFaltantes) {
            tr.className = 'border-b border-line bg-critical/30 hover:bg-critical/50 transition-colors';
        } else {
            tr.className = 'border-b border-line hover:bg-canvas transition-colors';
        }

        const badgeEstado = estadoVacio
            ? '<span class="ui-badge ui-badge-danger"><i class="fa-solid fa-circle-exclamation text-xs" aria-hidden="true"></i><span>Sin estado</span></span>'
            : crearBadgeEstadoHTML(d.estado);

        const idSeguro = escapeHTML(d.id);
        let flagHtml = '';
        let botonContactoProximo = '';

        if (d._flagProximaDonacion && d._flagProximaDonacion.activa) {
            const f = d._flagProximaDonacion;
            const plazoBadge = f.diasFaltantes === 0
                ? '<span class="bg-brand-yellow text-warning border border-[#EAB308] px-2 py-0.5 rounded text-xs font-bold uppercase tracking-wider tabular-nums">Hoy</span>'
                : f.diasFaltantes === 1
                    ? '<span class="bg-caution text-warning border border-line px-2 py-0.5 rounded text-xs font-bold tabular-nums">Mañana</span>'
                    : `<span class="bg-caution text-warning border border-line px-2 py-0.5 rounded text-xs font-bold tabular-nums">En ${escapeHTML(f.diasFaltantes)}d</span>`;

            flagHtml = `
                <div class="inline-flex items-center gap-1.5 px-2 py-0.5 mt-1 rounded-md bg-caution border border-line text-xs font-semibold text-warning" title="Próxima donación esperada el ${escapeHTML(f.fechaEsperadaStr)} (${escapeHTML(f.motivo)})">
                    <i class="fa-solid fa-clock text-xs text-[#CA8A04]" aria-hidden="true"></i>
                    <span class="truncate">Próxima donación:</span>
                    ${plazoBadge}
                </div>
            `;

            if (d.telefono) {
                const msg = `Hola ${d.nombre}, te saludamos de FundaciónCRM para confirmar los detalles de tu próximo aporte programado para el ${f.fechaEsperadaStr}. ¡Muchas gracias por tu valioso apoyo!`;
                let telLimpio = String(d.telefono).replace(/\D/g, '');
                if (telLimpio.length === 10 && telLimpio.startsWith('3')) telLimpio = '57' + telLimpio;
                if (telLimpio) {
                    const urlWa = sanitizarUrlSegura(`https://wa.me/${telLimpio}?text=${encodeURIComponent(msg)}`, ['https:']);
                    botonContactoProximo = `<a href="${escapeHTML(urlWa)}" target="_blank" rel="noopener noreferrer" class="ui-icon-btn text-success hover:text-success hover:bg-positive" title="Contactar por WhatsApp sobre próxima donación" aria-label="Contactar por WhatsApp"><i class="fa-brands fa-whatsapp text-sm"></i></a>`;
                }
            }
        }

        let botonesAcciones = `${botonContactoProximo}<button type="button" data-accion="ver" data-donante-id="${idSeguro}" class="ui-icon-btn" title="Ver Detalle" aria-label="Ver detalle"><i class="fa-solid fa-eye"></i></button>`;
        if (tienePermiso('editar_donantes')) {
            botonesAcciones += `<button type="button" data-accion="editar" data-donante-id="${idSeguro}" class="ui-icon-btn" title="Editar" aria-label="Editar donante"><i class="fa-solid fa-pen"></i></button>`;
        }
        if (tienePermiso('eliminar_donantes')) {
            botonesAcciones += `<button type="button" data-accion="eliminar" data-donante-id="${idSeguro}" class="ui-icon-btn danger" title="Eliminar" aria-label="Eliminar donante"><i class="fa-solid fa-trash"></i></button>`;
        }

        const avatarHtml = crearAvatarInicialesHTML(nombreVacio ? '?' : d.nombre, d.id, 'sm');
        const nombreHtml = nombreVacio
            ? crearBotonNombreDonanteHTML(d.id, 'Sin nombre registrado', {
                className: 'font-bold text-xs',
                title: 'Ver ficha completa del donante',
                contenidoHtml: `<span class="inline-flex items-center gap-1.5 text-danger bg-critical border border-line px-2 py-0.5 rounded-md text-xs font-bold"><i class="fa-solid fa-triangle-exclamation text-xs"></i> Sin nombre registrado</span>`
            })
            : crearBotonNombreDonanteHTML(d.id, d.nombre, {
                className: 'font-semibold text-ink text-sm'
            });

        const alertaFaltantes = tieneCamposFaltantes
            ? `<div class="inline-flex items-center gap-1 px-2 py-0.5 mt-1 rounded-md bg-critical/70 border border-line text-xs font-semibold text-danger" title="Este registro tiene datos faltantes. Haz clic en el lápiz para completarlos."><i class="fa-solid fa-circle-exclamation text-xs text-danger"></i> Datos incompletos</div>`
            : '';

        const docHtml = docVacio
            ? `<span class="ui-badge ui-badge-danger"><i class="fa-solid fa-id-card-clip text-xs"></i> Sin documento</span>`
            : `<span class="font-mono-tabular text-xs font-medium text-ink">${escaparHTML(d.documento)}</span>`;

        const telHtml = telVacio
            ? `<div class="inline-flex items-center gap-1 text-danger bg-critical border border-line px-1.5 py-0.5 rounded text-xs font-semibold"><i class="fa-solid fa-phone-slash text-xs"></i> Sin teléfono</div>`
            : `<div class="text-sm font-medium text-ink tabular-nums">${escaparHTML(d.telefono)}</div>`;

        const correoHtml = correoVacio
            ? `<div class="inline-flex items-center gap-1 text-danger bg-critical border border-line px-1.5 py-0.5 rounded text-xs font-semibold mt-0.5"><i class="fa-solid fa-envelope text-xs"></i> Sin correo</div>`
            : `<div class="text-xs text-muted truncate max-w-[200px]">${escaparHTML(d.correo)}</div>`;

        const tipoHtml = tipoVacio
            ? `<div class="text-danger bg-critical border border-line px-1.5 py-0.5 rounded text-xs font-semibold inline-block">Sin tipo</div>`
            : `<div class="text-sm text-ink">${escaparHTML(d.tipo)}</div>`;

        const periHtml = periVacia
            ? `<div class="text-danger bg-critical border border-line px-1.5 py-0.5 rounded text-xs font-semibold inline-block mt-0.5">Sin periodicidad</div>`
            : `<div class="text-xs font-semibold text-link">${escaparHTML(d.periodicidad)}</div>`;

        const vinculacionHtml = renderizarBadgesVinculacionHTML(d);

        tr.innerHTML = `
            <td class="px-5 py-3.5">
                <div class="flex items-start gap-3">
                    ${avatarHtml}
                    <div class="min-w-0">
                        ${nombreHtml}
                        <div class="text-xs text-muted mt-0.5 tabular-nums">Registrado: ${escaparHTML(fechaCortaCO(d.fecha_registro || '-'))}</div>
                        <div class="flex flex-wrap items-center gap-1.5">
                            ${alertaFaltantes}
                            ${flagHtml}
                        </div>
                    </div>
                </div>
            </td>
            <td class="px-5 py-3.5">${docHtml}</td>
            <td class="px-5 py-3.5">${vinculacionHtml}</td>
            <td class="px-5 py-3.5">
                <details class="contact">
                    <summary>Ver contacto</summary>
                    ${telHtml}
                    ${correoHtml}
                </details>
            </td>
            <td class="px-5 py-3.5">
                ${tipoHtml}
                ${periHtml}
            </td>
            <td class="px-5 py-3.5">${badgeEstado}</td>
            <td class="px-5 py-3.5 text-right whitespace-nowrap space-x-1">
                ${botonesAcciones}
            </td>
        `;
        rotularFila(tr, tbody);
        tbody.appendChild(tr);
    });
}

// Re-exportar funcionalidades de la Ficha 360° de Detalle
export {
    verDetalleDonante,
    actualizarMetricasDetalle,
    editarDonanteDesdeDetalle,
    registrarDonacionDesdeDetalle
};


export { poblarSelectDonantes } from '../donaciones/index.js';

