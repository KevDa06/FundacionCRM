import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { supabaseClient } from '../../src/services/supabase.js';
import { iniciarVigilancia, verificarAcceso, detenerVigilancia, verificarSalida } from '../../src/services/vigilanciaSesion.js';
import { avanzarSesionEpoch, setUsuarioActual } from '../../src/services/auth.js';
import { cambiarEstadoRecordatorio } from '../../src/modules/retencion/recordatorios.js';
import * as recordatorios from '../../src/services/recordatoriosService.js';
import { store, limpiarEstadoSesion } from '../../src/state/store.js';

const usuario = { id: 'prueba', rol: 'admin', activo: true };
const respuesta = data => ({ data, status: 200, error: null });
let cambio, consulta, cubierta;

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', new EventTarget());
    cubierta = vi.fn();
    vi.stubGlobal('document', Object.assign(new EventTarget(), {
        hidden: false, body: { classList: { toggle: cubierta } }
    }));
    cambio = vi.fn();
    consulta = vi.fn().mockResolvedValue(respuesta('admin'));
    vi.spyOn(supabaseClient.auth, 'getSession').mockResolvedValue({ data: { session: { user: usuario } } });
    vi.spyOn(supabaseClient, 'rpc').mockImplementation(() => ({ abortSignal: consulta }));
});

afterEach(() => {
    detenerVigilancia();
    setUsuarioActual(null);
    limpiarEstadoSesion();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

it('conserva una sola vigilancia y detecta el corte en el primer intervalo, sin eventos locales', async () => {
    iniciarVigilancia(usuario, cambio);
    iniciarVigilancia(usuario, cambio);
    expect(vi.getTimerCount()).toBe(1);
    consulta.mockResolvedValue(respuesta(null));
    await vi.advanceTimersByTimeAsync(9999);
    expect(consulta).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(cambio).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ revocada: true }));
    expect(vi.getTimerCount()).toBe(0);
    globalThis.window.dispatchEvent(new Event('focus'));
    await vi.advanceTimersByTimeAsync(30000);
    expect(consulta).toHaveBeenCalledTimes(1);
});

it('agrupa foco y navegación, aborta al salir e ignora respuestas de la sesión anterior', async () => {
    const lenta = Promise.withResolvers();
    consulta.mockReturnValueOnce(lenta.promise);
    iniciarVigilancia(usuario, cambio);
    await vi.advanceTimersByTimeAsync(1600);
    const anterior = verificarAcceso();
    globalThis.window.dispatchEvent(new Event('focus'));
    expect(verificarAcceso()).toBe(anterior);
    await vi.advanceTimersByTimeAsync(1);
    expect(consulta).toHaveBeenCalledTimes(1);
    iniciarVigilancia(usuario, cambio);
    expect(consulta.mock.calls[0][0].aborted).toBe(true);
    lenta.resolve(respuesta(null));
    expect(await anterior).toBe(false);
    expect(cambio).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
});

it('una descarga espera una autorización posterior al clic aunque hubiese un sondeo en vuelo', async () => {
    const lenta = Promise.withResolvers();
    consulta.mockReturnValueOnce(lenta.promise).mockResolvedValueOnce(respuesta(null));
    iniciarVigilancia(usuario, cambio);
    globalThis.window.dispatchEvent(new Event('focus'));
    const salida = verificarSalida();
    lenta.resolve(respuesta('admin'));
    expect(await salida).toBe(false);
    expect(consulta).toHaveBeenCalledTimes(2);
    expect(cambio).toHaveBeenCalledOnce();
});

it('cubre la interfaz ante 503 y timeout, y la recupera sin cerrar una sesión válida', async () => {
    consulta.mockResolvedValueOnce({ status: 503, data: null, error: {} })
        .mockReturnValueOnce(new Promise(() => {}));
    iniciarVigilancia(usuario, cambio);
    await vi.advanceTimersByTimeAsync(10000);
    expect(cubierta).toHaveBeenLastCalledWith('verificando-acceso', true);
    await vi.advanceTimersByTimeAsync(14000);
    expect(consulta.mock.calls[1][0].aborted).toBe(true);
    await vi.advanceTimersByTimeAsync(6000);
    expect(cubierta).toHaveBeenLastCalledWith('verificando-acceso', false);
    expect(cambio).not.toHaveBeenCalled();
});

it('al volver de una pestaña suspendida exige el rol actual antes de mostrar datos', async () => {
    iniciarVigilancia(usuario, cambio);
    globalThis.document.hidden = true;
    globalThis.document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60000);
    expect(consulta).not.toHaveBeenCalled();
    expect(cubierta).toHaveBeenLastCalledWith('verificando-acceso', true);
    consulta.mockResolvedValue(respuesta('lector'));
    globalThis.document.hidden = false;
    globalThis.document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(1);
    expect(cambio).toHaveBeenCalledExactlyOnceWith({ rol: 'lector' });
    expect(vi.getTimerCount()).toBe(0);
});

it('un cambio de agenda tardío no vuelve a mostrar el nombre ni modifica la sesión siguiente', async () => {
    setUsuarioActual(usuario);
    const registro = { id: 'r1', donantes: { nombre: 'Sintético' } };
    store.globalRecordatorios = [registro];
    const lenta = Promise.withResolvers();
    vi.spyOn(recordatorios, 'actualizarEstadoRecordatorio').mockReturnValueOnce(lenta.promise);
    const operacion = cambiarEstadoRecordatorio('r1', 'Gestionado');
    avanzarSesionEpoch();
    limpiarEstadoSesion();
    setUsuarioActual({ ...usuario, id: 'otro' });
    lenta.resolve({ error: null });
    await operacion;
    expect(registro.estado_recordatorio).toBeUndefined();
    expect(store.notificacionesRecientes).toEqual([]);
    expect(store.globalRecordatorios).toEqual([]);
});
