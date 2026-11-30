import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
    escapeHTML,
    escaparHTML,
    escaparAtributoJS,
    sanitizarUrlSegura
} from '../../src/utils/formatters.js';
import { crearBotonNombreDonanteHTML } from '../../src/utils/ui.js';
import {
    MAX_FILAS_IMPORTACION,
    MONEDAS_IMPORTACION_PERMITIDAS,
    LIMITES_LONGITUD_IMPORTACION,
    sanitizarTextoImportado,
    validarLongitudMaxima,
    validarMontoImportacion,
    validarMonedaImportacion,
    validarFechaImportacion
} from '../../src/utils/validation.js';
import { validarYPrepararImportacionDonantes } from '../../src/modules/importacion/index.js';
import { validateRows } from '../../src/modules/importacion/importacionDonaciones.js';
import {
    resolverEmailAuthPorDocumento,
    iniciarSesionConDocumento,
    getUsuarioActual,
    limpiarUsuarioActual
} from '../../src/services/auth.js';
import { supabaseClient } from '../../src/services/supabase.js';

describe('Seguridad Web (AppSec): Prevención XSS en el DOM', () => {
    it('escapeHTML y escaparHTML deben neutralizar etiquetas y comillas peligrosas', () => {
        const payload = `<img src=x onerror="alert('xss')"> & 'test'`;
        const escaped = escapeHTML(payload);
        assert.equal(escaped, escaparHTML(payload));
        assert.equal(escaped.includes('<'), false);
        assert.equal(escaped.includes('>'), false);
        assert.equal(escaped.includes('"'), false);
        assert.equal(escaped.includes("'"), false);
        assert.ok(escaped.includes('&lt;img'));
    });

    it('escaparAtributoJS debe escapar comillas, backslashes y saltos de línea para atributos HTML', () => {
        const payload = `id'); alert(1);//\n"test"\\`;
        const safe = escaparAtributoJS(payload);
        assert.equal(safe.includes('\n'), false);
        assert.equal(safe.includes('<'), false);
        assert.ok(safe.includes("\\&#39;"));
    });

    it('sanitizarUrlSegura debe permitir https/http/mailto/tel y bloquear javascript:, data:, vbscript:', () => {
        assert.equal(sanitizarUrlSegura('https://wa.me/573001234567?text=Hola'), 'https://wa.me/573001234567?text=Hola');
        assert.equal(sanitizarUrlSegura('mailto:donaciones@fundacion.org'), 'mailto:donaciones@fundacion.org');
        assert.equal(sanitizarUrlSegura('tel:+573001234567'), 'tel:+573001234567');
        assert.equal(sanitizarUrlSegura('javascript:alert(1)'), '#');
        assert.equal(sanitizarUrlSegura('  JaVaScRiPt:alert(document.cookie)'), '#');
        assert.equal(sanitizarUrlSegura('data:text/html,<script>alert(1)</script>'), '#');
        assert.equal(sanitizarUrlSegura('vbscript:msgbox(1)'), '#');
    });

    it('crearBotonNombreDonanteHTML debe escapar el nombre e impedir inyección en onClickPrefix', () => {
        const html = crearBotonNombreDonanteHTML(`123');alert('xss`, `<script>alert(1)</script>`, {
            onClickPrefix: `cerrarModal(); alert("x")`
        });
        assert.equal(html.includes('<script>'), false);
        assert.equal(html.includes('alert("x")'), false);
        assert.ok(html.includes('&lt;script&gt;'));
    });
});

