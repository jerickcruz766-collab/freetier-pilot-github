"""Exercise the unpacked Chrome extension using an isolated ChromeDriver profile."""

import argparse
import json
from pathlib import Path
import tempfile
from zipfile import ZIP_DEFLATED, ZipFile

from webdriver_support import ENTER, TAB, launch_browser, require, wait_until

ROOT = Path(__file__).resolve().parents[1]


def cdp(browser, command, **parameters):
    return browser.call("/goog/cdp/execute", {"cmd": command, "params": parameters})


def panel_url(browser):
    browser.call("/url", {"url": "chrome://extensions/"})
    js = """
        const view = document.querySelector('extensions-manager')?.shadowRoot
          ?.querySelector('extensions-item-list')?.shadowRoot;
        return Array.from(view?.querySelectorAll('extensions-item') ?? [])
          .find((item) => item.data?.name === 'FreeTier Pilot')?.data?.id ?? null;
    """
    wait_until(lambda: browser.js(js), "Chrome no registró FreeTier Pilot.")
    return "chrome-extension://" + browser.js(js) + "/sidepanel.html"


def visible(browser, selector):
    return browser.js("return Boolean(document.querySelector(arguments[0]).getClientRects().length);", selector)


def field(browser, identifier, value):
    browser.js("""
        const input = document.getElementById(arguments[0]);
        input.value = arguments[1];
        input.dispatchEvent(new Event('input', { bubbles: true }));
    """, identifier, value)


def status(browser, text):
    wait_until(lambda: text in browser.value("status"), f"No apareció el estado {text}.")


def report(browser, text):
    wait_until(lambda: text in browser.value("checks"), f"No apareció en el informe {text}.")


def confirm(browser, selector):
    browser.click(selector)
    browser.call("/alert/accept", {})


def create(browser, recipe):
    button = "[data-new=create]"
    if visible(browser, "#resume-draft") or browser.js("return !document.querySelector('#home-button').hidden"):
        browser.click("#home-button")
    # A project from the previous scenario can leave a draft in this window.
    has_draft = browser.call("/execute/async", {"script": """
      const done = arguments[arguments.length - 1];
      chrome.storage.session.get(null).then((drafts) => done(Object.keys(drafts).length > 0));
    """, "args": []})
    if has_draft:
        confirm(browser, button)
    else:
        browser.click(button)
    if recipe != "lista":
        browser.js("""
            const recipe = document.querySelector('#recipe');
            recipe.value = arguments[0]; recipe.dispatchEvent(new Event('change'));
        """, recipe)


