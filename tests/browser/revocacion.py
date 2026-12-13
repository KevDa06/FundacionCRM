"""Chromium con Auth, Edge y PostgREST del runner local y cuentas efímeras."""

from playwright.sync_api import sync_playwright, expect
import os
import secrets
import datetime
import time
import json
import re
from pathlib import Path
from zipfile import ZipFile

url = os.environ["TEST_SUPABASE_URL"]
assert re.fullmatch(r"http://127\.0\.0\.1:\d+", url)
app = os.environ["CRM_APP"]
assert re.fullmatch(r"http://127\.0\.0\.1:\d+", app)
with sync_playwright() as p:
    api = p.request.new_context(
        base_url=url, extra_http_headers={"apikey": os.environ["TEST_SUPABASE_ANON_KEY"]}
    )
    assert api.get("/instance", max_redirects=0).text() == os.environ["CRM_INSTANCE"]

    def login(email, pwd):
        res = api.post(
            "/auth/v1/token?grant_type=password",
            max_redirects=0,
            data={"email": email, "password": pwd},
        )
        assert res.ok, res.status
        return {"Authorization": "Bearer " + res.json()["access_token"]}

    admin = login(os.environ["TEST_ADMIN_EMAIL"], os.environ["TEST_ADMIN_PASSWORD"])

    def post(path, body):
        res = api.post(
            path, max_redirects=0, headers={**admin, "Prefer": "return=representation"}, data=body
        )
        assert res.ok, (path, res.status, res.json().get("code"))
        return res.json()

    def edge(**body):
        return post("/functions/v1/gestion-usuarios", body)

    doc = "crm" + secrets.token_hex(4)
    email = doc + "@crm.example.org"
    pwd = secrets.token_hex(16)
    target = edge(
        accion="crear", rol="admin", documento=doc, email=email, password=pwd, nombre="Persona prueba"
    )["id"]
    today = datetime.date.today()
    mark = "Dato" + doc
    row = post(
        "/rest/v1/donantes",
        dict(
            nombre=mark,
            periodicidad="Mensual",
            fecha_nac=today.replace(year=2000).isoformat(),
            fecha_registro="2020-01-01",
        ),
    )[0]
    post(
        "/rest/v1/recordatorios_donacion",
        dict(donante_id=row["id"], fecha_recordatorio=today.isoformat()),
    )
    post("/rest/v1/destinaciones", dict(nombre=mark))
    post(
        "/rest/v1/donaciones",
        dict(donante_id=row["id"], monto=77, moneda_aporte="COP", fecha="2020-01-02", destinacion=mark),
    )
    browser = p.chromium.launch(executable_path="/usr/bin/chromium")
    page = browser.new_page()
    page.set_default_timeout(6000)
    page.add_init_script(
        "localStorage.setItem('fundacion_custom_supabase_url',location.origin); localStorage.setItem('fundacion_custom_supabase_key',"
        + json.dumps(os.environ["TEST_SUPABASE_ANON_KEY"])
        + ")"
    )
    offline = False
    firma_anterior = False

    def forward(route):
        req = route.request
        if not req.url.startswith(app + "/"):
            return route.abort()
        path = req.url[len(app) :]
        if path.startswith(("/auth/", "/rest/", "/functions/")):
            if firma_anterior and path == "/rest/v1/rpc/listar_informe_crm" and "p_filtros" in req.post_data_json:
                return route.fulfill(status=404, json={"code": "PGRST202", "message": "Firma desconocida"})
            if offline and "/rpc/current_user_role" in path:
                return route.fulfill(status=503, json={"message": "temporal"})
            return route.fulfill(response=route.fetch(url=url + path, max_redirects=0))
        return route.continue_()

    page.route("**/*", forward)
    errors = []
    page.on("pageerror", lambda e: errors.append(e.name))
    page.goto(app)
    page.wait_for_function("typeof window.verificarPassword==='function'")

    def entrar():
        page.fill("#input-documento", email)
        page.fill("#input-password", pwd)
        page.click("#btn-desbloquear-crm")
        expect(page.locator("#modal-resumen-inicio")).to_be_visible()
        page.keyboard.press("Escape")

    entrar()
    page.click("#btn-tab-donantes")
    page.fill("#buscar-donante", mark)
    page.click("#btn-tab-herramientas")
    informes = page.locator("#informes-configurables [data-exportar]")
    descargar = informes.get_by_role("button", name="Descargar informe")
    formato = informes.get_by_label("Formato")
    alcance = informes.get_by_label("Registros")

    firma_anterior = True
    with page.expect_download() as excel:
        descargar.click()
    with ZipFile(excel.value.path()) as libro:
        hojas = libro.read("xl/workbook.xml").decode()
        assert 'name="Directorio"' in hojas and 'name="Nuevos en el período"' in hojas
    alcance.select_option("filtrados")
    descargar.click()
    expect(informes.locator("[role=status]")).to_contain_text("actualización de informes")

    firma_anterior = False
    formato.select_option("csv")
    with page.expect_download() as csv:
        descargar.click()
    filas = Path(csv.value.path()).read_text(encoding="utf-8-sig").splitlines()
    assert len(filas) == 2 and mark in filas[1]
    page.click("#btn-tab-donantes")
    page.fill("#buscar-donante", "")
    print("Descargas autenticadas de XLSX y CSV verificadas")
    for tab, extra, selector in [
        ("donantes", None, "donantes"),
        ("donaciones", None, "donaciones"),
        ("seguimiento", "#btn-vista-nodonaron", "seguimiento-donantes"),
        ("cumpleanos", None, "cumpleanos"),
        ("alertas", None, "alertas"),
        ("alertas", "#btn-subtab-alertas-recordatorios", "recordatorios"),
        ("herramientas", None, None),
        ("usuarios", None, None),
        ("auditoria", None, None),
    ]:
        page.click("#btn-tab-" + tab)
        if extra:
            page.click(extra)
        if selector:
            expect(page.locator("#tbody-" + selector)).to_contain_text(mark)
    expect(page.locator("#tbody-usuarios")).to_contain_text("Persona prueba")
    expect(page.locator("#tbody-auditoria")).to_contain_text("donantes")
    offline = True
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(page.locator("#verificacion-acceso")).to_be_visible()
    expect(page.locator("#application")).to_be_hidden()
    offline = False
    page.evaluate("window.dispatchEvent(new Event('online'))")
    expect(page.locator("#tab-auditoria")).to_be_visible()
    # Retener una respuesta real, ya descargada, para simular una entrega tardía
    # incluso si se aborta el transporte. Queda un diálogo con nombre y borrador.
    page.evaluate(
        """id => {
        window.abrirModalProgramarRecordatorio(id);
        const original = window.fetch;
        window.fetch = async (input, init) => {
            const res = await original(input, init);
            if (new URL(input.url ?? input).pathname !== '/rest/v1/donantes' ||
                !init?.signal || window.signalAnterior) return res;
            window.signalAnterior = init.signal;
            const body = await res.text();
            await new Promise(resolve => { window.entregar = resolve; });
            return new Response(body, { status: res.status, headers: res.headers });
        };
        window.cargaAnterior = window.cargarDatosSupabase();
    }""",
        row["id"],
    )
    expect(page.locator("#titulo-modal-recordatorio")).to_contain_text(mark)
    page.fill("#recordatorio-nota", mark)
    page.wait_for_function("typeof window.entregar==='function' && window.signalAnterior instanceof AbortSignal")
    edge(accion="cambiar_estado", userId=target, activo=False)
    start = time.monotonic()
    expect(page.locator("#input-documento")).to_be_visible(timeout=14000)
    print("Bloqueo automático en %.2f s" % (time.monotonic() - start))
    expect(page.locator("#login-error-msg")).to_contain_text("desactivada")
    assert page.evaluate("window.signalAnterior.aborted")
    page.evaluate("() => { window.entregar(); return window.cargaAnterior; }")
    expect(page.locator("#recordatorio-nota")).to_have_value("")
    assert page.evaluate(
        """async mark => {
        const {store}=await import('/src/state/store.js');
        const auth=await import('/src/services/auth.js');
        const {supabaseClient}=await import('/src/services/supabase.js');
        return !auth.getUsuarioActual() && !(await supabaseClient.auth.getSession()).data.session &&
            !store.chartRecaudacionInstance && !store.chartMediosPagoInstance &&
            !JSON.stringify(store).includes(mark) && !document.body.innerHTML.includes(mark) &&
            !document.body.innerHTML.includes('Persona prueba') &&
            [...document.querySelectorAll('tbody')].every(el => !el.textContent.trim());
    }""",
        mark,
    )
    edge(accion="cambiar_estado", userId=target, activo=True)
    page.reload()
    page.wait_for_function("typeof window.verificarPassword==='function'")
    expect(page.locator("#input-documento")).to_be_visible()
    entrar()
    page.click("#btn-tab-usuarios")
    expect(page.locator("#tbody-usuarios")).to_contain_text("Persona prueba")
    edge(accion="cambiar_rol", userId=target, nuevoRol="lector")
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(page.locator("#header-user-role")).to_have_text("LECTOR")
    expect(page.locator("#btn-tab-usuarios")).to_be_hidden()
    expect(page.locator("#btn-tab-herramientas")).to_be_hidden()
    expect(page.locator("#tbody-usuarios")).to_be_empty()
    expect(page.locator("#tab-dashboard")).to_be_visible()
    # Repetir con cierre global en otra sesión y un token aún no caducado.
    other = login(email, pwd)
    assert api.post("/auth/v1/logout?scope=global", headers=other, max_redirects=0).ok
    page.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(page.locator("#input-documento")).to_be_visible()
    expect(page.locator("#login-error-msg")).to_contain_text("sesión")
    expect(page.locator("#login-error-msg")).not_to_contain_text("desactivada")
    assert not errors, errors
    print("Limpieza, reconexión, reactivación y cambio de permisos OK")
    browser.close()