describe('Seguridad Web (AppSec): Endurecimiento de Importación Excel / CSV', () => {
    it('debe definir límite máximo de 1000 filas y monedas permitidas COP, USD, EUR', () => {
        assert.equal(MAX_FILAS_IMPORTACION, 1000);
        assert.deepEqual(MONEDAS_IMPORTACION_PERMITIDAS, ['COP', 'USD', 'EUR']);
    });

    it('sanitizarTextoImportado debe eliminar caracteres peligrosos y neutralizar fórmulas de Excel', () => {
        const textoPeligroso = `=HYPERLINK("http://evil.local")<script>\x00\x07`;
        const limpio = sanitizarTextoImportado(textoPeligroso);
        assert.equal(limpio.startsWith('='), false);
        assert.equal(limpio.includes('<'), false);
        assert.equal(limpio.includes('>'), false);
        assert.equal(limpio.includes('\x00'), false);

        const tel = sanitizarTextoImportado('+57 3001234567', { neutralizarFormula: false });
        assert.equal(tel, '+57 3001234567');
    });

    it('validarMontoImportacion debe exigir números finitos mayores a 0', () => {
        assert.equal(validarMontoImportacion(250000).valido, true);
        assert.equal(validarMontoImportacion('1.500.000').valido, true);
        assert.equal(validarMontoImportacion(0).valido, false);
        assert.equal(validarMontoImportacion(-5000).valido, false);
        assert.equal(validarMontoImportacion(Number.NaN).valido, false);
        assert.equal(validarMontoImportacion(Number.POSITIVE_INFINITY).valido, false);
        assert.equal(validarMontoImportacion('abc').valido, false);
        assert.equal(validarMontoImportacion('').valido, false);
    });

    it('validarMonedaImportacion debe aceptar solo COP, USD, EUR y rechazar otras monedas', () => {
        assert.deepEqual(validarMonedaImportacion('cop'), { valido: true, moneda: 'COP', motivo: '' });
        assert.deepEqual(validarMonedaImportacion('USD'), { valido: true, moneda: 'USD', motivo: '' });
        assert.deepEqual(validarMonedaImportacion('eur'), { valido: true, moneda: 'EUR', motivo: '' });
        assert.deepEqual(validarMonedaImportacion(''), { valido: true, moneda: 'COP', motivo: '' });
        assert.equal(validarMonedaImportacion('BTC').valido, false);
        assert.equal(validarMonedaImportacion('MXN').valido, false);
    });

    it('validarFechaImportacion debe validar fechas reales de calendario', () => {
        assert.equal(validarFechaImportacion('2026-03-15').valido, true);
        assert.equal(validarFechaImportacion('15/03/2026').valido, true);
        assert.equal(validarFechaImportacion('2026-02-31').valido, false);
        assert.equal(validarFechaImportacion('1800-01-01').valido, false);
        assert.equal(validarFechaImportacion('no-es-fecha').valido, false);
        assert.equal(validarFechaImportacion('').valido, false);
    });

    it('validarYPrepararImportacionDonantes debe rechazar cargas mayores a 1000 filas', () => {
        const filasExcedidas = Array.from({ length: MAX_FILAS_IMPORTACION + 1 }, (_, i) => ({
            Nombre_Razon_Social: `Donante ${i}`,
            Documento: `1000${i}`
        }));
        assert.throws(
            () => validarYPrepararImportacionDonantes(filasExcedidas, new Set()),
            /límite máximo/i
        );
    });

    it('validarYPrepararImportacionDonantes debe aceptar la plantilla válida y rechazar filas malformadas', () => {
        const filas = [
            {
                Nombre_Razon_Social: 'Juan Pérez <script>',
                Documento: '100200300',
                Fecha_Nacimiento_YYYY_MM_DD: '----01-18',
                Telefono: '+57 3001234567',
                Correo: 'juan@ejemplo.com',
                Notas: '=SUM(1,1) Nota válida'
            },
            {
                Nombre_Razon_Social: 'Correo Malo',
                Documento: '100200301',
                Correo: 'correo-invalido'
            },
            {
                Nombre_Razon_Social: 'A'.repeat(LIMITES_LONGITUD_IMPORTACION.nombre + 10),
                Documento: '100200302'
            }
        ];
        const res = validarYPrepararImportacionDonantes(filas, new Set());
        assert.equal(res.payload.length, 1);
        assert.equal(res.payload[0].nombre, 'Juan Pérez script');
        assert.equal(res.payload[0].fecha_nac, '1904-01-18');
        assert.equal(res.payload[0].telefono, '+57 3001234567');
        assert.equal(res.payload[0].nota.startsWith('='), false);
        assert.equal(res.errores.length, 2);
    });

    it('validateRows (donaciones) debe rechazar >1000 filas, montos <=0, monedas no permitidas y evitar crear donantes provisionales huérfanos', () => {
        const filasExcedidas = Array.from({ length: MAX_FILAS_IMPORTACION + 1 }, (_, i) => ({
            Documento_Donante: `900${i}`,
            Fecha_Donacion: '2026-03-15',
            Monto: 10000,
            Moneda: 'COP'
        }));
        assert.throws(
            () => validateRows(filasExcedidas, [], []),
            /límite máximo/i
        );

        const filasMixtas = [
            {
                Documento_Donante: '1020304050',
                Nombre_Donante: 'María Camila Restrepo',
                Fecha_Donacion: '2026-03-15',
                Monto: 250000,
                Moneda: 'COP',
                Medio_Pago: 'Transferencia',
                Destinacion: 'Educación',
                Comprobante: 'TRX-1',
                Notas: '=1+1 Apoyo mensual'
            },
            {
                Documento_Donante: '99999991',
                Nombre_Donante: 'Rechazado Monto Negativo',
                Fecha_Donacion: '2026-03-15',
                Monto: -500,
                Moneda: 'COP'
            },
            {
                Documento_Donante: '99999992',
                Nombre_Donante: 'Rechazado Moneda Inválida',
                Fecha_Donacion: '2026-03-15',
                Monto: 50000,
                Moneda: 'BTC'
            },
            {
                Documento_Donante: '99999993',
                Nombre_Donante: 'Rechazado Fecha Inválida',
                Fecha_Donacion: '2026-02-31',
                Monto: 50000,
                Moneda: 'USD'
            }
        ];

        const res = validateRows(filasMixtas, [], []);
        assert.equal(res.valid.length, 1);
        assert.equal(res.errors.length, 3);
        assert.equal(res.valid[0].payload.nota.startsWith('='), false);
        // Solo debe crearse 1 donante provisional (para la fila válida), nunca para las 3 filas rechazadas
        assert.equal(res.nuevosDonantesPendientes.length, 1);
        assert.equal(res.nuevosDonantesPendientes[0].documento, '1020304050');
    });

    it('validarLongitudMaxima debe validar límites exactos', () => {
        assert.equal(validarLongitudMaxima('abc', 3), true);
        assert.equal(validarLongitudMaxima('abcd', 3), false);
    });
});

