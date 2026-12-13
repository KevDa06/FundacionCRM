"""Pruebas de interfaz contra un build local VITE_ENABLE_MOCK=true, sin servicios externos."""
import json
import os
import subprocess
from io import BytesIO
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ORIGIN = 'http://127.0.0.1:4173'
VIEWS = ('dashboard', 'donantes', 'donaciones', 'seguimiento', 'cumpleanos',
         'alertas', 'herramientas', 'usuarios', 'auditoria')


def serve_local(route):
    if not route.request.url.startswith(ORIGIN + '/'):
        return route.abort()
    if route.request.resource_type != 'document':
        return route.continue_()
    config = json.loads(Path('vercel.json').read_text())
    headers = {h['key']: h['value'] for h in config['headers'][0]['headers']}
    response = route.fetch(max_redirects=0)
    route.fulfill(response=response, headers={**response.headers, **headers})


def page_for(browser):
    page = browser.new_page(locale='es-CO', reduced_motion='reduce',
                            viewport={'width': 1366, 'height': 850})
    page.set_default_timeout(5000)
    page.route('**/*', serve_local)
    page.add_init_script('''window.violacionesCsp = [];
        document.addEventListener('securitypolicyviolation', e => window.violacionesCsp.push(e.effectiveDirective))''')
    page.goto(ORIGIN)
    expect(page.locator('#lockscreen-modo-mock')).to_be_visible()
    return page


def login(page, role):
    page.fill('#input-documento', role)
    page.fill('#input-password', 'SoloPruebas-2026')
    page.click('#btn-desbloquear-crm')
    expect(page.locator('#modal-resumen-inicio')).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('#modal-resumen-inicio')).to_be_hidden()


def notification_badge(page):
    badge = page.locator('#badge-resumen-header')
    expect(badge).to_be_visible()
    expect(page.locator('#btn-resumen-header')).to_have_accessible_name(
        'Abrir centro de notificaciones y resumen ' + badge.inner_text())
    # El fondo opaco y el texto se convierten a sRGB incluso si CSS usa oklch.
    contrast = badge.evaluate('''el => {
        const ctx = document.createElement('canvas').getContext('2d');
        function luminance(color) {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = color;
            ctx.fillRect(0, 0, 1, 1);
            const rgba = ctx.getImageData(0, 0, 1, 1).data;
            if (rgba[3] !== 255) throw Error('Revisar la composición del fondo');
            const [r, g, b] = Array.from(rgba, c => c / 255).map(c =>
                c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
            return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        }
        const style = getComputedStyle(el);
        const fg = luminance(style.color), bg = luminance(style.backgroundColor);
        return (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05);
    }''')
    assert contrast >= 4.5, contrast
    print('Contraste del contador', round(contrast, 2), flush=True)


def appearance(page):
    page.emulate_media(color_scheme='dark')
    root = page.locator('html')
    expect(root).to_have_attribute('data-theme', 'dark')
    page.select_option('#lock-screen [data-appearance]', 'light')
    page.reload()
    expect(root).to_have_attribute('data-theme', 'light')
    page.click('#btn-desbloquear-crm')
    expect(page.locator('#login-error-msg')).to_be_visible()
    expect(page.locator('#input-documento')).to_be_focused()
    page.locator('#form-login [aria-pressed]').click()
    expect(page.locator('#input-password')).to_have_attribute('type', 'text')
    page.locator('#form-login [aria-pressed]').click()
    login(page, 'admin')
    notification_badge(page)
    page.click('#header-user-badge')
    page.select_option('#account [data-appearance]', 'auto')
    expect(root).to_have_attribute('data-theme', 'dark')
    notification_badge(page)
    page.keyboard.press('Escape')
    page.emulate_media(color_scheme='light')
    expect(root).to_have_attribute('data-theme', 'light')


