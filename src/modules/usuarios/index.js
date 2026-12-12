/**
 * Módulo de Gestión de Usuarios y Roles (Panel de Administrador)
 */
import { getSesionEpoch } from '../../services/auth.js';
import { validarNuevaPassword } from '../../utils/credenciales.js';
import * as usuariosService from '../../services/usuariosService.js';
import { getUsuarioActual, tienePermiso, puedeModificarUsuario, esUsuarioOcultoCRM } from '../../utils/permissions.js';
import { clasificarErrorSupabase } from '../../utils/supabaseErrors.js';
import { escapeHTML, escaparHTML } from '../../utils/formatters.js';
import { mostrarNotificacion } from '../../components/toast.js';
import { cerrarModal, registrarFocoAperturaModal } from '../../components/modal.js';
import {
    crearAvatarInicialesHTML,
    crearBadgeEstadoHTML,
    renderizarSkeletonTabla,
    mostrarErrorCampo,
    limpiarErroresFormulario
} from '../../components/ui/helpers.js';

let listaUsuariosGlobal = [];
let consultaUsuariosSeq = 0;
let avisoPendiente;

export function setListaUsuarios(lista) {
    listaUsuariosGlobal = Array.isArray(lista) ? lista.filter(u => !esUsuarioOcultoCRM(u)) : [];
}

export function getListaUsuarios() {
    return listaUsuariosGlobal;
}

export function limpiarListaUsuarios() {
    clearTimeout(avisoPendiente);
    consultaUsuariosSeq++;
    listaUsuariosGlobal = [];
}

