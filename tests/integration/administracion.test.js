import { beforeAll, expect, it, vi } from 'vitest';
import { writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { client, clients, connect, denied, existing, ids, insert, login, ok, origin, publicKey } from './fixtures.js';

const endpoint = origin + '/functions/v1/gestion-usuarios';
beforeAll(connect);

async function send(actor, body) {
    const headers = { 'Content-Type': 'application/json', apikey: publicKey, Origin: 'http://localhost:3000' };
    if (actor) {
        const { session } = await ok(actor.auth.getSession());
        headers.Authorization = 'Bearer ' + session.access_token;
    }
    const response = await fetch(endpoint, { method: 'POST', headers, body: JSON.stringify(body) });
    return response;
}

async function request(actor, body, status) {
    const response = await send(actor, body);
    expect(response.status, body.accion).toBe(status);
    expect(response.headers.get('access-control-allow-origin')).toBe('http://localhost:3000');
    const result = await response.json();
    if (status === 200) expect(result.success).toBe(true);
    else {
        expect(typeof result.error).toBe('string');
        expect(result.success).toBe(false);
        expect(result.incidencia).toMatch(/^[a-f0-9-]{36}$/);
        expect(Object.keys(result).every(key => ['success', 'codigo', 'error', 'incidencia', 'version'].includes(key))).toBe(true);
        expect(result.error).not.toMatch(/Fixture|@|SQL|GoTrue|stack|token|service_role/i);
    }
    return result;
}

function account(documento, rol = 'lector') {
    return { accion: 'crear', nombre: 'Fixture Edge', documento, rol,
        email: documento + '@crm.example.org', password: randomUUID() };
}

it('aplica CORS y exige autenticación, perfil activo y permiso administrativo', async () => {
    const options = value => fetch(endpoint, { method: 'OPTIONS', headers: { Origin: value } });
    expect((await options('http://localhost:3000')).status).toBe(200);
    const extra = await options('https://adicional.invalid');
    expect(extra.headers.get('access-control-allow-origin')).toBe('https://adicional.invalid');
    const production = 'https://fundacioncrm.vercel.app';
    const preflight = await options(production);
    expect(preflight.status).toBe(200);
    expect(preflight.headers.get('access-control-allow-origin')).toBe(production);
    const post = value => fetch(endpoint, { method: 'POST', headers: { Origin: value } });
    const unauthorized = await post(production);
    expect(unauthorized.status).toBe(401);
    expect(unauthorized.headers.get('access-control-allow-origin')).toBe(production);
    for (const origin of [production + '.invalid', 'null', '*']) {
        const response = await post(origin);
        expect(response.status).toBe(403);
        expect(response.headers.has('access-control-allow-origin')).toBe(false);
    }
    const blocked = await options('https://fixture.invalid');
    expect(blocked.status).toBe(403);
    expect(blocked.headers.has('access-control-allow-origin')).toBe(false);
    await request(null, account('anónimo'), 401);
    for (const role of ['lector', 'operador', 'inactivo']) await request(clients[role], account(role), 403);
    await request(clients.admin, { ...account('inv'), nombre: '' }, 400);
});

it('protege desarrollador y la jerarquía de administradores', async () => {
    const entry = account('crmsecond', 'admin');
    await request(clients.desarrollador, entry, 200);
    const { session } = await login('admin', entry.email, entry.password);
    for (const userId of [ids.admin, ids.desarrollador]) {
        await request(session, { accion: 'cambiar_estado', userId, activo: false }, 403);
        await request(session, { accion: 'cambiar_rol', userId, nuevoRol: 'lector' }, 403);
    }
});

it('Edge y RPC rechazan contraseñas cortas o truncables sin modificar la cuenta', async () => {
    const admin = clients.admin;
    const entry = account('crmlongitud');
    for (const password of ['123456😀', 'á'.repeat(37)]) {
        await request(admin, { ...entry, password }, 400);
        const alta = await admin.rpc('admin_crear_usuario', {
            p_nombre: entry.nombre, p_documento: entry.documento, p_password: password, p_rol: 'lector'
        });
        expect(alta.error?.message).toMatch(/8 caracteres/);
    }
    const { id } = await request(admin, entry, 200);
    for (const password of ['123456😀', 'á'.repeat(37)]) {
        await request(admin, { accion: 'cambiar_password', userId: id, nuevaPassword: password }, 400);
        const cambio = await admin.rpc('admin_cambiar_password', { p_user_id: id, p_nueva_password: password });
        expect(cambio.error?.message).toMatch(/8 caracteres/);
    }
    expect((await login('lector', entry.email, entry.password)).id).toBe(id);
    const exacta = ' abcdef ';
    await request(admin, { accion: 'cambiar_password', userId: id, nuevaPassword: exacta }, 200);
    expect((await login('lector', entry.email, exacta)).id).toBe(id);
});

it('sincroniza alta, rol, estado y cambio de contraseña con Auth y profiles', async () => {
    const admin = clients.admin;
    const entry = account('crmthird');
    const { id } = await request(admin, entry, 200);
    await request(admin, { ...entry, email: 'otro@crm.example.org' }, 409);
    const { session, id: authId } = await login('lector', entry.email, entry.password);
    expect(authId).toBe(id);
    const profile = () => ok(admin.from('profiles').select('rol,activo').eq('id', id).single());
    expect(await profile()).toEqual({ rol: 'lector', activo: true });
    await request(admin, { accion: 'cambiar_rol', userId: id, nuevoRol: 'operador' }, 200);
    expect(await ok(session.rpc('current_user_role'))).toBe('operador');
    const row = await insert('donantes', { nombre: 'Fixture sesión' }, session);
    const saved = (await ok(session.auth.getSession())).session;
    await request(admin, { accion: 'cambiar_estado', userId: id, activo: false }, 200);
    expect((await profile()).activo).toBe(false);
    await existing('donantes', row.id);
    expect(saved.expires_at).toBeGreaterThan(Date.now() / 1000);
    await denied(session.from('donantes').select('id').eq('id', row.id), true);
    const refresh = await session.auth.refreshSession();
    expect(refresh.error?.status).toBeGreaterThanOrEqual(400);
    expect(refresh.error?.status).toBeLessThan(500);
    const blocked = await client().auth.signInWithPassword({ email: entry.email, password: entry.password });
    expect(blocked.error?.code).toBe('user_banned');
    await request(admin, { accion: 'cambiar_estado', userId: id, activo: true }, 200);
    const password = randomUUID();
    await request(admin, { accion: 'cambiar_password', userId: id, nuevaPassword: password }, 200);
    const old = await client().auth.signInWithPassword({ email: entry.email, password: entry.password });
    expect(old.error?.code).toBe('invalid_credentials');
    const restored = await login('operador', entry.email, password);
    expect(restored.id).toBe(id);
    await existing('donantes', row.id, restored.session);
    await ok(admin.from('donantes').delete().eq('id', row.id).select().single());
});

it('exige autorización en las RPC administrativas', async () => {
    const operations = [
        ['admin_crear_usuario', { p_nombre: 'Fixture SQL', p_documento: 'crmtemporal', p_password: randomUUID(), p_rol: 'lector' }],
        ['admin_cambiar_estado', { p_user_id: ids.lector, p_activo: false }],
        ['admin_cambiar_rol', { p_user_id: ids.lector, p_nuevo_rol: 'operador' }],
        ['admin_cambiar_password', { p_user_id: ids.lector, p_nueva_password: randomUUID() }]
    ];
    for (const [name, params] of operations) {
        await denied(clients.anon.rpc(name, params));
        for (const role of ['operador', 'lector', 'inactivo']) {
            const result = await clients[role].rpc(name, params);
            expect(result.error?.code).toBe('P0001');
            expect(result.error?.message).toMatch(/Acceso denegado/);
        }
    }
});

it('ejecuta las cuatro RPC administrativas con un perfil sintético nuevo', async () => {
    const rpc = (name, args) => ok(clients.admin.rpc(name, args));
    const { id } = await rpc('admin_crear_usuario', {
        p_nombre: 'Fixture RPC', p_documento: 'crmrpc', p_password: randomUUID(), p_rol: 'lector'
    });
    await existing('profiles', id);
    await rpc('admin_cambiar_rol', { p_user_id: id, p_nuevo_rol: 'operador' });
    await rpc('admin_cambiar_password', { p_user_id: id, p_nueva_password: randomUUID() });
    await rpc('admin_cambiar_estado', { p_user_id: id, p_activo: false });
    expect(await ok(clients.admin.from('profiles').select('rol,activo').eq('id', id).single()))
        .toEqual({ rol: 'operador', activo: false });
});

for (const action of ['cambiar_rol', 'cambiar_estado']) {
    it(action + ' comunica el fallo si Auth interrumpe la sincronización', async () => {
        const changingRole = action === 'cambiar_rol';
        const entry = account(changingRole ? 'crmfaultrole' : 'crmfaultstate');
        const { id } = await request(clients.admin, entry, 200);
        const signal = join(process.env.CRM_FAULT_DIR, 'PUT');
        const change = changingRole ? { nuevoRol: 'operador' } : { activo: false };
        expect((await fetch(origin + '/fault-status')).status).toBe(204);
        writeFileSync(signal, '', { flag: 'wx' });
        let response;
        try {
            expect((await fetch(origin + '/fault-status')).status).toBe(503);
            response = await send(clients.admin, { accion: action, userId: id, ...change });
        } finally {
            unlinkSync(signal);
        }
        const { session } = await login('lector', entry.email, entry.password);
        const authRole = (await ok(session.auth.getUser())).user.app_metadata.rol;
        const profile = await ok(clients.admin.from('profiles').select('rol,activo').eq('id', id).single());
        const effective = await ok(session.rpc('current_user_role'));
        const result = await response.json();
        const success = result.success === true;
        console.log('Sincronización interrumpida', { action, http: response.status, success, authRole, profile, effective });
        expect(authRole).toBe('lector');
        expect(success).toBe(false);
        expect(response.ok).toBe(false);
        expect(response.status).toBe(503);
        expect(result.codigo).toBe(changingRole ? 'TEMPORAL' : 'PARCIAL');
        expect(profile).toEqual({ rol: 'lector', activo: changingRole });
        expect(effective).toBe(changingRole ? 'lector' : null);
        const retry = { accion: action, userId: id, ...change, version: result.version };
        await request(clients.lector, retry, 403);
        const complete = await request(clients.admin, retry, 200);
        expect((await request(clients.admin, { ...retry, version: complete.version }, 200)).version).toBe(complete.version);
        if (changingRole) {
            expect(await ok(session.rpc('current_user_role'))).toBe('operador');
            expect((await ok(session.auth.getUser())).user.app_metadata.rol).toBe('operador');
        } else {
            await expectBanned(entry);
        }
    });
}

it('la jerarquía SQL exige un solicitante activo para administrar perfiles', async () => {
    const permiso = actor => ok(actor.rpc('puede_modificar_perfil_admin', { target_id: ids.lector }));
    expect(await permiso(clients.admin)).toBe(true);
    expect(await permiso(clients.operador)).toBe(false);
    expect(await permiso(clients.inactivo)).toBe(false);
});

const role = (userId, nuevoRol) => ({ accion: 'cambiar_rol', userId, nuevoRol });
const state = (userId, activo) => ({ accion: 'cambiar_estado', userId, activo });
const profile = id => ok(clients.admin.from('profiles').select('rol,activo,updated_at').eq('id', id).single());
const effective = actor => ok(actor.rpc('current_user_role'));
const metadata = async actor => (await ok(actor.auth.getUser())).user.app_metadata.rol;

async function expectBanned({ email, password }) {
    const result = await client().auth.signInWithPassword({ email, password });
    expect(result.error?.code).toBe('user_banned');
}

async function setup(name, rol = 'lector') {
    const entry = account(name, rol);
    const { id } = await request(clients.admin, entry, 200);
    const access = () => login(rol, entry.email, entry.password);
    const { session, id: confirmed } = await access();
    expect(confirmed).toBe(id);
    expect(await metadata(session)).toBe(rol);
    expect(await effective(session)).toBe(rol);
    return { entry, id, session, access };
}

async function interrupt(method, operation) {
    const signal = join(process.env.CRM_FAULT_DIR, method);
    const status = async () => (await fetch(origin + '/fault-status')).status;
    expect(await status()).toBe(204);
    writeFileSync(signal, '', { flag: 'wx' });
    try {
        expect(await status()).toBe(503);
        return await operation();
    } finally {
        unlinkSync(signal);
        expect(await status()).toBe(204);
    }
}

it('mantiene la reducción ante fallo de Auth y concilia sin restaurar el permiso anterior', async () => {
    const { id, session } = await setup('crmreduce', 'operador');
    const change = role(id, 'lector');
    const result = await interrupt('PUT', () => request(clients.admin, change, 503));
    expect(result.codigo).toBe('PARCIAL');
    expect(await metadata(session)).toBe('operador');
    expect(await effective(session)).toBe('lector');
    await denied(session.from('donantes').insert({ nombre: 'Fixture denegado' }).select('id'));
    const retry = { ...change, version: result.version };
    await request(clients.inactivo, retry, 403);
    await request(clients.admin, retry, 200);
    expect(await metadata(session)).toBe('lector');
    expect(await effective(session)).toBe('lector');
    expect((await profile(id)).updated_at).toBe(result.version);
    // Repetir un objetivo ya alcanzado no necesita escribir en ninguno de los servicios.
    await interrupt('PUT', () => request(clients.admin, retry, 200));
    await interrupt('PATCH', () => request(clients.admin, retry, 200));
});

it('un PATCH fallido al ascender nunca concede el rol operativo del nuevo JWT', async () => {
    const { id, access } = await setup('crmup');
    const before = await profile(id);
    const change = role(id, 'admin');
    const result = await interrupt('PATCH', () => request(clients.admin, change, 503));
    expect(result.codigo).toBe('PARCIAL');
    expect(await profile(id)).toEqual(before);
    const { session } = await access();
    expect(await metadata(session)).toBe('admin');
    expect(await effective(session)).toBe('lector');
    expect(await ok(session.rpc('is_admin'))).toBe(false);
    await request(session, change, 403);
    await request(clients.admin, { ...change, version: result.version }, 200);
    expect(await effective(session)).toBe('admin');
    expect(await ok(session.rpc('is_admin'))).toBe(true);
});

it('si falla el primer PATCH comunica que no se pudo desactivar y conserva ambos estados', async () => {
    const { id, session } = await setup('crmpatchfirst');
    const before = await profile(id);
    const result = await interrupt('PATCH', () => request(clients.admin, state(id, false), 503));
    expect(result.codigo).toBe('TEMPORAL');
    expect(await profile(id)).toEqual(before);
    expect(await effective(session)).toBe('lector');
    await request(clients.admin, state(id, false), 200);
    expect(await effective(session)).toBeNull();
});

it('activar requiere Auth y perfil, incluso al reintentar después de dos interrupciones distintas', async () => {
    const { id, session, access, entry } = await setup('crmactivate');
    await request(clients.admin, state(id, false), 200);
    const change = state(id, true);
    const first = await interrupt('PUT', () => request(clients.admin, change, 503));
    expect(first.codigo).toBe('TEMPORAL');
    await expectBanned(entry);
    expect(await effective(session)).toBeNull();
    const second = await interrupt('PATCH', () => request(clients.admin, change, 503));
    expect(second.codigo).toBe('PARCIAL');
    const fresh = await access();
    expect(await effective(fresh.session)).toBeNull();
    expect((await profile(id)).activo).toBe(false);
    await request(clients.operador, { ...change, version: second.version }, 403);
    const complete = await request(clients.admin, { ...change, version: second.version }, 200);
    expect(await effective(fresh.session)).toBeNull();
    expect(await effective((await access()).session)).toBe('lector');
    expect((await request(clients.admin, change, 200)).version).toBe(complete.version);
});

it('rechaza intenciones concurrentes incompatibles y un reintento obsoleto', async () => {
    const { id, session } = await setup('crmrace');
    const version = (await profile(id)).updated_at;
    const choices = ['operador', 'admin'].map(rol => ({ ...role(id, rol), version }));
    const results = await Promise.all(choices.map(body => send(clients.admin, body)));
    expect(results.map(r => r.status).sort()).toEqual([200, 409]);
    const winner = results.findIndex(r => r.ok);
    const confirmed = await results[winner].json();
    expect(confirmed.nuevoRol).toBe(choices[winner].nuevoRol);
    expect(await metadata(session)).toBe(confirmed.nuevoRol);
    expect(await effective(session)).toBe(confirmed.nuevoRol);
    await request(clients.admin, choices[1 - winner], 409);
    await request(clients.admin, role(id, 'lector'), 200);
    await request(clients.admin, { ...choices[winner], version: confirmed.version }, 409);
    expect(await effective(session)).toBe('lector');
    expect(await metadata(session)).toBe('lector');
});

it('dos dispositivos pierden acceso con JWT vigentes y se comprueba la renovación tras reactivar', async () => {
    const { id, session, access, entry } = await setup('crmdevices', 'operador');
    const second = (await access()).session;
    const row = await insert('donantes', { nombre: 'Fixture dos dispositivos' }, session);
    try {
        await existing('donantes', row.id, second);
        const tokens = await Promise.all([session, second].map(async actor => (await ok(actor.auth.getSession())).session));
        expect(tokens[0].access_token === tokens[1].access_token).toBe(false);
        const change = state(id, false);
        const result = await interrupt('PUT', () => request(clients.admin, change, 503));
        expect(result.codigo).toBe('PARCIAL');
        for (const actor of [session, second]) {
            expect(await effective(actor)).toBeNull();
            await denied(actor.from('donantes').select('id').eq('id', row.id), true);
            await denied(actor.from('donantes').update({ nota: 'Fixture' }).eq('id', row.id).select('id'), true);
        }
        await existing('donantes', row.id);
        await request(clients.admin, { ...change, version: result.version }, 200);
        await expectBanned(entry);
        for (const actor of [session, second]) expect(await effective(actor)).toBeNull();
        const refresh = await session.auth.refreshSession();
        expect(refresh.error?.status).toBeGreaterThanOrEqual(400);
        expect(refresh.error?.status).toBeLessThan(500);
        await request(clients.admin, state(id, true), 200);
        expect(tokens[1].expires_at).toBeGreaterThan(Date.now() / 1000);
        expect(await effective(second)).toBeNull();
        await denied(second.from('donantes').select('id').eq('id', row.id), true);
        const resumed = await second.auth.refreshSession();
        console.log('Renovación después de reactivar', resumed.error?.code ?? 'permitida');
        // GoTrue 2.177.0 permite renovar la sesión que no se usó durante el bloqueo.
        // La desactivación administrativa no equivale al cierre global.
        expect(resumed.error).toBeNull();
        expect(resumed.data.session?.user.id).toBe(id);
        expect(resumed.data.session.refresh_token === tokens[1].refresh_token).toBe(false);
        expect(await effective(second)).toBeNull();
        await denied(second.from('donantes').select('id').eq('id', row.id), true);
        await existing('donantes', row.id, (await access()).session);
    } finally {
        await ok(clients.admin.from('donantes').delete().eq('id', row.id).select('id').single());
    }
});

it('el cierre global del propio usuario invalida la renovación en otro dispositivo, y el CRM rechaza el JWT de esa sesión', async () => {
    const { session, access } = await setup('crmglobal');
    const second = (await access()).session;
    expect((await session.auth.signOut({ scope: 'global' })).error).toBeNull();
    expect(await effective(second)).toBeNull();
    const refresh = await second.auth.refreshSession();
    expect(refresh.error?.status).toBeGreaterThanOrEqual(400);
    expect(refresh.error?.status).toBeLessThan(500);
});

it('distingue errores públicos sin devolver entradas ni mensajes internos del proveedor', async () => {
    const { id, entry } = await setup('crmsanitized');
    const bad = await request(clients.admin, { accion: 'Fixture-privado' }, 400);
    expect(bad.codigo).toBe('INVALIDA');
    await request(clients.admin, state(id, 'false'), 400);
    await request(clients.admin, role(id, 'desarrollador'), 400);
    expect((await request(clients.admin, role(randomUUID(), 'lector'), 404)).codigo).toBe('AUSENTE');
    expect((await request(clients.admin, entry, 409)).codigo).toBe('DUPLICADA');
    const password = { accion: 'cambiar_password', userId: id, nuevaPassword: randomUUID() };
    const result = await interrupt('PUT', () => request(clients.admin, password, 503));
    expect(result.codigo).toBe('TEMPORAL');
    expect(JSON.stringify(result).includes(password.nuevaPassword)).toBe(false);
    await request(clients.admin, { ...password, userId: ids.desarrollador }, 403);
    await request(clients.admin, { ...password, userId: ids.admin }, 403);
});

it('compensa un alta bloqueada si falla la preparación del perfil y permite volver a crearla', async () => {
    const entry = account('crmrollback');
    const result = await interrupt('PATCH', () => request(clients.admin, entry, 503));
    expect(result.codigo).toBe('TEMPORAL');
    expect(await ok(clients.admin.from('profiles').select('id').eq('documento', entry.documento))).toEqual([]);
    await request(clients.admin, entry, 200);
});

it('las RPC de rol y estado modifican también Auth para una cuenta creada por Edge', async () => {
    const { id, entry, session, access } = await setup('crmrpccheck');
    const rpc = async (fn, values) => {
        const result = await ok(clients.admin.rpc(fn, { p_user_id: id, ...values }));
        expect(result.success).toBe(true);
        expect(result.id).toBe(id);
    };
    await rpc('admin_cambiar_rol', { p_nuevo_rol: 'operador' });
    expect(await metadata(session)).toBe('operador');
    expect(await effective(session)).toBe('operador');
    await rpc('admin_cambiar_estado', { p_activo: false });
    expect(await effective(session)).toBeNull();
    await expectBanned(entry);
    await rpc('admin_cambiar_estado', { p_activo: true });
    expect(await effective((await access()).session)).toBe('operador');
});

it('el servicio de la interfaz interpreta el HTTP no exitoso y completa el mismo objetivo con su versión', async () => {
    // El guard ya autenticó este origen temporal. Usar el cliente real de la aplicación.
    vi.stubEnv('VITE_SUPABASE_URL', origin);
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', publicKey);
    try {
        const { isMockActive, supabaseClient, SUPABASE_URL } = await import('../../src/services/supabase.js');
        expect(isMockActive).toBe(false);
        expect(SUPABASE_URL).toBe(origin);
        const { setUsuarioActual, permiteDescargarInforme } = await import('../../src/services/auth.js');
        const service = await import('../../src/services/usuariosService.js');
        await ok(supabaseClient.auth.signInWithPassword({
            email: process.env.TEST_ADMIN_EMAIL, password: process.env.TEST_ADMIN_PASSWORD
        }));
        setUsuarioActual(await ok(clients.admin.from('profiles').select('id,rol,activo,created_at')
            .eq('id', ids.admin).single()));
        expect(await permiteDescargarInforme()).toBe(true);
        const entry = account('crmfrontend');
        const { data, error } = await service.crearUsuario(entry);
        expect(error).toBeNull();
        expect((await service.crearUsuario(entry)).error.codigo).toBe('DUPLICADA');
        const { id } = data;
        const change = version => service.cambiarEstadoUsuario(id, false, version);
        const initial = await profile(id);
        const result = await interrupt('PUT', () => change(initial.updated_at));
        expect(result.data).toBeNull();
        expect(result.error.codigo).toBe('PARCIAL');
        expect(result.error.mensaje).toMatch(/pendiente/);
        expect(result.error.mensaje).not.toMatch(/Fixture|GoTrue|non-2xx/);
        expect(result.error.version).toBe((await profile(id)).updated_at);
        expect((await change(initial.updated_at)).error.codigo).toBe('CONFLICTO');
        expect((await change(result.error.version)).data?.success).toBe(true);
        await expectBanned(entry);
        await supabaseClient.auth.signOut({ scope: 'local' });
        const exporter = await setup('crmexport', 'operador');
        await ok(supabaseClient.auth.signInWithPassword({
            email: exporter.entry.email, password: exporter.entry.password
        }));
        setUsuarioActual({ id: exporter.id, rol: 'operador', activo: true });
        expect(await permiteDescargarInforme()).toBe(true);
        await request(clients.admin, role(exporter.id, 'lector'), 200);
        // El estado local aún dice operador. La decisión del servidor prevalece.
        expect(await permiteDescargarInforme()).toBe(false);
        await supabaseClient.auth.signOut({ scope: 'local' });
        setUsuarioActual(null);
    } finally {
        vi.unstubAllEnvs();
    }
});

it('UPDATE y DELETE de perfiles requieren actor activo, perfil existente y jerarquía válida', async () => {
    const { id, session } = await setup('crmperfilobjetivo');
    const missing = await setup('crmsinperfil');
    await ok(clients.admin.from('profiles').delete().eq('id', missing.id).select('id').single());
    expect((await ok(missing.session.auth.getUser())).user.id).toBe(missing.id);
    expect(await effective(missing.session)).toBeNull();
    const read = () => profile(id);
    const original = await read();
    for (const actor of [clients.inactivo, missing.session, clients.lector, clients.operador, session]) {
        expect(await ok(actor.rpc('puede_modificar_perfil_admin', { target_id: id }))).toBe(false);
        await denied(actor.from('profiles').update({ rol: 'operador' }).eq('id', id).select('id'), true);
        await denied(actor.from('profiles').delete().eq('id', id).select('id'), true);
        expect(await read()).toEqual(original);
    }
    const changed = await ok(clients.admin.from('profiles').update({ rol: 'operador' }).eq('id', id).select('rol').single());
    expect(changed.rol).toBe('operador');
    expect(await effective(session)).toBe('operador');
    const deleted = await ok(clients.admin.from('profiles').delete().eq('id', id).select('id').single());
    expect(deleted.id).toBe(id);
    expect(await effective(session)).toBeNull();
    for (const target of [ids.desarrollador, ids.admin]) {
        expect(await ok(clients.admin.rpc('puede_modificar_perfil_admin', { target_id: target }))).toBe(false);
    }
});

it('la consulta de identidad respeta RLS y la reserva solo admite al servicio administrativo', async () => {
    const identity = actor => ok(actor.rpc('obtener_login_info', { p_documento: 'crmlector' }));
    expect((await identity(clients.admin)).encontrado).toBe(true);
    expect((await identity(clients.lector)).encontrado).toBe(true);
    for (const actor of [clients.operador, clients.inactivo]) {
        expect(await identity(actor)).toEqual({ encontrado: false });
    }
    for (const actor of [clients.anon, clients.operador, clients.admin]) {
        await denied(actor.rpc('reserva_gestion_crm', { objetivo: ids.lector, solicitud: randomUUID(), liberar: false }));
    }
});

it('tras una reactivación las sesiones administrativas anteriores no recuperan acceso por RPC, tabla ni Edge', async () => {
    const { id, session, access } = await setup('crmadminrevocado', 'admin');
    const actor = clients.admin;
    const target = await setup('crmadminobjetivo');
    await request(session, role(target.id, 'lector'), 200);
    await request(actor, state(id, false), 200);
    await request(actor, state(id, true), 200);
    expect(await effective(session)).toBeNull();
    expect(await ok(session.rpc('is_admin'))).toBe(false);
    await denied(session.from('profiles').select('id').eq('id', id), true);
    await request(session, role(target.id, 'lector'), 403);
    const next = (await access()).session;
    expect(await ok(next.rpc('is_admin'))).toBe(true);
    await request(next, role(target.id, 'lector'), 200);
    const logs = await ok(actor.from('auditoria_operaciones').select('datos_nuevos,datos_anteriores')
        .eq('tabla', 'profiles').eq('usuario_id', ids.admin).eq('registro_id', id));
    expect(logs.map(row => row.datos_nuevos.activo)).toEqual(expect.arrayContaining([false, true]));
    for (const row of logs) {
        for (const values of Object.values(row)) expect(Object.keys(values).sort()).toEqual(['activo', 'rol']);
    }
});