def logout(page):
    assert page.evaluate('window.violacionesCsp') == []
    page.click('#header-user-badge')
    page.click('#btn-cerrar-sesion-header')
    expect(page.locator('#input-documento')).to_be_focused()
    expect(page.locator('#input-documento')).to_have_value('')
    expect(page.locator('#input-password')).to_have_attribute('type', 'password')
    for selector in ('#detalle-nombre', '#detalle-doc', '#detalle-telefono-contenedor',
                     '#detalle-correo-contenedor', '#tbody-donantes', '#dashboard-prioridades-lista'):
        expect(page.locator(selector)).to_be_empty()
    page.reload()
    expect(page.locator('#input-documento')).to_be_visible()
    login(page, 'lector')
    page.reload()
    expect(page.locator('#lock-screen')).to_be_hidden()
    expect(page.locator('#btn-tab-usuarios')).to_be_hidden()


def loading_and_errors(browser):
    page = page_for(browser)
    page.route('**/assets/auto-*.js', lambda route: route.abort())
    page.fill('#input-documento', 'admin')
    page.fill('#input-password', 'SoloPruebas-2026')
    page.locator('#form-login [aria-pressed]').click()
    button = page.locator('#btn-desbloquear-crm')
    assert button.evaluate('''el => {
        el.click();
        return el.disabled && el.getAttribute("aria-busy") === "true";
    }''')
    expect(page.locator('#modal-resumen-inicio')).to_be_visible()
    page.keyboard.press('Escape')
    expect(button).to_be_enabled()
    expect(page.locator('#estado-graficos-dashboard')).to_contain_text('No se pudieron')
    page.click('#header-user-badge')
    page.click('#btn-cerrar-sesion-header')
    expect(page.locator('#account')).to_be_hidden()
    expect(page.locator('#input-password')).to_have_attribute('type', 'password')
    page.close()


def navigation(page):
    page.click('#btn-collapse-sidebar')
    item = page.get_by_role('button', name='Donantes', exact=True).first
    page.keyboard.press('Tab')
    page.keyboard.press('Tab')
    expect(item).to_be_focused()
    tip = item.locator('.sidebar-nav-label')
    expect(tip).to_have_css('position', 'fixed')
    assert tip.bounding_box()['x'] >= 60
    page.keyboard.press('Escape')
    expect(tip).to_have_css('position', 'absolute')
    page.click('#btn-collapse-sidebar')
    for width in (360, 390, 768, 1024, 1366, 1920):
        page.set_viewport_size({'width': width, 'height': 820})
        for name in VIEWS:
            if width < 1024:
                page.click('#btn-menu-sidebar')
                expect(page.locator('#btn-menu-sidebar')).to_have_attribute('aria-expanded', 'true')
            page.click('#btn-tab-' + name)
            expect(page.locator('#tab-' + name)).to_be_visible()
            expect(page.locator('#btn-tab-' + name)).to_have_attribute('aria-current', 'page')
            assert page.evaluate('''() => [document.documentElement, document.querySelector('main'),
                document.querySelector('#application > header')].every(el => el.scrollWidth <= el.clientWidth + 1)'''), (width, name)
    page.click('#btn-abrir-tutorial')
    page.click('#btn-iniciar-recorrido-completo')
    expect(page.locator('#tutorial-spotlight-popover')).to_be_visible()
    page.keyboard.press('ArrowRight')
    expect(page.locator('.tutorial-step-counter')).to_contain_text('Paso 2 ')
    page.click('#btn-tutorial-pausar')
    page.click('#btn-tutorial-reanudar')
    expect(page.locator('#tutorial-spotlight-popover')).to_be_visible()
    page.keyboard.press('Escape')
    expect(page.locator('#btn-abrir-tutorial')).to_be_focused()