export function actualizarUIPerfilUsuario(usuario) {
    if (!usuario) return;

    const nombreEl = document.getElementById('user-profile-name');
    const rolEl = document.getElementById('user-profile-role');
    const avatarEl = document.getElementById('user-avatar-initials');
    const seccionAdmin = document.getElementById('seccion-admin-sidebar');
    const labelAyuda = document.getElementById('sidebar-label-ayuda');
    const btnTabUsuarios = document.getElementById('btn-tab-usuarios');
    const btnTabAuditoria = document.getElementById('btn-tab-auditoria');
    const btnNuevoDonante = document.getElementById('btn-nuevo-donante');
    const btnRegistrarDonacion = document.getElementById('btn-registrar-donacion');

    const displayNameEl = document.getElementById('user-display-name');
    const displayDocEl = document.getElementById('user-display-doc');
    const displayRoleEl = document.getElementById('user-display-role');
    const headerNameEl = document.getElementById('header-user-name');
    const headerRoleEl = document.getElementById('header-user-role');
    const headerAvatarEl = document.getElementById('header-avatar-initials');

    const rolCapitalizado = usuario.rol ? (usuario.rol.charAt(0).toUpperCase() + usuario.rol.slice(1)) : 'Lector';
    const partes = (usuario.nombre || 'Usuario').trim().split(/\s+/);
    const iniciales = (((partes[0]?.[0] || '') + (partes[1]?.[0] || '')) || 'U').toUpperCase();

    if (nombreEl) nombreEl.innerText = usuario.nombre || 'Usuario';
    if (rolEl) rolEl.innerText = rolCapitalizado;
    if (avatarEl) avatarEl.innerText = iniciales;

    if (displayNameEl) displayNameEl.innerText = usuario.nombre || 'Usuario';
    if (displayDocEl) displayDocEl.innerText = `Doc: ${usuario.documento || '---'}`;
    if (displayRoleEl) displayRoleEl.innerText = rolCapitalizado;

    if (headerNameEl) headerNameEl.innerText = usuario.nombre || 'Usuario';
    if (headerRoleEl) headerRoleEl.innerText = (usuario.rol || 'lector').toUpperCase();
    if (headerAvatarEl) headerAvatarEl.innerText = iniciales;

    const puedeAdminUsuarios = tienePermiso('administrar_usuarios');
    const puedeVerAuditoria = tienePermiso('ver_auditoria');
    const tieneSeccionAdmin = puedeAdminUsuarios || puedeVerAuditoria;

    if (seccionAdmin) seccionAdmin.classList.toggle('hidden', !tieneSeccionAdmin);
    if (btnTabUsuarios) btnTabUsuarios.classList.toggle('hidden', !puedeAdminUsuarios);
    if (btnTabAuditoria) btnTabAuditoria.classList.toggle('hidden', !puedeVerAuditoria);
    if (labelAyuda) labelAyuda.classList.remove('hidden');

    const puedeCrearDonantes = tienePermiso('crear_donantes');
    const puedeEditarDonantes = tienePermiso('editar_donantes');
    const puedeCrearDonaciones = tienePermiso('crear_donaciones');
    const puedeExportarExcel = tienePermiso('exportar_excel');
    const puedeImportar = tienePermiso('importar_donaciones');
    const puedeCrearRecordatorios = tienePermiso('crear_recordatorios');
    const puedeDestinaciones = tienePermiso('administrar_destinaciones');
    const puedeHerramientas = puedeExportarExcel || puedeImportar || puedeDestinaciones;

    if (btnNuevoDonante) btnNuevoDonante.classList.toggle('hidden', !puedeCrearDonantes);
    if (btnRegistrarDonacion) btnRegistrarDonacion.classList.toggle('hidden', !puedeCrearDonaciones);

    const dashAccionesRapidas = document.getElementById('dashboard-acciones-rapidas');
    const btnDashDonante = document.getElementById('btn-dashboard-nuevo-donante');
    const btnDashDonacion = document.getElementById('btn-dashboard-registrar-aporte');
    const btnExportSeg = document.getElementById('btn-exportar-seguimiento');
    const btnProgRec = document.getElementById('btn-programar-recordatorio');
    const btnTabHerramientas = document.getElementById('btn-tab-herramientas');

    if (dashAccionesRapidas) dashAccionesRapidas.classList.toggle('hidden', !puedeCrearDonantes && !puedeCrearDonaciones);
    if (btnDashDonante) btnDashDonante.classList.toggle('hidden', !puedeCrearDonantes);
    if (btnDashDonacion) btnDashDonacion.classList.toggle('hidden', !puedeCrearDonaciones);
    if (btnExportSeg) btnExportSeg.classList.toggle('hidden', !puedeExportarExcel);
    if (btnProgRec) btnProgRec.classList.toggle('hidden', !puedeCrearRecordatorios);
    if (btnTabHerramientas) btnTabHerramientas.classList.toggle('hidden', !puedeHerramientas);

    // Tarjetas del módulo Herramientas
    const cardExportar = document.getElementById('card-exportar-excel');
    const cardImportarDonaciones = document.getElementById('card-importar-donaciones');
    const cardImportarDonantes = document.getElementById('card-importar-donantes');
    const cardDestinaciones = document.getElementById('card-destinaciones');

    document.getElementById('asistente-importacion-tarjeta')?.classList.toggle('hidden', !puedeImportar);
    document.getElementById('informes-configurables')?.classList.toggle('hidden', !puedeExportarExcel);
    if (cardExportar) cardExportar.classList.toggle('hidden', !puedeExportarExcel);
    if (cardImportarDonaciones) cardImportarDonaciones.classList.toggle('hidden', !puedeImportar);
    if (cardImportarDonantes) cardImportarDonantes.classList.toggle('hidden', !puedeImportar);
    if (cardDestinaciones) cardDestinaciones.classList.toggle('hidden', !puedeDestinaciones);

    // Botones de escritura en Ficha 360° de Donante
    const btnDetEditar = document.getElementById('btn-detalle-editar-donante');
    const btnDetCompletar = document.getElementById('btn-detalle-completar-datos');
    const btnDetEditarFooter = document.getElementById('btn-detalle-editar-donante-footer');
    const btnDetNuevaDonacion = document.getElementById('btn-detalle-nueva-donacion');
    const btnDetPrimerAporte = document.getElementById('btn-detalle-primer-aporte');

    if (btnDetEditar) btnDetEditar.classList.toggle('hidden', !puedeEditarDonantes);
    if (btnDetCompletar) btnDetCompletar.classList.toggle('hidden', !puedeEditarDonantes);
    if (btnDetEditarFooter) btnDetEditarFooter.classList.toggle('hidden', !puedeEditarDonantes);
    if (btnDetNuevaDonacion) btnDetNuevaDonacion.classList.toggle('hidden', !puedeCrearDonaciones);
    if (btnDetPrimerAporte) btnDetPrimerAporte.classList.toggle('hidden', !puedeCrearDonaciones);
}

