import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { supabaseClient } from '../../src/services/supabase.js';
import {
    iniciarSesionConDocumento,
    cargarPerfilUsuario,
    cerrarSesion,
    getUsuarioActual,
    limpiarUsuarioActual,
    avanzarSesionEpoch
} from '../../src/services/auth.js';
import {
    programarTemporizadorResumen,
    limpiarDatosSesion
} from '../../src/controllers/session.js';

describe('Regresión de condiciones de carrera en autenticación y sesión', () => {
    beforeEach(() => {
        avanzarSesionEpoch();
        limpiarUsuarioActual();
    });

    afterEach(() => {
        vi.restoreAllMocks();
        avanzarSesionEpoch();
        limpiarUsuarioActual();
    });

    it('un intento #1 con timeout que resuelve tarde NO debe cerrar la sesión ni sobrescribir el reintento #2 exitoso', async () => {
        let resolverIntento1;
        let llamadasSignIn = 0;

        vi.spyOn(supabaseClient.auth, 'signInWithPassword').mockImplementation(({ email }) => {
            llamadasSignIn += 1;
            if (llamadasSignIn === 1) {
                return new Promise((resolve) => {
                    resolverIntento1 = resolve;
                });
            }
            return Promise.resolve({
                data: {
                    user: { id: 'admin-001', email },
                    session: { access_token: 'token-valido-2', user: { id: 'admin-001', email } }
                },
                error: null
            });
        });

        const signOutSpy = vi.spyOn(supabaseClient.auth, 'signOut').mockResolvedValue({ error: null });

        vi.spyOn(supabaseClient, 'from').mockImplementation(() => ({
            select: () => ({
                eq: () => ({
                    maybeSingle: async () => ({
                        data: {
                            id: 'admin-001',
                            documento: 'admin',
                            email: 'admin@fundacion.local',
                            nombre: 'Administrador',
                            rol: 'admin',
                            activo: true
                        },
                        error: null
                    })
                })
            })
        }));

        // Intento 1 vence por timeout (25 ms) mientras la promesa de red sigue colgada
        const p1 = iniciarSesionConDocumento('admin', 'claveSegura123', { authTimeoutMs: 25 });
        const res1 = await p1;
        expect(res1.exito).toBe(false);
        expect(res1.tipo).toBe('red');
        expect(getUsuarioActual()).toBeNull();

        // Reintento 2 inicia y tiene éxito
        const res2 = await iniciarSesionConDocumento('admin', 'claveSegura123', { authTimeoutMs: 1000 });
        expect(res2.exito).toBe(true);
        expect(getUsuarioActual()?.id).toBe('admin-001');

        // Ahora resuelve tardíamente el intento 1 con una sesión huérfana
        resolverIntento1({
            data: {
                user: { id: 'admin-001', email: 'admin@fundacion.local' },
                session: { access_token: 'token-obsoleto-1' }
            },
            error: null
        });
        await new Promise((r) => setTimeout(r, 20));

        // El intento 1 obsoleto NO debe haber llamado signOut() ni limpiado usuarioActual
        expect(signOutSpy).not.toHaveBeenCalled();
        expect(getUsuarioActual()?.id).toBe('admin-001');
    });

    it('un perfil tardío en cargarPerfilUsuario() fuera de orden no sobrescribe un perfil más reciente ni un logout', async () => {
        let resolverLento;
        let llamada = 0;

        vi.spyOn(supabaseClient, 'from').mockImplementation(() => ({
            select: () => ({
                eq: (_col, userId) => ({
                    maybeSingle: () => {
                        llamada += 1;
                        if (llamada === 1) {
                            return new Promise((resolve) => {
                                resolverLento = resolve;
                            });
                        }
                        return Promise.resolve({
                            data: {
                                id: userId,
                                documento: '1234567890',
                                email: 'operador@fundacion.local',
                                nombre: 'Operador Reciente',
                                rol: 'operador',
                                activo: true
                            },
                            error: null
                        });
                    }
                })
            })
        }));

        const pLento = cargarPerfilUsuario('admin-001');
        const resRapido = await cargarPerfilUsuario('operador-001');
        expect(resRapido?.id).toBe('operador-001');
        expect(getUsuarioActual()?.id).toBe('operador-001');

        // Respuesta tardía del perfil #1
        resolverLento({
            data: {
                id: 'admin-001',
                documento: 'admin',
                email: 'admin@fundacion.local',
                nombre: 'Admin Lento',
                rol: 'admin',
                activo: true
            },
            error: null
        });

        const resLento = await pLento;
        expect(resLento).toBeNull();
        expect(getUsuarioActual()?.id).toBe('operador-001');

        // Ahora probar que un logout invalida también una consulta de perfil en curso
        llamada = 0;
        const pAntesLogout = cargarPerfilUsuario('admin-001');
        await cerrarSesion();
        resolverLento({
            data: {
                id: 'admin-001',
                documento: 'admin',
                email: 'admin@fundacion.local',
                nombre: 'Admin Post Logout',
                rol: 'admin',
                activo: true
            },
            error: null
        });
        expect(await pAntesLogout).toBeNull();
        expect(getUsuarioActual()).toBeNull();
    });

    it('timeout en carga de perfil del intento #1 que resuelve tarde no revoca el reintento #2 válido', async () => {
        let resolverPerfil1;
        let perfilCall = 0;

        vi.spyOn(supabaseClient.auth, 'signInWithPassword').mockResolvedValue({
            data: {
                user: { id: 'operador-001', email: 'operador@fundacion.local' },
                session: { access_token: 'tok', user: { id: 'operador-001' } }
            },
            error: null
        });
        const signOutSpy = vi.spyOn(supabaseClient.auth, 'signOut').mockResolvedValue({ error: null });

        vi.spyOn(supabaseClient, 'from').mockImplementation(() => ({
            select: () => ({
                eq: () => ({
                    maybeSingle: () => {
                        perfilCall += 1;
                        if (perfilCall === 1) {
                            return new Promise((resolve) => {
                                resolverPerfil1 = resolve;
                            });
                        }
                        return Promise.resolve({
                            data: {
                                id: 'operador-001',
                                documento: '1234567890',
                                email: 'operador@fundacion.local',
                                nombre: 'Carlos Operador',
                                rol: 'operador',
                                activo: true
                            },
                            error: null
                        });
                    }
                })
            })
        }));

        const res1 = await iniciarSesionConDocumento('1234567890', 'clave123', { perfilTimeoutMs: 25 });
        expect(res1.exito).toBe(false);
        expect(res1.tipo).toBe('perfil');
        expect(signOutSpy).toHaveBeenCalledTimes(1);

        // Reintento 2 exitoso
        const res2 = await iniciarSesionConDocumento('1234567890', 'clave123', { perfilTimeoutMs: 1000 });
        expect(res2.exito).toBe(true);
        expect(getUsuarioActual()?.id).toBe('operador-001');

        // El perfil #1 resuelve tarde: no debe ejecutar otro signOut ni limpiar usuarioActual
        resolverPerfil1({
            data: {
                id: 'operador-001',
                documento: '1234567890',
                email: 'operador@fundacion.local',
                nombre: 'Carlos Operador',
                rol: 'operador',
                activo: true
            },
            error: null
        });
        await new Promise((r) => setTimeout(r, 20));

        expect(signOutSpy).toHaveBeenCalledTimes(1);
        expect(getUsuarioActual()?.id).toBe('operador-001');
    });

    it('cerrarSesion() concurrente durante login en curso anula el login y cancela el temporizador de resumen inicial', async () => {
        let resolverAuth;
        vi.spyOn(supabaseClient.auth, 'signInWithPassword').mockImplementation(
            () => new Promise((resolve) => { resolverAuth = resolve; })
        );
        vi.spyOn(supabaseClient.auth, 'signOut').mockResolvedValue({ error: null });

        const loginPendiente = iniciarSesionConDocumento('admin', 'claveSegura123');
        await cerrarSesion();

        resolverAuth({
            data: {
                user: { id: 'admin-001', email: 'admin@fundacion.local' },
                session: { access_token: 'tok-obsoleto' }
            },
            error: null
        });

        const res = await loginPendiente;
        expect(res.exito).toBe(false);
        expect(res.cancelada).toBe(true);
        expect(getUsuarioActual()).toBeNull();

        // El temporizador del modal resumen no debe dispararse tras limpiarDatosSesion()
        const resumenSpy = vi.fn();
        programarTemporizadorResumen(resumenSpy, 30);
        limpiarDatosSesion();
        await new Promise((r) => setTimeout(r, 50));
        expect(resumenSpy).not.toHaveBeenCalled();
    });
});
