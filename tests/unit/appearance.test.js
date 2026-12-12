import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const script = readFileSync('public/appearance.js', 'utf8');
function navegador(saved, bloqueado = false) {
    const eventos = {};
    const controles = [{}, {}];
    const dataset = {};
    const media = { matches: true, addEventListener: (_, fn) => { eventos.sistema = fn; } };
    const writes = [];
    function addEventListener(tipo, fn) { eventos[tipo] = fn; }
    runInNewContext(script, {
        window: { matchMedia: () => media, dispatchEvent: () => {} },
        addEventListener, Event,
        document: { documentElement: { dataset }, querySelectorAll: () => controles, addEventListener },
        localStorage: {
            getItem() { if (bloqueado) throw Error(); return saved; },
            setItem(...args) { if (bloqueado) throw Error(); writes.push(args); }
        }
    });
    eventos.DOMContentLoaded();
    return { dataset, controles, eventos, media, writes,
        elegir(value) { eventos.change({ target: { matches: () => true, value } }); }
    };
}

test('resuelve el tema antes de aplicar los estilos y sincroniza ambos selectores', () => {
    const html = readFileSync('index.html', 'utf8');
    assert.match(html, /<script src="\/appearance.js"><\/script>[\s\S]+<link rel="stylesheet"/);
    const { dataset, controles, eventos, media, elegir, writes } = navegador('light');
    assert.equal(dataset.theme, 'light');
    elegir('dark');
    assert.deepEqual(writes, [['crm.apariencia', 'dark']]);
    media.matches = false;
    eventos.sistema();
    assert.equal(dataset.theme, 'dark');
    elegir('auto');
    assert.equal(dataset.theme, 'light');
    media.matches = true;
    eventos.sistema();
    assert.equal(dataset.theme, 'dark');
    eventos.storage({ key: 'crm.apariencia', newValue: 'light' });
    assert.deepEqual(controles.map(el => el.value), ['light', 'light']);
    assert.equal(dataset.theme, 'light');
});

test('usa el dispositivo si la preferencia es inválida o no se puede almacenar', () => {
    for (const bloqueado of [true, false]) {
        const { dataset, elegir } = navegador('desconocido', bloqueado);
        assert.equal(dataset.theme, 'dark');
        elegir('light');
        assert.equal(dataset.theme, 'light');
    }
});