export async function cargarYRenderizarUsuarios() {
    if (!tienePermiso('administrar_usuarios')) {
        mostrarNotificacion('peligro', 'Acceso Restringido', 'Solo los administradores pueden gestionar usuarios.');
        return;
    }

    const reqId = ++consultaUsuariosSeq;
    const tbody = document.getElementById('tbody-usuarios');
    if (tbody) {
        if (typeof document?.createDocumentFragment === 'function' && typeof tbody.appendChild === 'function') {
            renderizarSkeletonTabla(tbody, 6, 4);
        } else {
            tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-10 text-center text-muted font-medium"><i class="fa-solid fa-circle-notch fa-spin text-xl text-link mb-2 block"></i> Cargando usuarios...</td></tr>`;
        }
    }

    try {
        const respuesta = await usuariosService.listarUsuarios();
        if (reqId !== consultaUsuariosSeq) return;
        const data = Array.isArray(respuesta) ? respuesta : (respuesta?.data || []);
        const error = Array.isArray(respuesta) ? null : respuesta?.error;
        if (error) {
            const errInfo = clasificarErrorSupabase(error);
            if (tbody) {
                tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-10 text-center text-danger font-medium"><i class="fa-solid fa-circle-exclamation text-xl mb-2 block"></i> ${escaparHTML(errInfo.mensaje)}</td></tr>`;
            }
            return;
        }

        listaUsuariosGlobal = Array.isArray(data) ? data.filter(u => !esUsuarioOcultoCRM(u)) : [];
        filtrarTablaUsuarios();
    } catch (err) {
        if (reqId !== consultaUsuariosSeq) return;
        console.error('Error al listar usuarios:', err);
        if (tbody) {
            tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-10 text-center text-danger font-medium">Error inesperado al cargar la lista de usuarios.</td></tr>`;
        }
    }
}