def operations(page):
    page.click('#btn-tab-donantes')
    page.click('#btn-nuevo-donante')
    expect(page.locator('#donante-nombre')).to_be_focused()
    page.keyboard.press('Shift+Tab')
    page.keyboard.press('Shift+Tab')
    expect(page.locator('#btn-guardar-donante')).to_be_focused()
    page.keyboard.press('Escape')
    expect(page.locator('#btn-nuevo-donante')).to_be_focused()
    page.click('#btn-nuevo-donante')
    page.fill('#donante-nombre', 'Entidad Sintética')
    page.click('#btn-guardar-donante')
    expect(page.locator('#donante-nombre')).to_have_value('Entidad Sintética')
    expect(page.locator('#form-donante [aria-invalid=true]').first).to_be_visible()
    page.fill('#donante-documento', '999000881')
    page.fill('#donante-fecha-nac', '1999-03-04')
    page.fill('#donante-telefono', '3000000000')
    page.fill('#donante-correo', 'prueba@example.invalid')
    page.check('#donante-vinculacion-padrino')
    page.click('#btn-guardar-donante')
    expect(page.locator('#modal-donante')).to_be_hidden()
    page.fill('#buscar-donante', '999000881')
    rows = page.locator('#tbody-donantes tr')
    expect(rows).to_have_count(1)
    expect(rows).to_contain_text('Entidad Sintética')
    rows.locator('[data-accion="editar"]').click()
    page.fill('#donante-nombre', 'Entidad Sintética Uno')
    page.click('#btn-guardar-donante')
    expect(rows).to_contain_text('Sintética Uno')
    rows.locator('[data-ficha-donante]').click()
    expect(page.locator('#detalle-nombre')).to_contain_text('Sintética Uno')
    page.keyboard.press('Escape')
    page.click('#btn-limpiar-filtros-donantes')
    expect(page.locator('#buscar-donante')).to_have_value('')

    page.click('#btn-tab-donaciones')
    page.click('#btn-registrar-donacion')
    page.fill('#donacion-donante-buscar', '999000881')
    page.keyboard.press('Enter')
    page.fill('#donacion-monto', '125000')
    page.fill('#donacion-fecha', '2026-03-19')
    page.fill('#donacion-comprobante', 'TEST-SINT-412')
    page.click('#btn-guardar-donacion')
    expect(page.locator('#modal-donacion')).to_be_hidden()
    page.fill('#buscar-donacion', 'TEST-SINT-412')
    expect(page.locator('#tbody-donaciones')).to_contain_text('TEST-SINT-412')
    page.click('#btn-limpiar-filtros-donaciones')

    page.click('#btn-tab-seguimiento')
    page.click('#btn-subtab-ocasionales')
    expect(page.locator('#subseccion-ocasionales')).to_be_visible()
    page.click('#btn-tab-alertas')
    page.click('#btn-subtab-alertas-recordatorios')
    page.click('#btn-programar-recordatorio')
    option = page.locator('#recordatorio-select-donante option').filter(has_text='Sintética Uno')
    page.select_option('#recordatorio-select-donante', option.get_attribute('value'))
    page.fill('#recordatorio-fecha', '2030-04-01')
    page.fill('#recordatorio-monto', '25000')
    page.click('#btn-guardar-recordatorio')
    expect(page.locator('#modal-recordatorio-donacion')).to_be_hidden()
    reminder = page.locator('#tbody-recordatorios tr').filter(has_text='Sintética Uno')
    status = reminder.locator('[data-accion=cambiar-estado-recordatorio]')
    expect(status).to_have_value('Pendiente')
    status.select_option('Gestionado')
    expect(page.locator('#kpi-rec-gestionados')).not_to_have_text('0')
    expect(status).to_have_value('Gestionado')


