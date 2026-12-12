import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { validarNuevaPassword } from '../../src/utils/credenciales.js';
import { resolveConfig } from 'vite';

async function configuracion(variables) {
    const anteriores = { ...process.env };
    try {
        Object.assign(process.env, variables);
        return await resolveConfig({ envFile: false, logLevel: 'silent' }, 'build');
    } finally {
        process.env = anteriores;
    }
}

it('Vite detiene el build antes de incluir secretos y no los imprime', async () => {
    const payload = Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url');
    for (const key of ['sb_secret_' + 'solo-prueba', 'cabecera.' + payload + '.firma']) {
        await assert.rejects(configuracion({ VITE_SUPABASE_ANON_KEY: key }),
            error => error.message.includes('privilegiada') && !error.message.includes(key));
    }
    await assert.rejects(configuracion({ VITE_SUPABASE_URL: 'https://usuario:prueba@crm.example.org' }),
        /URL pública/);
});

it('Vite limita la configuración al conjunto público, incluso con prefijos coincidentes', async () => {
    const { env } = await configuracion({
        VITE_SUPABASE_URL: 'https://crm.example.org',
        VITE_SUPABASE_ANON_KEY: 'sb_publishable_sintetica',
        VITE_SUPABASE_ANON_KEY_EXTRA: 'privado',
        VITE_OTRA: 'privado'
    });
    assert.equal(env.VITE_SUPABASE_ANON_KEY, 'sb_publishable_sintetica');
    assert.equal(env.VITE_SUPABASE_URL, 'https://crm.example.org');
    assert.equal(env.VITE_SUPABASE_ANON_KEY_EXTRA, undefined);
    assert.equal(env.VITE_OTRA, undefined);
});

it('la CSP de entrega restringe scripts, estilos y fuentes a los orígenes necesarios', () => {
    const { headers } = JSON.parse(readFileSync('vercel.json', 'utf8'));
    const csp = headers[0].headers.find(h => h.key === 'Content-Security-Policy').value.split('; ');
    for (const regla of ["script-src 'self'", "script-src-attr 'none'", "style-src 'self' 'unsafe-inline'",
        "font-src 'self' data:", "object-src 'none'", "frame-ancestors 'none'"]) {
        assert.ok(csp.includes(regla), regla);
    }
});

it('una nueva contraseña conserva espacios y respeta caracteres Unicode y bytes de bcrypt', () => {
    assert.match(validarNuevaPassword('123456😀'), /8 caracteres/);
    assert.equal(validarNuevaPassword(' abcdef '), '');
    assert.equal(validarNuevaPassword('á'.repeat(36)), '');
    assert.match(validarNuevaPassword('á'.repeat(37)), /72 bytes/);
});