export function filtrarTablaUsuarios() {
    const tbody = document.getElementById('tbody-usuarios');
    if (!tbody) return;
    if (tbody.dataset.delegado !== '1') {
        tbody.dataset.delegado = '1';
        tbody.addEventListener('click', (e) => {
            const btn = e.target.closest('button[data-accion][data-user-id]');
            if (!btn) return;
            const userId = btn.getAttribute('data-user-id');
            const accion = btn.getAttribute('data-accion');
            const target = listaUsuariosGlobal.find(item => String(item.id) === String(userId));
            if (!target) return;
            if (accion === 'cambiar-rol') {
                abrirModalCambiarRol(target.id, target.nombre || 'Sin nombre', target.documento || '-', target.rol);
            } else if (accion === 'cambiar-password') {
                abrirModalCambiarPassword(target.id, target.nombre || 'Sin nombre', target.documento || '-');
            } else if (accion === 'toggle-estado') {
                alternarEstadoUsuario(target.id, Boolean(target.activo), target.nombre || 'Sin nombre');
            }
        });
    }

    const busquedaInput = document.getElementById('filtro-usuarios-busqueda');
    const rolSelect = document.getElementById('filtro-usuarios-rol');
    const estadoSelect = document.getElementById('filtro-usuarios-estado');

    const busqueda = (busquedaInput?.value || '').trim().toLowerCase();
    const rolFiltro = (rolSelect?.value || '').trim();
    const estadoFiltro = (estadoSelect?.value || '').trim();

    const filtrados = listaUsuariosGlobal.filter(u => {
        if (esUsuarioOcultoCRM(u)) return false;

        const matchBusqueda = !busqueda ||
            (u.nombre && u.nombre.toLowerCase().includes(busqueda)) ||
            (u.documento && u.documento.toLowerCase().includes(busqueda));

        const matchRol = !rolFiltro || u.rol === rolFiltro;
        const matchEstado = !estadoFiltro ||
            (estadoFiltro === 'activo' && u.activo === true) ||
            (estadoFiltro === 'inactivo' && u.activo === false);

        return matchBusqueda && matchRol && matchEstado;
    });

    if (filtrados.length === 0) {
        tbody.innerHTML = `<tr><td colspan="6" class="px-6 py-10 text-center text-muted font-medium">No se encontraron usuarios con los criterios indicados.</td></tr>`;
        return;
    }

    const usuarioSesion = getUsuarioActual();

    tbody.innerHTML = filtrados.map(u => {
        const idSeguro = escaparHTML(u.id);
        const nombreSeguro = escaparHTML(u.nombre || 'Sin nombre');
        const docSeguro = escaparHTML(u.documento || '-');
        const fechaReg = u.created_at ? new Date(u.created_at).toLocaleDateString() : '-';

        let badgeRol;
        if (u.rol === 'admin') {
            badgeRol = '<span class="ui-badge ui-badge-brand">Administrador</span>';
        } else if (u.rol === 'operador') {
            badgeRol = '<span class="ui-badge ui-badge-info">Operador</span>';
        } else {
            badgeRol = '<span class="ui-badge ui-badge-neutral">Lector</span>';
        }

        const badgeEstado = crearBadgeEstadoHTML(u.activo ? 'Activo' : 'Inactivo');

        const esMismoUsuario = usuarioSesion && usuarioSesion.id === u.id;
        const checkJerarquia = puedeModificarUsuario(usuarioSesion, u);
        const jerarquiaPermitida = checkJerarquia.permitido;

        let btnCambiarRol;
        let btnCambiarPassword;
        let btnToggleEstado;

        if (!jerarquiaPermitida) {
            btnCambiarRol = `
                <button type="button" disabled class="ui-icon-btn opacity-30 cursor-not-allowed text-muted" title="Acceso Denegado: No tienes permisos para modificar el rol de un administrador de mayor o igual jerarquía." aria-label="Cambiar rol no permitido">
                    <i class="fa-solid fa-shield-halved" aria-hidden="true"></i>
                </button>
            `;
            btnCambiarPassword = `
                <button type="button" disabled class="ui-icon-btn warn opacity-30 cursor-not-allowed text-muted" title="Acceso Denegado: No tienes permisos para modificar a un administrador de mayor o igual jerarquía." aria-label="Restablecer contraseña no permitido">
                    <i class="fa-solid fa-key" aria-hidden="true"></i>
                </button>
            `;
            btnToggleEstado = `
                <button type="button" disabled class="ui-icon-btn opacity-30 cursor-not-allowed text-muted" title="Acceso Denegado: No tienes permisos para desactivar a un administrador de mayor o igual jerarquía." aria-label="Modificar estado no permitido">
                    <i class="fa-solid fa-user-lock" aria-hidden="true"></i>
                </button>
            `;
        } else {
            btnCambiarRol = `
                <button type="button" data-accion="cambiar-rol" data-user-id="${idSeguro}" class="ui-icon-btn" title="Cambiar Rol" aria-label="Cambiar rol de ${nombreSeguro}">
                    <i class="fa-solid fa-shield-halved" aria-hidden="true"></i>
                </button>
            `;
            btnCambiarPassword = `
                <button type="button" data-accion="cambiar-password" data-user-id="${idSeguro}" class="ui-icon-btn warn" title="Restablecer Contraseña" aria-label="Restablecer contraseña de ${nombreSeguro}">
                    <i class="fa-solid fa-key" aria-hidden="true"></i>
                </button>
            `;
            if (u.activo) {
                btnToggleEstado = `<button type="button" data-accion="toggle-estado" data-user-id="${idSeguro}" class="ui-icon-btn danger" title="Desactivar usuario" aria-label="Desactivar a ${nombreSeguro}"><i class="fa-solid fa-user-slash" aria-hidden="true"></i></button>`;
            } else {
                btnToggleEstado = `<button type="button" data-accion="toggle-estado" data-user-id="${idSeguro}" class="ui-icon-btn" title="Activar usuario" aria-label="Activar a ${nombreSeguro}"><i class="fa-solid fa-user-check" aria-hidden="true"></i></button>`;
            }
        }

        return `
            <tr class="border-b border-line hover:bg-canvas/80 transition-colors">
                <td class="px-5 py-4" data-label="Usuario">
                    <div class="flex items-center gap-3">
                        ${crearAvatarInicialesHTML(u.nombre, u.id, 'sm')}
                        <div class="min-w-0">
                            <div class="font-semibold text-ink text-sm">${nombreSeguro}</div>
                            ${esMismoUsuario ? '<span class="ui-badge ui-badge-info mt-0.5">Tu cuenta actual</span>' : ''}
                        </div>
                    </div>
                </td>
                <td class="px-5 py-4 font-mono-tabular text-xs text-muted" data-label="Documento">${docSeguro}</td>
                <td class="px-5 py-4" data-label="Rol">${badgeRol}</td>
                <td class="px-5 py-4" data-label="Estado">${badgeEstado}</td>
                <td class="px-5 py-4 font-mono-tabular text-xs text-muted" data-label="Registrado">${escapeHTML(fechaReg)}</td>
                <td class="px-5 py-4 text-right whitespace-nowrap" data-label="Acciones">
                    <div class="inline-flex items-center justify-end gap-1">
                        ${btnCambiarRol}
                        ${btnCambiarPassword}
                        ${btnToggleEstado}
                    </div>
                </td>
            </tr>
        `;
    }).join('');
}