describe('Seguridad Web (AppSec): CORS y gestión segura en Edge Function gestion-usuarios', () => {
    it('debe eliminar el comodín "*" y usar lista blanca explícita con Vary: Origin', () => {
        const edgeFnPath = path.join(process.cwd(), 'supabase', 'functions', 'gestion-usuarios', 'index.ts');
        const codigo = fs.readFileSync(edgeFnPath, 'utf8');

        assert.equal(codigo.includes('"Access-Control-Allow-Origin": "*"'), false);
        assert.equal(codigo.includes("'Access-Control-Allow-Origin': '*'"), false);
        assert.ok(codigo.includes('"Vary": "Origin"'));
        assert.ok(codigo.includes('http://localhost:5173'));
        assert.ok(codigo.includes('https://fundacion-crm.vercel.app'));
        assert.ok(codigo.includes('status: 403'));
        assert.ok(codigo.includes('Ya existe una cuenta de autenticación registrada'));
        assert.ok(codigo.includes('ban_duration'));
    });
});

describe('Seguridad Auth: Identidad única por usuario y política fail-closed', () => {
    it('debe eliminar AUTH_SYSTEM_EMAIL compartido y mapear cada documento a su cuenta individual', () => {
        const supabaseCode = fs.readFileSync(path.join(process.cwd(), 'src', 'services', 'supabase.js'), 'utf8');
        const envExample = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8');

        assert.equal(supabaseCode.includes('AUTH_SYSTEM_EMAIL'), false);
        assert.equal(envExample.includes('VITE_AUTH_SYSTEM_EMAIL'), false);

        assert.equal(resolverEmailAuthPorDocumento('10203040'), '10203040@auth.fundacion.local');
        assert.equal(resolverEmailAuthPorDocumento('98765432'), '98765432@auth.fundacion.local');
        assert.equal(resolverEmailAuthPorDocumento('admin'), 'admin@fundacion.local');
        assert.equal(resolverEmailAuthPorDocumento('Maria.Perez@Fundacion.org'), 'maria.perez@fundacion.org');
        assert.notEqual(
            resolverEmailAuthPorDocumento('10203040'),
            resolverEmailAuthPorDocumento('98765432')
        );
    });

    it('debe autenticar a cada usuario con su propio user.id y rechazar fail-closed documentos inexistentes', async () => {
        limpiarUsuarioActual();

        const resOperador = await iniciarSesionConDocumento('1234567890', 'ClaveSegura1');
        assert.equal(resOperador.exito, true);
        assert.equal(resOperador.usuario.id, 'operador-001');
        assert.equal(resOperador.usuario.rol, 'operador');

        const resLector = await iniciarSesionConDocumento('lector', 'ClaveSegura2');
        assert.equal(resLector.exito, true);
        assert.equal(resLector.usuario.id, 'lector-001');
        assert.equal(resLector.usuario.rol, 'lector');
        assert.notEqual(resOperador.usuario.id, resLector.usuario.id);

        const resInexistente = await iniciarSesionConDocumento('9999999999', 'cualquiera');
        assert.equal(resInexistente.exito, false);
        assert.equal(resInexistente.tipo, 'credenciales');

        await supabaseClient.auth.signOut();
        limpiarUsuarioActual();
        assert.equal(getUsuarioActual(), null);
    });
});
