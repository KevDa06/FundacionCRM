import assert from 'node:assert/strict';
import { randomBytes, createHmac } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, readFileSync, readdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createClient } from '@supabase/supabase-js';

const directory = import.meta.dirname;
const work = mkdtempSync(join(tmpdir(), 'crm-rls-'));
const bundleDir = join(work, 'bundle');
mkdirSync(bundleDir);
const faultDir = join(work, 'faults');
mkdirSync(faultDir);
chmodSync(faultDir, 0o755);
const random = () => randomBytes(32).toString('hex');
const secret = random();
const instance = random();
const base = { PATH: process.env.PATH, HOME: work, CI: 'true' };
const docker = ['--host=unix:///var/run/docker.sock', 'compose', '--env-file', '/dev/null',
    '-f', join(directory, 'compose.yml'), '-p', 'crmtest' + instance.slice(0, 12)];

function key(role) {
    const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
    const body = encode({ alg: 'HS256', typ: 'JWT' }) + '.' +
        encode({ role, exp: Math.floor(Date.now() / 1000) + 3600, iss: 'supabase' });
    return body + '.' + createHmac('sha256', secret).update(body).digest('base64url');
}

const anonymous = key('anon');
const service = key('service_role');
const env = {
    ...base,
    EDGE_IMAGE: process.env.CRM_COMPACT_EDGE === '1' ? 'crm-edge-local:v1.69.15' : '',
    DB_PASSWORD: random(), JWT_SECRET: secret, INSTANCE_ID: instance,
    FAULT_DIR: faultDir, BUNDLE_DIR: bundleDir, LOCAL_SERVICE: service, LOCAL_ANON: anonymous
};

function compose(args, input, maxBuffer = 1024 * 1024) {
    const result = spawnSync('docker', [...docker, ...args], { input, encoding: 'utf8', env, maxBuffer });
    if (result.status !== 0) {
        // Las trazas del motor pueden incluir parámetros de conexión o SQL.
        if (result.error) throw result.error;
        const message = result.stderr.match(/ERROR:\s+[^\n]+|no space left on device|port is already allocated/)?.[0];
        throw new Error('Compose ' + args[0] + ' falló. ' + (message || 'Revisar el estado local.'));
    }
    return result.stdout.trim();
}