export function abrirModalNuevoUsuario() {
    if (!tienePermiso('administrar_usuarios')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'No tienes autorización para crear usuarios.');
        return;
    }
    const form = document.getElementById('form-usuario');
    if (form) {
        form.reset?.();
        limpiarErroresFormulario(form);
    }
    const modal = document.getElementById('modal-usuario');
    if (modal) modal.classList.remove('hidden');
    registrarFocoAperturaModal('modal-usuario');
    const inputNombre = document.getElementById('usuario-nombre');
    if (inputNombre) inputNombre.focus?.();
}

export async function guardarUsuario() {
    const epoch = getSesionEpoch();
    if (!tienePermiso('administrar_usuarios')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'No tienes autorización para registrar usuarios.');
        return;
    }

    const form = document.getElementById('form-usuario');
    limpiarErroresFormulario(form);

    const inputNombre = document.getElementById('usuario-nombre');
    const inputDoc = document.getElementById('usuario-documento');
    const inputPwd = document.getElementById('usuario-password');
    const selectRol = document.getElementById('usuario-rol');
    const btnGuardar = document.getElementById('btn-guardar-usuario');

    const nombre = inputNombre ? inputNombre.value.trim() : '';
    const documento = inputDoc ? inputDoc.value.trim() : '';
    const password = inputPwd ? inputPwd.value : '';
    const rol = selectRol ? selectRol.value : 'operador';

    if (!nombre) {
        mostrarErrorCampo(inputNombre, 'Ingresa el nombre completo del usuario.');
        mostrarNotificacion('alerta', 'Campo requerido', 'Por favor ingresa el nombre completo del usuario.');
        if (inputNombre) inputNombre.focus?.();
        return;
    }

    if (!documento) {
        mostrarErrorCampo(inputDoc, 'Ingresa el documento de identidad.');
        mostrarNotificacion('alerta', 'Campo requerido', 'Por favor ingresa el documento de identidad.');
        if (inputDoc) inputDoc.focus?.();
        return;
    }

    const errorPassword = validarNuevaPassword(password);
    if (errorPassword) {
        mostrarErrorCampo(inputPwd, errorPassword);
        mostrarNotificacion('alerta', 'Contraseña inválida', errorPassword);
        if (inputPwd) inputPwd.focus?.();
        return;
    }

    const labelSpan = btnGuardar?.querySelector?.('.btn-content');
    let textoOriginal = '';
    if (btnGuardar) {
        btnGuardar.disabled = true;
        if (labelSpan) {
            btnGuardar.classList?.add('is-loading');
        } else {
            textoOriginal = btnGuardar.innerHTML;
            btnGuardar.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin mr-1.5"></i> Creando usuario...';
        }
    }

    try {
        const { error } = await usuariosService.crearUsuario({ nombre, documento, password, rol });
        if (epoch !== getSesionEpoch()) return;
        if (error) {
            mostrarNotificacion('peligro', error.titulo || 'Error al crear', error.mensaje);
            if (error.codigo === 'PARCIAL') await cargarYRenderizarUsuarios();
            return;
        }

        cerrarModal('modal-usuario');
        mostrarNotificacion('exito', 'Usuario Creado', 'Se habilitó la nueva cuenta.');
        await cargarYRenderizarUsuarios();
    } catch (err) {
        if (epoch !== getSesionEpoch()) return;
        console.error('Error inesperado al crear usuario:', err);
        mostrarNotificacion('peligro', 'Error Inesperado', 'Error al procesar la solicitud.');
    } finally {
        if (btnGuardar) {
            btnGuardar.disabled = false;
            if (labelSpan) {
                btnGuardar.classList?.remove('is-loading');
            } else {
                btnGuardar.innerHTML = textoOriginal;
            }
        }
    }
}