def first_use(browser):
    browser.key(TAB)
    require(browser.js("return document.activeElement.dataset.new") == "create", "Crear no fue la primera acción al tabular.")
    browser.key(ENTER)
    browser.expect_focus("task-title")
    browser.press_button("compile")
    browser.expect_focus("brief")
    require("cinco nombres" in browser.value("brief"), "El primer encargo no fue una lista.")
    browser.press_button("copy-brief")
    wait_until(lambda: browser.value("status") == "Texto copiado." or visible(browser, "#copy-dialog"),
               "La acción de copiar no terminó.")
    native = browser.value("status") == "Texto copiado."
    if not native:
        browser.click("#copy-done")

    browser.js("""
        Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
            writeText: () => Promise.reject(new Error('Sin portapapeles en esta prueba')),
        } });
    """)
    browser.click("#copy-brief")
    wait_until(lambda: visible(browser, "#copy-dialog"), "No apareció la copia manual.")
    browser.expect_focus("copy-preview")
    require(browser.js("return document.querySelector('#copy-preview').selectionEnd") == len(browser.value("brief")),
            "La copia manual no seleccionó todas las instrucciones.")
    browser.click("#copy-done")

    field(browser, "budget", "2")
    browser.click("#sent")
    status(browser, "Envío anotado")
    require("1 de 2" in browser.value("turns"), "El límite personal no registró el envío.")
    field(browser, "response", "1. La Comunidad de Lectura Eterna\n2. Café y Capítulos\n3. Páginas del Parque\n4. Historias al Anochecer")
    browser.click("#import-text")
    report(browser, "Por corregir")
    require(browser.value("checks").count("Por corregir") == 3, "La lista inválida debe detectar los tres fallos.")
    require("Pendiente · Revisión humana" in browser.value("checks"), "Se perdió la revisión humana pendiente.")
    browser.expect_focus("report-title")
    browser.click("#repair-preview summary")
    require("primer fallo comprobado" in browser.value("repair-message"), "Faltó el mensaje de reparación.")
    browser.js("document.querySelector('#repair-check').focus()")
    browser.key("\ue015")
    browser.key("\ue015")
    browser.key(TAB)
    require(browser.js("return document.querySelector('#repair-check').selectedIndex") == 2,
            "El teclado no seleccionó el segundo fallo.")
    require("fallo seleccionado" in browser.value("repair-message"), "No cambió la reparación al elegir un fallo.")
    browser.click("#sent-repair")
    status(browser, "Envío anotado")
    require("2 de 2" in browser.value("turns"), "El envío de reparación no se registró.")
    field(browser, "response", "1. Club del Parque\n2. Letras Compartidas\n3. Café y Capítulos\n4. Club del Margen\n5. Historias al Anochecer")
    require(visible(browser, "#response-draft"), "El informe anterior no se identificó como tal.")
    browser.click("#import-text")
    report(browser, "Cumple")
    require(browser.value("summary") == "3 de 3 comprobaciones aplicadas cumplen.", "No se validaron las tres reglas de la segunda lista.")
    require(not visible(browser, "#response-draft"), "No se actualizó el informe al comprobar la lista nueva.")
    require(not visible(browser, "#repair-check"), "La selección de reparaciones siguió visible con todo aprobado.")
    browser.click("#verification-comparison summary")
    require(browser.value("comparison-changes").count("Corregido.") == 3, "La comparación no reconoció las tres correcciones.")
    print(f"Crear con teclado, reparación, turnos y copia manual OK. Clipboard API: {'OK' if native else 'fallback'}.", flush=True)


def web_recipes(browser, build):
    examples = {
        "aplicacion": '<form><label for="task">Tarea</label><input id="task" required></form><ul id="tasks"></ul>',
        "marketing": '<a href="#menu">Menú</a><section id="menu">Pan de masa madre</section>',
        "comunidad": '<a href="#actividades">Actividades</a><section id="actividades">Sábado en la plaza</section>',
    }
    for recipe, body in examples.items():
        create(browser, recipe)
        browser.click("#compile")
        require("id=" in browser.value("brief"), f"El brief de {recipe} no incluye el contrato de la receta.")
        html = "<!doctype html><h1>Ejemplo</h1>" + body
        if recipe == "marketing":
            # Imported content remains inert, even during a simulation.
            html += '<script>top.__pilot_candidate_ran = true; fetch("https://example.invalid/")</script>'
            html += '<img src="https://example.invalid/pilot.png" onerror="top.__pilot_candidate_ran = true">'
        if recipe == "comunidad":
            bundle = build / "ejemplo.zip"
            with ZipFile(bundle, "w", ZIP_DEFLATED) as archive:
                archive.writestr("index.html", html + '<link rel="stylesheet" href="style.css">')
                archive.writestr("style.css", "h1 { color: blue; }")
            browser.type_text("#candidate", str(bundle))
        else:
            field(browser, "response", html)
            browser.click("#import-text")
        report(browser, "Cumple · Estática")
        if recipe == "marketing":
            report(browser, "Por corregir · Estática")
        browser.click("#simulate")
        wait_until(lambda: "· Simulación" in browser.value("checks"), f"No terminó la simulación {recipe}.")
        report(browser, "Cumple · Simulación")
        require("Pendiente · Revisión humana" in browser.value("checks"), f"La simulación ocultó la revisión humana de {recipe}.")
        require(not browser.js("return Boolean(window.__pilot_candidate_ran);"), "El contenido importado alteró el panel.")
        status(browser, "Respuesta importada")
        if recipe == "marketing":
            field(browser, "response", "<!doctype html><p>Ejemplo</p>" + body)
            browser.click("#import-text")
            report(browser, "Por corregir · Estática")
            browser.click("#verification-comparison summary")
            changes = browser.value("comparison-changes")
            for label in ("Corregido.", "Volvió a fallar.", "Pendiente de volver a comprobar."):
                require(label in changes, f"Falta el estado {label} al comparar las versiones de marketing.")
            require("encabezado principal" in browser.value("verification-next"), "No se priorizó el encabezado perdido.")
        print(f"Receta {recipe}: importación, informe y simulación OK.", flush=True)