def imports(page):
    page.click('#btn-tab-herramientas')
    page.locator('#herramientas-formatos-anteriores summary').click()
    def csv(target, source):
        page.set_input_files(target, {'name': 'sintetico.csv', 'mimeType': 'text/csv',
                                      'buffer': source.encode()})
    people = ('Nombre_Razon_Social;Documento;Tipo_Persona;Fecha_Nacimiento_YYYY_MM_DD;Telefono;Correo;Periodicidad;Estado\n'
              'Entidad Archivo;999000882;Natural;1992-07-14;3000000001;csv@example.invalid;Mensual;Activo')
    csv('#input-importar-archivo', people + '\nEjemplo;999000883;Natural;1993-05-08;3000000002;invalido;Anual;Activo')
    expect(page.locator('#preview-donantes')).to_be_visible()
    expect(page.locator('#resumen-preview')).to_have_text('1 fila válida · 1 fila con observaciones · 0 recordatorios')
    expect(page.locator('#preview-donantes tbody')).to_contain_text('Correo inválido')
    page.keyboard.press('Escape')
    csv('#input-importar-archivo', people)
    page.click('#preview-donantes [value=save]')
    page.click('#btn-tab-donantes')
    page.fill('#buscar-donante', '999000882')
    expect(page.locator('#tbody-donantes')).to_contain_text('Entidad Archivo')
    page.click('#btn-limpiar-filtros-donantes')
    page.click('#btn-tab-herramientas')
    csv('#input-importar-donaciones',
        'Documento_Donante;Nombre_Donante;Fecha_Donacion;Monto;Moneda;Medio_Pago;Destinacion;Comprobante;Notas\n'
        '999000882;Entidad Archivo;2026-03-20;85000;COP;Transferencia;General;TEST-ARCH-413;Ejemplo')
    expect(page.locator('#import-donaciones-validas')).to_have_text('1')
    page.fill('#referencia-lote-donaciones', 'SINT-413')
    page.click('#btn-confirmar-importacion-donaciones')
    expect(page.locator('#modal-importar-donaciones')).to_be_hidden()
    page.click('#btn-tab-donaciones')
    page.fill('#buscar-donacion', 'TEST-ARCH-413')
    expect(page.locator('#tbody-donaciones')).to_contain_text('TEST-ARCH-413')
    page.click('#btn-tab-herramientas')
    for button in page.locator('#card-exportar-excel button').all():
        with page.expect_download() as download:
            button.click()
        assert download.value.suggested_filename.endswith('.xlsx')
        assert Path(download.value.path()).read_bytes()[:2] == b'PK'


def evidencia(page, nombre, locator=None):
    destino = os.getenv('CRM_EVIDENCIA')
    if destino:
        from PIL import Image
        carpeta = Path(destino)
        carpeta.mkdir(parents=True, exist_ok=True)
        for aviso in page.get_by_role('button', name='Cerrar notificación', exact=True).all():
            if aviso.is_visible():
                aviso.click()
        if locator:
            locator.evaluate("el => el.scrollIntoView({block: 'start', inline: 'nearest'})")
        captura = locator.screenshot(animations='disabled') if locator else page.screenshot(animations='disabled')
        Image.open(BytesIO(captura)).convert('RGB').save(carpeta / f'ampliacion-{nombre}.webp', quality=80)