export function abrirModalCambiarRol(id, nombre, documento, rolActual) {
    if (!tienePermiso('administrar_usuarios')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Solo administradores pueden modificar roles.');
        return;
    }

    const usuarioSesion = getUsuarioActual();
    const target = listaUsuariosGlobal.find(u => u.id === id);
    const checkJerarquia = puedeModificarUsuario(usuarioSesion, target);
    if (!checkJerarquia.permitido) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Acceso Denegado: No tienes permisos para modificar el rol de un administrador de mayor o igual jerarquía.');
        return;
    }

    const inputId = document.getElementById('cambiar-rol-user-id');
    const nombreEl = document.getElementById('cambiar-rol-user-nombre');
    const docEl = document.getElementById('cambiar-rol-user-doc');
    const selectNuevoRol = document.getElementById('cambiar-rol-nuevo-select');

    if (inputId) inputId.value = id;
    if (nombreEl) nombreEl.innerText = nombre;
    if (docEl) docEl.innerText = `Documento: ${documento}`;
    if (selectNuevoRol) selectNuevoRol.value = rolActual || 'operador';

    const modal = document.getElementById('modal-cambiar-rol');
    if (modal) modal.classList.remove('hidden');
    registrarFocoAperturaModal('modal-cambiar-rol');
}

export async function confirmarCambiarRol() {
    const epoch = getSesionEpoch();
    if (!tienePermiso('administrar_usuarios')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Solo administradores pueden modificar roles.');
        return;
    }

    const inputId = document.getElementById('cambiar-rol-user-id');
    const selectNuevoRol = document.getElementById('cambiar-rol-nuevo-select');
    const btnConfirmar = document.getElementById('btn-confirmar-cambiar-rol');

    const id = inputId ? inputId.value : '';
    const nuevoRol = selectNuevoRol ? selectNuevoRol.value : '';

    if (!id || !nuevoRol) return;

    const usuarioSesion = getUsuarioActual();
    const target = listaUsuariosGlobal.find(u => u.id === id);
    const checkJerarquia = puedeModificarUsuario(usuarioSesion, target);
    if (!checkJerarquia.permitido) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Acceso Denegado: No tienes permisos para modificar el rol de un administrador de mayor o igual jerarquía.');
        cerrarModal('modal-cambiar-rol');
        return;
    }

    const labelSpan = btnConfirmar?.querySelector?.('.btn-content');
    let textoOriginal = '';
    if (btnConfirmar) {
        btnConfirmar.disabled = true;
        if (labelSpan) {
            btnConfirmar.classList?.add('is-loading');
        } else {
            textoOriginal = btnConfirmar.innerHTML;
            btnConfirmar.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin mr-1.5"></i> Actualizando...';
        }
    }

    try {
        const ejecutar = version => usuariosService.cambiarRolUsuario(id, nuevoRol, version);
        const { error } = await ejecutar(target.updated_at);
        if (epoch !== getSesionEpoch()) return;
        if (error) {
            await informarCambioPendiente(error, ejecutar, 'rol');
            return;
        }

        cerrarModal('modal-cambiar-rol');
        mostrarNotificacion('exito', 'Rol Actualizado', `El rol del usuario ha sido cambiado a ${nuevoRol}.`);
        await cargarYRenderizarUsuarios();
    } catch (err) {
        if (epoch !== getSesionEpoch()) return;
        console.error('Error al cambiar rol:', err);
        mostrarNotificacion('peligro', 'Error Inesperado', 'No se pudo actualizar el rol.');
    } finally {
        if (btnConfirmar) {
            btnConfirmar.disabled = false;
            if (labelSpan) {
                btnConfirmar.classList?.remove('is-loading');
            } else {
                btnConfirmar.innerHTML = textoOriginal;
            }
        }
    }
}

