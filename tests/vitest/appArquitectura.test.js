import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { iniciarApp } from '../../src/app.js';

describe('Desacoplamiento de src/app.js (eventBindings y lifecycle)', () => {
    let origWindow;
    let origDocument;

    beforeEach(() => {
        origWindow = globalThis.window;
        origDocument = globalThis.document;
    });

    afterEach(() => {
        if (origWindow === undefined) delete globalThis.window;
        else globalThis.window = origWindow;
        if (origDocument === undefined) delete globalThis.document;
        else globalThis.document = origDocument;
    });

    it('src/app.js permanece ligero y delega eventos y ciclo de vida en src/app/', () => {
        const appSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'app.js'), 'utf8');
        const eventBindingsSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'eventBindings.js'), 'utf8');
        const lifecycleSrc = fs.readFileSync(path.join(process.cwd(), 'src', 'app', 'lifecycle.js'), 'utf8');

        expect(appSrc.split('\n').length).toBeLessThan(40);
        expect(appSrc).toContain('./app/eventBindings.js');
        expect(appSrc).toContain('./app/lifecycle.js');
        expect(typeof iniciarApp).toBe('function');
        expect(eventBindingsSrc).toContain('registrarPuenteWindow');
        expect(lifecycleSrc).toContain('ejecutarArranqueAplicacion');
    });

    it('registra eventos globales, puente window y atajo Enter sin duplicar listeners', async () => {
        vi.resetModules();
        const docAdd = vi.fn();
        const winAdd = vi.fn();
        const pwdListeners = [];
        const inputPwd = {
            dataset: {},
            addEventListener: (ev, fn) => pwdListeners.push({ ev, fn })
        };

        globalThis.document = {
            addEventListener: docAdd,
            getElementById: (id) => (id === 'input-password' ? inputPwd : null)
        };
        globalThis.window = {
            addEventListener: winAdd
        };

        const bindings = await import('../../src/app/eventBindings.js');
        bindings.registrarPuenteWindow();
        bindings.registrarEventosGlobales();
        bindings.registrarEventosGlobales();
        bindings.registrarEventoResizeGraficos();
        bindings.registrarEventoResizeGraficos();
        bindings.registrarEventoEnterLogin();
        bindings.registrarEventoEnterLogin();

        expect(docAdd.mock.calls.map(([tipo]) => tipo)).toEqual(['keydown', 'click']);
        expect(winAdd.mock.calls.map(([tipo]) => tipo).sort()).toEqual(['crm:theme', 'offline', 'online', 'resize']);
        expect(pwdListeners).toHaveLength(1);
        expect(typeof globalThis.window.guardarDonante).toBe('function');
        expect(typeof globalThis.window.exportarInformeSeguimiento).toBe('function');
    });
});
