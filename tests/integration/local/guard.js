import { afterAll } from 'vitest';

const origin = process.env.TEST_SUPABASE_URL;
const nonce = process.env.CRM_INSTANCE;
const local = /^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/;
if (!local.test(origin) || !/^[a-f0-9]{64}$/.test(nonce) ||
    new URL(origin).origin !== origin || process.env.VITE_SUPABASE_URL) {
    throw new Error('Se requiere el entorno efímero de tests/integration/local/run.js');
}
const original = globalThis.fetch;
const identity = await original(origin + '/instance', { redirect: 'error', signal: AbortSignal.timeout(2000) });
if (identity.status !== 200 || await identity.text() !== nonce) {
    throw new Error('El destino no corresponde a esta ejecución local.');
}
globalThis.fetch = (input, init) => {
    if (new URL(input.url ?? input).origin !== origin) throw new Error('Destino externo bloqueado');
    return original(input, { ...init, redirect: 'error' });
};
afterAll(() => { globalThis.fetch = original; });