export function abrirModalCambiarPassword(id, nombre, documento) {
    if (!tienePermiso('administrar_usuarios')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Solo administradores pueden restablecer contraseñas.');
        return;
    }

    const usuarioSesion = getUsuarioActual();
    const target = listaUsuariosGlobal.find(u => u.id === id);
    const checkJerarquia = puedeModificarUsuario(usuarioSesion, target);
    if (!checkJerarquia.permitido) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Acceso Denegado: No tienes permisos para modificar el rol de un administrador de mayor o igual jerarquía.');
        return;
    }

    const inputId = document.getElementById('cambiar-pwd-user-id');
    const nombreEl = document.getElementById('cambiar-pwd-user-nombre');
    const docEl = document.getElementById('cambiar-pwd-user-doc');
    const inputPwd = document.getElementById('cambiar-pwd-nueva');

    if (inputId) inputId.value = id;
    if (nombreEl) nombreEl.innerText = nombre;
    if (docEl) docEl.innerText = `Documento: ${documento}`;
    if (inputPwd) inputPwd.value = '';

    const modal = document.getElementById('modal-cambiar-password');
    if (modal) {
        limpiarErroresFormulario(modal);
        modal.classList.remove('hidden');
        registrarFocoAperturaModal('modal-cambiar-password');
    }
    if (inputPwd) inputPwd.focus?.();
}

export async function confirmarCambiarPassword() {
    const epoch = getSesionEpoch();
    if (!tienePermiso('administrar_usuarios')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Solo administradores pueden restablecer contraseñas.');
        return;
    }

    const modalPwd = document.getElementById('modal-cambiar-password');
    limpiarErroresFormulario(modalPwd);

    const inputId = document.getElementById('cambiar-pwd-user-id');
    const inputPwd = document.getElementById('cambiar-pwd-nueva');
    const btnConfirmar = document.getElementById('btn-confirmar-cambiar-pwd');

    const id = inputId ? inputId.value : '';
    const nuevaPassword = inputPwd ? String(inputPwd.value ?? '') : '';

    const errorPassword = validarNuevaPassword(nuevaPassword);
    if (errorPassword) {
        mostrarErrorCampo(inputPwd, errorPassword);
        mostrarNotificacion('alerta', 'Contraseña inválida', errorPassword);
        if (inputPwd) inputPwd.focus?.();
        return;
    }

    const usuarioSesion = getUsuarioActual();
    const target = listaUsuariosGlobal.find(u => u.id === id);
    const checkJerarquia = puedeModificarUsuario(usuarioSesion, target);
    if (!checkJerarquia.permitido) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Acceso Denegado: No tienes permisos para modificar el rol de un administrador de mayor o igual jerarquía.');
        cerrarModal('modal-cambiar-password');
        return;
    }

    const labelSpan = btnConfirmar?.querySelector?.('.btn-content');
    let textoOriginal = '';
    if (btnConfirmar) {
        btnConfirmar.disabled = true;
        if (labelSpan) {
            btnConfirmar.classList?.add('is-loading');
        } else {
            textoOriginal = btnConfirmar.innerHTML;
            btnConfirmar.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin mr-1.5"></i> Actualizando...';
        }
    }

    try {
        const { error } = await usuariosService.cambiarPasswordUsuario(id, nuevaPassword, target.updated_at);
        if (epoch !== getSesionEpoch()) return;
        if (error) {
            mostrarNotificacion('peligro', error.titulo || 'Error al actualizar', error.mensaje);
            return;
        }

        cerrarModal('modal-cambiar-password');
        mostrarNotificacion('exito', 'Contraseña Actualizada', 'La nueva contraseña ha sido establecida exitosamente.');
    } catch (err) {
        if (epoch !== getSesionEpoch()) return;
        console.error('Error al cambiar contraseña:', err);
        mostrarNotificacion('peligro', 'Error Inesperado', 'No se pudo actualizar la contraseña.');
    } finally {
        if (btnConfirmar) {
            btnConfirmar.disabled = false;
            if (labelSpan) {
                btnConfirmar.classList?.remove('is-loading');
            } else {
                btnConfirmar.innerHTML = textoOriginal;
            }
        }
    }
}