def repair_and_resume(browser, url, directory):
    browser.click("#home-button")
    confirm(browser, "[data-new=repair]")
    browser.click("#compile")
    status(browser, "Escribe el objetivo")
    original = directory / "index.html"
    original.write_text("<!doctype html><p>Mi sitio</p>", encoding="utf-8")
    browser.type_text("#baseline", str(original))
    status(browser, "Archivos originales importados")
    field(browser, "goal", "Mi sitio personal")
    field(browser, "criterion", "Muestra el título")
    field(browser, "problem", "Falta el título principal")
    browser.click("#compile")
    require("<p>Mi sitio</p>" in browser.value("brief"), "El brief de reparación perdió el original.")
    field(browser, "response", "<!doctype html><h1>Mi sitio</h1>")
    browser.click("#import-text")
    report(browser, "Cumple")
    field(browser, "notes", "Prueba de reapertura")

    browser.click("#home-button")
    browser.click("#continue")
    browser.click("#resume-draft")
    require(browser.value("notes") == "Prueba de reapertura", "Continuar perdió el borrador activo.")
    browser.call("/url", {"url": "about:blank"})
    browser.call("/url", {"url": url})
    wait_until(lambda: visible(browser, "#work"), "No se restauró el borrador en la misma ventana.")
    require(browser.value("notes") == "Prueba de reapertura", "Se perdieron las notas al reabrir.")

    confirm(browser, "#save")
    status(browser, "Proyecto guardado")
    browser.click("#export")
    require("<h1>Mi sitio</h1>" in browser.value("share-preview"), "Faltó el artefacto en la vista previa Markdown.")
    browser.js("""
      const format = document.querySelector('#share-format');
      format.value = 'compact'; format.dispatchEvent(new Event('change'));
    """)
    compact = browser.value("share-preview")
    require("Resumen para continuar en otro chat" in compact, "Faltó el resumen compacto.")
    require("Pendiente (Revisión humana)" in compact, "El resumen perdió la prueba manual.")
    require("Prueba de reapertura" in compact and "<h1>" not in compact, "El resumen debe conservar las notas sin los archivos.")
    browser.js("""
      const format = document.querySelector('#share-format');
      format.value = 'json'; format.dispatchEvent(new Event('change'));
    """)
    capsule = json.loads(browser.value("share-preview"))
    require(capsule["schema_version"] == 1, "No se exportó la versión de cápsula.")
    cdp(browser, "Page.setDownloadBehavior", behavior="allow", downloadPath=str(directory))
    browser.click("#share-download")
    downloaded = directory / "pilot-capsula.json"
    wait_until(downloaded.is_file, "No se descargó la cápsula JSON.")
    require(json.loads(downloaded.read_text(encoding="utf-8")) == capsule, "La cápsula descargada difiere de la vista previa.")
    browser.click("#share-close")
    confirm(browser, "#discard")
    status(browser, "Proyecto borrado")
    browser.click("#continue")
    wait_until(lambda: "Todavía no hay" in browser.value("saved-list"), "El proyecto borrado siguió visible en IndexedDB.")
    browser.type_text("#capsule", str(downloaded))
    wait_until(lambda: visible(browser, "#work"), "No se reabrió la cápsula.")
    require(browser.value("notes") == "Prueba de reapertura", "La cápsula perdió las notas.")
    report(browser, "Pendiente · Revisión humana")
    print("Reparar y continuar: original, borrador, guardado, exportación, borrado e importación OK.", flush=True)


def practice(browser):
    browser.click("#home-button")
    confirm(browser, "[data-new=practice]")
    report(browser, "Por corregir · Estática")
    browser.expect_focus("report-title")
    browser.click("#correct-practice")
    report(browser, "Cumple · Estática")
    require(browser.value("summary") == "3 de 3 comprobaciones aplicadas cumplen.", "Práctica incompleta.")
    print("Practicar: tres fallos y tres comprobaciones aprobadas tras cargar la corrección.", flush=True)