def ampliacion(page):
    page.click('#btn-tab-dashboard')
    panel = page.locator('#dashboard-nuevos-donantes')
    expect(panel.locator('[data-resultado]')).to_contain_text('Período anterior')
    panel.locator('[data-indicador=actual]').focus()
    page.keyboard.press('Enter')
    expect(panel.locator('[data-lista] h4')).to_be_focused()
    busqueda = panel.get_by_role('searchbox', name='Nombre')
    busqueda.fill('Entidad Archivo')
    panel.get_by_role('button', name='Filtrar', exact=True).click()
    expect(panel.locator('tbody').last).to_contain_text('Entidad Archivo')
    panel.locator('[data-serie]').locator('xpath=..').locator('xpath=..').locator('summary').click()
    if os.getenv('CRM_EVIDENCIA'):
        page.set_viewport_size({'width': 1440, 'height': 1220})
        evidencia(page, 'registros', panel)
        page.set_viewport_size({'width': 1366, 'height': 850})
    panel.get_by_role('button', name='Entidad Archivo', exact=True).click()
    ficha = page.locator('#modal-detalle-donante')
    expect(ficha.locator('#detalle-conteo-donaciones')).to_have_text('1')
    ficha.get_by_label('Vista de donaciones').select_option('detalle')
    expect(ficha.get_by_role('table', name='').last).to_contain_text('TEST-ARCH-413')
    ficha.locator('select[name=moneda]').select_option('USD')
    ficha.get_by_role('button', name='Filtrar historial').click()
    expect(ficha.get_by_role('status').last).to_contain_text('No hay donaciones')
    ficha.locator('select[name=moneda]').select_option('COP')
    ficha.get_by_role('button', name='Filtrar historial').click()
    expect(ficha.get_by_role('table', name='').last).to_contain_text('TEST-ARCH-413')
    page.set_viewport_size({'width': 390, 'height': 932})
    page.emulate_media(color_scheme='dark')
    expect(page.locator('html')).to_have_attribute('data-theme', 'dark')
    ficha.locator('#detalle-historial-aportes').evaluate("el => el.scrollIntoView({block:'center'})")
    evidencia(page, 'historial-movil')
    assert ficha.evaluate('el => el.scrollWidth === el.clientWidth')
    page.keyboard.press('Escape')
    page.set_viewport_size({'width': 1366, 'height': 850})
    page.emulate_media(color_scheme='light')
    page.click('#btn-tab-herramientas')
    informes = page.locator('#informes-configurables')
    modulo = informes.get_by_role('combobox', name='Módulo', exact=True)
    expect(modulo.locator('option')).to_have_count(3)
    modulo.select_option('donaciones')
    expect(informes.locator('[data-hojas]')).to_contain_text('Totales por destinación')
    informes.get_by_label('Formato').select_option('csv')
    informes.get_by_label('Registros').select_option('filtrados')
    with page.expect_download() as csv:
        informes.get_by_role('button', name='Descargar informe').click()
    contenido = Path(csv.value.path()).read_text(encoding='utf-8-sig')
    assert 'Entidad Archivo' in contenido and 'Entidad Sintética' not in contenido
    assert 'Observaciones' not in contenido and 'TEST-ARCH-413' not in contenido
    informes.get_by_label('Registros').select_option('seleccionados')
    informes.get_by_role('searchbox', name='Buscar en la selección').fill('Entidad Archivo')
    informes.locator('[data-candidatos]').get_by_role('checkbox', name='Entidad Archivo').check()
    expect(informes.locator('[data-estado-seleccion]')).to_contain_text('1 seleccionados')
    with page.expect_download() as seleccionado:
        informes.get_by_role('button', name='Descargar informe').click()
    lineas = Path(seleccionado.value.path()).read_text(encoding='utf-8-sig').splitlines()
    assert len(lineas) == 2 and 'Entidad Archivo' in lineas[1]
    informes.get_by_label('Hoja para CSV').select_option('destinaciones')
    with page.expect_download() as agrupado:
        informes.get_by_role('button', name='Descargar informe').click()
    resumen_csv = Path(agrupado.value.path()).read_text(encoding='utf-8-sig')
    assert 'Destinación' in resumen_csv and 'Entidad Archivo' not in resumen_csv

    def descargar_libro():
        with page.expect_download() as excel:
            informes.get_by_role('button', name='Descargar informe').click()
        salida = subprocess.run(['node', '-e', """
            const x = require('xlsx');
            const fs = require('node:fs');
            const libro = x.read(fs.readFileSync(process.argv[1]));
            process.stdout.write(JSON.stringify(Object.fromEntries(libro.SheetNames.map(nombre =>
                [nombre, x.utils.sheet_to_json(libro.Sheets[nombre])]))));
        """, str(excel.value.path())], check=True, stdout=subprocess.PIPE)
        return json.loads(salida.stdout)

    informes.get_by_label('Formato').select_option('xlsx')
    expect(informes.get_by_label('Hoja para CSV')).to_be_hidden()
    libro = descargar_libro()
    assert list(libro) == ['Detalle de donaciones', 'Totales por destinación']
    assert libro['Detalle de donaciones'][0]['Nombre'] == 'Entidad Archivo'
    assert libro['Totales por destinación'][0]['Donaciones'] == 1
    modulo.select_option('donantes')
    directorio = descargar_libro()
    assert {r['Nombre'] for r in directorio['Nuevos en el período']} < {r['Nombre'] for r in directorio['Directorio']}
    assert 'Entidad Archivo' in {r['Nombre'] for r in directorio['Nuevos en el período']}
    assert all('Documento' not in fila for fila in directorio['Directorio'])
    modulo.select_option('seguimiento')
    seguimiento = descargar_libro()
    assert list(seguimiento) == ['Resumen por donante', 'Padrinos y aportes', 'Con aportes', 'Sin aportes']
    assert len(seguimiento['Resumen por donante']) == len(seguimiento['Con aportes']) + len(seguimiento['Sin aportes'])
    evidencia(page, 'exportacion', informes)

    page.get_by_role('button', name='Iniciar importación').click()
    asistente = page.locator('#asistente-importacion')
    asistente.get_by_label('¿Qué quieres importar?').select_option('actualizar')
    asistente.get_by_role('button', name='Continuar').click()
    with page.expect_download() as plantilla:
        asistente.get_by_role('button', name='Descargar plantilla XLSX').click()
    assert Path(plantilla.value.path()).read_bytes()[:2] == b'PK'
    asistente.get_by_role('button', name='Continuar').click()
    asistente.get_by_label('Archivo').set_input_files({
        'name': 'actualizar.csv', 'mimeType': 'text/csv',
        'buffer': b'Documento;Periodicidad;Estado\n999000882;Anual;Inactivo\n999000884;Mensual;Activo'
    })
    asistente.get_by_role('button', name='Continuar').click()
    expect(asistente.locator('h2')).to_contain_text('Correspondencia')
    asistente.get_by_role('button', name='Validar datos').click()
    expect(asistente.locator('h2')).to_contain_text('Validación')
    expect(asistente.get_by_role('table')).to_contain_text('El donante no existe')
    asistente.get_by_role('button', name='Continuar').click()
    expect(asistente.locator('ul')).to_contain_text('estado de Activo a Inactivo')
    evidencia(page, 'importacion', asistente)
    asistente.get_by_role('button', name='Continuar').click()
    asistente.get_by_role('button', name='Confirmar y guardar').click()
    expect(asistente.get_by_role('status')).to_contain_text('Marca la casilla')
    asistente.get_by_role('checkbox').check()
    asistente.get_by_role('button', name='Confirmar y guardar').click()
    expect(asistente).to_contain_text('Cambios aplicados: 1')
    with page.expect_download() as informe_errores:
        asistente.get_by_role('button', name='Descargar informe de errores (CSV)').click()
    assert 'El donante no existe' in Path(informe_errores.value.path()).read_text(encoding='utf-8-sig')
    asistente.get_by_role('button', name='Cerrar').click()
    page.click('#btn-tab-donantes')
    page.fill('#buscar-donante', '999000882')
    expect(page.locator('#tbody-donantes')).to_contain_text('Inactivo')