// Ofrecer un solo reintento explícito del mismo objetivo, nunca invertir
// el estado recién leído. El servidor revalida sesión, jerarquía y versión.
async function informarCambioPendiente(error, ejecutar, campo) {
    const epoch = getSesionEpoch();
    await cargarYRenderizarUsuarios();
    if (epoch !== getSesionEpoch()) return;
    if (!error.version) {
        mostrarNotificacion('peligro', error.titulo, error.mensaje);
        return;
    }
    // Dejar cerrar el diálogo anterior antes de reutilizar la confirmación.
    clearTimeout(avisoPendiente);
    avisoPendiente = setTimeout(() => mostrarNotificacion('peligro', error.titulo,
        error.mensaje + ' ¿Reintentar el mismo cambio de ' + campo + '?', async () => {
            const resultado = await ejecutar(error.version);
            if (epoch !== getSesionEpoch()) return;
            if (resultado.error) {
                mostrarNotificacion('peligro', resultado.error.titulo, resultado.error.mensaje);
            } else {
                mostrarNotificacion('exito', 'Cuenta sincronizada', 'Se confirmó el cambio de ' + campo + '.');
                if (campo === 'rol') cerrarModal('modal-cambiar-rol');
            }
            await cargarYRenderizarUsuarios();
        }), 0);
}

export function alternarEstadoUsuario(id, estaActivo, nombre) {
    const epoch = getSesionEpoch();
    if (!tienePermiso('administrar_usuarios')) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Solo administradores pueden cambiar el estado de usuarios.');
        return;
    }

    const usuarioSesion = getUsuarioActual();
    const target = listaUsuariosGlobal.find(u => u.id === id);
    const checkJerarquia = puedeModificarUsuario(usuarioSesion, target);
    if (!checkJerarquia.permitido) {
        mostrarNotificacion('peligro', 'Acceso Denegado', 'Acceso Denegado: No tienes permisos para modificar el rol de un administrador de mayor o igual jerarquía.');
        return;
    }

    const nuevoEstado = !estaActivo;
    const accion = nuevoEstado ? 'Activar' : 'Desactivar';
    const advertencia = nuevoEstado
        ? `¿Deseas reactivar el acceso de "${nombre}" al CRM?`
        : `¿Estás seguro de desactivar a "${nombre}"? El usuario no podrá iniciar sesión.`;

    mostrarNotificacion(
        nuevoEstado ? 'informacion' : 'peligro',
        `${accion} Usuario`,
        advertencia,
        async () => {
            try {
                const ejecutar = version => usuariosService.cambiarEstadoUsuario(id, nuevoEstado, version);
                const { error } = await ejecutar(target.updated_at);
                if (epoch !== getSesionEpoch()) return;
                if (error) {
                    await informarCambioPendiente(error, ejecutar, 'estado');
                    return;
                }

                mostrarNotificacion('exito', 'Estado Actualizado', `La cuenta de ${nombre} ha sido ${nuevoEstado ? 'activada' : 'desactivada'}.`);
                await cargarYRenderizarUsuarios();
            } catch (err) {
                if (epoch !== getSesionEpoch()) return;
                console.error('Error al cambiar estado de usuario:', err);
                mostrarNotificacion('peligro', 'Error Inesperado', 'No se pudo actualizar el estado del usuario.');
            }
        }
    );
}

export function togglePasswordVisibility() {
    toggleVisibilidadPasswordUsuario('input-password', 'icono-password');
}

export function toggleVisibilidadPasswordUsuario(inputId, iconId) {
    const input = document.getElementById(inputId);
    const icon = document.getElementById(iconId);
    if (!input || !icon) return;
    icon.closest?.('button')?.setAttribute('aria-pressed', String(input.type === 'password'));
    if (input.type === 'password') {
        input.type = 'text';
        icon.classList.remove('fa-eye');
        icon.classList.add('fa-eye-slash');
    } else {
        input.type = 'password';
        icon.classList.remove('fa-eye-slash');
        icon.classList.add('fa-eye');
    }
}