def network_and_layout(browser):
    for width in (320, 640):
        cdp(browser, "Emulation.setDeviceMetricsOverride", width=width, height=950, deviceScaleFactor=1, mobile=False)
        require(browser.js("""
          const content = document.querySelector('main');
          return document.documentElement.scrollWidth <= innerWidth && content.scrollWidth <= content.clientWidth;
        """), f"Hay desborde horizontal a {width}px.")
    cdp(browser, "Emulation.setEmulatedMedia", features=[{"name": "forced-colors", "value": "active"}])
    require(browser.js("return matchMedia('(forced-colors: active)').matches;"), "No se activó contraste forzado.")
    ax_tree = cdp(browser, "Accessibility.getFullAXTree")["nodes"]
    semantics = {(node.get("role", {}).get("value"), node.get("name", {}).get("value")) for node in ax_tree}
    for role, name in [("heading", "Practica sin chat"), ("heading", "Informe"), ("textbox", "Pega la respuesta de tu chat")]:
        require((role, name) in semantics, f"El árbol de accesibilidad no expone {role}: {name}.")
    messages = [json.loads(item["message"])["message"] for item in browser.call("/log", {"type": "performance"})]
    external = [
        message["params"]["request"]["url"] for message in messages
        if message["method"] == "Network.requestWillBeSent"
        and message["params"]["request"]["url"].startswith(("https:", "http:"))
    ]
    require(not external, f"Se registraron solicitudes HTTP/HTTPS: {external}")
    severe = [item["message"] for item in browser.call("/log", {"type": "browser"}) if item["level"] == "SEVERE"]
    require(not severe, f"Errores de consola: {severe}")
    print("0 solicitudes HTTP/HTTPS, 0 errores graves y sin desborde horizontal a 320/640 px.", flush=True)


def native_panel(browser, url):
    before = {target["targetId"] for target in cdp(browser, "Target.getTargets")["targetInfos"]}
    browser.click("#home-button")
    browser.call("/execute/async", {"script": """
      const done = arguments[arguments.length - 1];
      chrome.windows.getCurrent().then(({id}) => {
        const button = document.createElement('button');
        button.id = 'open-native-panel';
        button.textContent = 'Abrir panel nativo';
        button.addEventListener('click', () => {
          chrome.sidePanel.open({windowId: id}).then(
            () => button.dataset.open = 'true',
            (error) => button.dataset.error = error.message);
        });
        document.querySelector('#home').prepend(button);
        done(true);
      });
    """, "args": []})
    browser.click("#open-native-panel")
    wait_until(lambda: browser.js("return document.querySelector('#open-native-panel').dataset.open === 'true'"),
               "Chrome no abrió el panel lateral desde la acción de prueba.")
    wait_until(lambda: any(target["url"] == url and target["targetId"] not in before
                           for target in cdp(browser, "Target.getTargets")["targetInfos"]),
               "Chrome no creó el contexto del panel nativo.")
    print("El gesto de usuario abrió el panel lateral nativo de Chrome.", flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chrome", nargs=2, required=True, metavar=("NAVEGADOR", "DRIVER"), type=Path)
    parser.add_argument("--build", type=Path, default=ROOT / ".output" / "chrome-mv3")
    args = parser.parse_args()
    require((args.build / "manifest.json").is_file(), "Compila primero la extensión.")
    with tempfile.TemporaryDirectory(prefix="freetier-pilot-") as folder:
        directory = Path(folder)
        chrome, driver = (path.resolve() for path in args.chrome)
        with launch_browser("chrome", chrome, driver, directory, extension=args.build.resolve()) as browser:
            url = panel_url(browser)
            browser.call("/url", {"url": url})
            wait_until(lambda: browser.call("/execute/async", {"script": """
                const done = arguments[arguments.length - 1];
                chrome.sidePanel.getPanelBehavior().then((behavior) => done(behavior.openPanelOnActionClick));
            """, "args": []}), "La acción de extensión no está vinculada al panel.")
            first_use(browser)
            web_recipes(browser, directory)
            repair_and_resume(browser, url, directory)
            practice(browser)
            network_and_layout(browser)
            native_panel(browser, url)


if __name__ == "__main__":
    main()