def importacion_combinada(page):
    page.click('#btn-tab-herramientas')
    asistente = page.locator('#asistente-importacion')
    continuar = asistente.get_by_role('button', name='Continuar', exact=True)

    def elegir_tipo():
        page.get_by_role('button', name='Iniciar importación').click()
        asistente.get_by_label('¿Qué quieres importar?').select_option('combinado')
        continuar.click()

    elegir_tipo()
    with page.expect_download() as plantilla:
        asistente.get_by_role('button', name='Descargar plantilla XLSX').click()
    archivo = subprocess.run(['node', '-e', """
        const x = require('xlsx');
        const fs = require('node:fs');
        const workbook = x.read(fs.readFileSync(process.argv[1]));
        for (const [nombre, filas] of [
          ['Donantes', [['Alta Combinada Sintética', '00000199', 'Natural', 'Padrino']]],
          ['Donaciones', [
            ['00000199', '2026-02-01', 25, 'USD', 'Transferencia', 'General', 'SINT-COMBINADA'],
            ['00000199', '2026-02-01', 25, 'USD', 'Transferencia', 'General', 'SINT-COMBINADA']
          ]]
        ]) x.utils.sheet_add_aoa(workbook.Sheets[nombre], filas, { origin: 'A2' });
        process.stdout.write(x.write(workbook, { bookType: 'xlsx', type: 'buffer' }));
    """, str(plantilla.value.path())], check=True, stdout=subprocess.PIPE).stdout

    def guardar_lote(nuevas):
        continuar.click()
        asistente.get_by_label('Archivo').set_input_files({
            'name': 'lote-sintetico.xlsx', 'mimeType': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            'buffer': archivo
        })
        continuar.click()
        asistente.get_by_role('button', name='Validar datos').click()
        expect(asistente).to_contain_text('3 filas elegibles')
        continuar.click()
        expect(asistente).to_contain_text('Coincide con otra donación')
        continuar.click()
        asistente.get_by_label('Referencia del lote (opcional)').fill('EJEMPLO-COMBINADO')
        asistente.get_by_role('checkbox').check()
        asistente.get_by_role('button', name='Confirmar y guardar').click()
        expect(asistente).to_contain_text(f'Altas confirmadas: 1 ({nuevas} nuevas)')
        expect(asistente).to_contain_text('Donaciones confirmadas: 2')
        asistente.get_by_role('button', name='Cerrar').click()

    guardar_lote(1)
    elegir_tipo()
    guardar_lote(0)
    page.click('#btn-tab-donaciones')
    page.fill('#buscar-donacion', 'SINT-COMBINADA')
    expect(page.locator('#tbody-donaciones tr')).to_have_count(2)