function sql(input) {
    return compose(['exec', '-T', 'db', 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres'],
        '\\getenv password POSTGRES_PASSWORD\n' + input);
}

async function ready(url, expected, method = 'GET') {
    for (let i = 0; i < 60; i++) {
        const res = await fetch(url, { method, redirect: 'error', signal: AbortSignal.timeout(2000) }).catch(() => null);
        if (res?.ok && (!expected || await res.text() === expected)) return;
        await delay(500);
    }
    throw new Error('Servicio local sin respuesta: ' + new URL(url).pathname);
}

async function run() {
    // Solo el empaquetado descarga dependencias. El proceso de pruebas no hereda proxies.
    const buildEnv = {
        ...base, DENO_DIR: process.env.DENO_DIR || join(work, 'cache'), DENO_TLS_CA_STORE: 'system',
        HTTP_PROXY: process.env.HTTP_PROXY, HTTPS_PROXY: process.env.HTTPS_PROXY, NO_PROXY: process.env.NO_PROXY
    };
    const bundle = spawnSync('deno', ['bundle', '--frozen', '--lock=' + join(directory, 'deno.lock'),
        '--platform', 'deno', 'supabase/functions/gestion-usuarios/index.ts', '-o', join(bundleDir, 'index.js')],
        { env: buildEnv, timeout: 180000 });
    if (bundle.error) throw bundle.error;
    if (bundle.status !== 0) throw new Error('Falló deno bundle. Verificar versiones, conectividad y lockfile de integración.');
    compose(['up', '-d', '--wait', 'db']);
    assert.equal(sql("SELECT count(*) FROM pg_tables WHERE schemaname='public';"), '0');
    sql(readFileSync(join(directory, 'platform.sql'), 'utf8'));
    compose(['up', '-d', 'auth', 'gateway']);
    const host = compose(['port', 'gateway', '8080']);
    if (!/^127\.0\.0\.1:\d+$/.test(host)) throw new Error('Puerto no local');
    const origin = 'http://' + host;
    await ready(origin + '/instance', instance);
    await ready(origin + '/auth/v1/health');
    console.log('Auth listo. PostgreSQL', sql('show server_version;'));
    sql(readFileSync(join(directory, 'claims.sql'), 'utf8'));
    const path = 'supabase/migrations';
    const migrations = readdirSync(path).filter(name => name.endsWith('.sql')).sort();
    if (migrations.length !== 11) throw new Error('Revisar inventario de migraciones');
    for (const name of migrations) {
        sql(readFileSync(join(path, name), 'utf8'));
        console.log('Migración aplicada', name);
    }
    const [schema, functions] = sql(readFileSync(join(directory, 'catalog.sql'), 'utf8'))
        .split('\n').map(line => JSON.parse(line));
    console.log('Catálogo', schema);
    assert.deepEqual(schema, {
        pgcrypto: '1.3',
        rls: ['auditoria_operaciones', 'destinaciones', 'donaciones', 'donantes', 'profiles', 'recordatorios_donacion'],
        indices: 32, constraints: 30, triggers: 9, policies: 21, functions: 27, grants: 22
    });
    console.table(functions.map(fn => ({ ...fn, path: fn.path?.join(',') })));
    for (const fn of functions.filter(fn => fn.definer)) {
        assert.equal(fn.public, false, fn.name);
        assert.equal(fn.anon, false, fn.name);
        assert.ok(fn.path?.some(value => value.startsWith('search_path=')), fn.name);
    }

    compose(['up', '-d', 'rest']);
    await ready(origin + '/rest/v1/');
    const localFetch = (url, init) => {
        if (new URL(url).origin !== origin) throw new Error('Destino de preparación no local');
        return fetch(url, { ...init, redirect: 'error' });
    };
    const client = createClient(origin, service, { global: { fetch: localFetch }, auth: { persistSession: false, autoRefreshToken: false } });
    const vars = { ...base, TEST_SUPABASE_URL: origin, TEST_SUPABASE_ANON_KEY: anonymous, CRM_INSTANCE: instance, CRM_FAULT_DIR: faultDir };
    for (const role of ['admin', 'lector', 'operador', 'desarrollador', 'inactivo']) {
        const email = role + '@crm.example.org';
        const password = random();
        const { data, error } = await client.auth.admin.createUser({
            email, password, email_confirm: true, user_metadata: { nombre: 'Fixture ' + role, documento: 'crm' + role }
        });
        if (error) throw new Error('Alta sintética ' + role + ' HTTP ' + error.status);
        const id = data.user.id;
        const expected = role === 'inactivo' ? 'operador' : role;
        const updated = await client.from('profiles').update({ rol: expected, activo: role !== 'inactivo' })
            .eq('id', id).eq('email', email).select('id,rol,activo').single();
        if (updated.data?.rol !== expected || updated.data.activo !== (role !== 'inactivo')) {
            throw new Error('Perfil incorrecto ' + role + ' ' + updated.error?.code);
        }
        vars['TEST_' + role.toUpperCase() + '_EMAIL'] = email;
        vars['TEST_' + role.toUpperCase() + '_PASSWORD'] = password;
    }
    console.log('Cinco perfiles vinculados');
    compose(['up', '-d', '--scale', 'edge=2', 'edge']);
    assert.equal(compose(['ps', '-q', 'edge']).split('\n').length, 2);
    await ready(origin + '/functions/v1/gestion-usuarios', null, 'OPTIONS');
    const report = join(work, 'results.json');
    const result = spawnSync('npm', ['run', 'test:integration', '--', '--reporter=default',
        '--reporter=json', '--outputFile.json=' + report], { env: vars, stdio: 'inherit' });
    if (result.error) throw result.error;
    process.exitCode = result.status ?? 1;
    // Un proceso verde con pruebas omitidas o suites sin recoger no valida RLS.
    const summary = JSON.parse(readFileSync(report, 'utf8'));
    const counts = { total: summary.numTotalTests, aprobadas: summary.numPassedTests,
        fallidas: summary.numFailedTests, omitidas: summary.numPendingTests, pendientes: summary.numTodoTests };
    console.log('Integración', counts);
    assert.equal(counts.omitidas + counts.pendientes, 0, 'Hay pruebas de integración sin ejecutar');
    assert.equal(counts.aprobadas + counts.fallidas, counts.total);
    for (const [file, minimum] of Object.entries({ rls: 16, integridad: 6, administracion: 23, ampliacion: 6, informes: 7 })) {
        const suite = summary.testResults.find(test => test.name.endsWith('/' + file + '.test.js'));
        assert.ok(suite?.assertionResults.length >= minimum, 'Inventario incompleto en ' + file);
    }
    if (counts.fallidas) process.exitCode = 1;
    else {
        if (process.env.CRM_ENSAYAR_RESTAURACION === '1') ensayarRestauracion();
        if (process.env.CRM_NAVEGADOR === '1') {
            // Conservar la auditoría del volumen sintético hasta después de ensayar el respaldo.
            // El recorrido de revocación usa sus propios registros en el mismo entorno desechable.
            sql(`DELETE FROM public.auditoria_operaciones
                WHERE registro_id LIKE '41960000-0000-4000-8000-%'
                   OR datos_nuevos->>'donante_id' LIKE '41960000-0000-4000-8000-%'
                   OR datos_anteriores->>'donante_id' LIKE '41960000-0000-4000-8000-%';`);
            await probarNavegador(vars);
        }
    }
}

async function probarNavegador(vars) {
    const { createServer } = await import('vite');
    const server = await createServer({ envFile: false, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
    try {
        await server.listen();
        const app = 'http://127.0.0.1:' + server.httpServer.address().port;
        const result = await new Promise((resolve, reject) => {
            const child = spawn('python3', ['tests/browser/revocacion.py'], {
                env: { ...vars, CRM_APP: app }, stdio: 'inherit'
            });
            child.on('error', reject);
            child.on('close', resolve);
        });
        assert.equal(result, 0, 'Falló la prueba de revocación en Chromium');
    } finally {
        await server.close();
    }
}

function ensayarRestauracion() {
    const db = ['exec', '-T', 'db'];
    const leer = (nombre, query) => compose(
        [...db, 'psql', '-XqAt', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', nombre], query
    );
    leer('postgres', `INSERT INTO public.donantes (nombre) VALUES ('Fixture respaldo');`);
    const evidencia = `
        SELECT count(*) FROM auth.users;
        SELECT count(*) FROM public.profiles;
        SELECT count(*) FROM public.donantes WHERE nombre = 'Fixture respaldo';
        SELECT count(*) FROM pg_policies WHERE schemaname = 'public';
        SELECT public.sesion_crm_vigente();
    `;
    const origen = leer('postgres', evidencia);
    assert.match(origen, /^\d+\n\d+\n1\n21\nf$/);
    // El historial de auditoría del ensayo de exportaciones supera el búfer predeterminado.
    const respaldo = compose([...db, 'pg_dump', '-U', 'postgres', '-d', 'postgres'], undefined, 16 * 1024 * 1024);
    compose([...db, 'createdb', '-U', 'postgres', 'crm_restaurada']);
    compose([...db, 'psql', '-Xq', '-v', 'ON_ERROR_STOP=1', '-U', 'postgres', '-d', 'crm_restaurada'], respaldo + '\n');
    assert.equal(leer('crm_restaurada', evidencia), origen);
    console.log('Restauración local verificada: Auth, perfiles, donante sintético, políticas y RPC');
}

try {
    await run();
} finally {
    try {
        compose(['down', '--volumes', '--timeout', '2']);
    } finally {
        rmSync(work, { recursive: true, force: true });
    }
}