def roles(browser):
    for role in ['lector', '1234567890']:
        page = page_for(browser)
        login(page, role)
        expect(page.locator('#btn-tab-usuarios')).to_be_hidden()
        expect(page.locator('#btn-tab-auditoria')).to_be_hidden()
        page.click('#btn-tab-donantes')
        assert page.is_visible('#btn-nuevo-donante') == (role != 'lector')
        assert page.is_visible('#btn-tab-herramientas') == (role != 'lector')
        page.click('#btn-abrir-tutorial')
        expect(page.locator('[data-tutorial-seccion="usuarios"]')).to_have_count(0)
        if role == 'lector':
            page.click('[data-tutorial-seccion="seguimiento"]')
            for step in range(1, 5):
                expect(page.locator('.tutorial-step-counter')).to_contain_text(f'Paso {step} de 4')
                if step < 4:
                    page.keyboard.press('ArrowRight')
            # Al cambiar la subpestaña se oculta el objetivo anterior. Su último
            # reajuste diferido no debe ocultar el paso de donantes ocasionales.
            page.wait_for_timeout(350)
            ring = page.locator('#tutorial-spotlight-ring')
            assert ring.is_visible()
            target = page.locator('#btn-subtab-ocasionales').bounding_box()
            assert abs(ring.bounding_box()['x'] - target['x']) < 8
        page.close()


if __name__ == '__main__':
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path='/usr/bin/chromium')
        page = page_for(browser)
        for test in (appearance, navigation, operations, imports, ampliacion, importacion_combinada, logout):
            test(page)
            print(test.__name__, 'OK', flush=True)
        loading_and_errors(browser)
        print('loading_and_errors OK', flush=True)
        roles(browser)
        print('roles OK')
        browser.close()
