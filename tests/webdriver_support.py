"""Drive a temporary browser profile for the extension smoke test."""

import contextlib
import json
import socket
import subprocess
import tempfile
import time
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener

TAB, ENTER = "\ue004", "\ue007"


class SmokeFailure(Exception):
    """An expected browser outcome did not occur."""


def require(condition, message):
    if not condition:
        raise SmokeFailure(message)


def wait_until(condition, message, timeout=6):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if condition():
            return
        time.sleep(0.1)
    raise SmokeFailure(message)


class Browser:
    def __init__(self, url):
        self.url = url
        self.session = ""
        self.opener = build_opener(ProxyHandler({}))

    def call(self, path, data=None, method=None):
        body = json.dumps(data).encode() if data is not None else None
        request = Request(
            self.url + self.session + path, body,
            {"Content-Type": "application/json"}, method=method,
        )
        try:
            with self.opener.open(request, timeout=35) as response:
                return json.load(response)["value"]
        except HTTPError as error:
            detail = json.load(error).get("value", {})
            raise SmokeFailure(f"WebDriver {path}: {detail.get('message', error.reason)}") from error

    def navigate(self, path):
        self.call("/url", {"url": path.as_uri()})

    def js(self, script, *args):
        return self.call("/execute/sync", {"script": script, "args": args})

    def element(self, selector):
        result = self.call("/element", {"using": "css selector", "value": selector})
        return result["element-6066-11e4-a52e-4f735466cecf"]

    def click(self, selector):
        self.call(f"/element/{self.element(selector)}/click", {})

    def type_text(self, selector, text):
        self.call(f"/element/{self.element(selector)}/value", {"text": text})

    def key(self, *keys):
        down = [{"type": "keyDown", "value": key} for key in keys]
        up = [{"type": "keyUp", "value": key} for key in reversed(keys)]
        self.call("/actions", {"actions": [{"type": "key", "id": "pilot", "actions": down + up}]})

    def value(self, identifier):
        return self.js(
            "const field = document.getElementById(arguments[0]); return field.value ?? field.textContent;",
            identifier,
        )

    def focus(self):
        return self.js("return document.activeElement.id;")

    def expect_focus(self, identifier):
        wait_until(lambda: self.focus() == identifier, f"El foco no llegó a {identifier}.")

    def press_button(self, identifier):
        for _ in range(30):
            if self.focus() == identifier:
                self.key(ENTER)
                return
            self.key(TAB)
        raise SmokeFailure(f"El teclado no alcanzó {identifier}.")


@contextlib.contextmanager
def launch_browser(engine, executable, driver, downloads, extension=None, headless=True):
    with socket.socket() as listener:
        listener.bind(("127.0.0.1", 0))
        port = listener.getsockname()[1]
    browser = Browser(f"http://127.0.0.1:{port}")
    if engine == "chrome":
        options = {"binary": str(executable), "args": [
            "--no-first-run", "--disable-background-networking",
            "--window-size=1280,900",
        ]}
        if headless:
            options["args"].append("--headless=new")
        capabilities = {"browserName": engine, "goog:chromeOptions": options}
        if extension is not None:
            options["args"].append(f"--load-extension={extension}")
            capabilities["goog:loggingPrefs"] = {"browser": "ALL", "performance": "ALL"}
            capabilities["unhandledPromptBehavior"] = "ignore"
    else:
        options = {"binary": str(executable), "args": ["-headless"], "prefs": {
            "browser.download.folderList": 2,
            "browser.download.dir": str(downloads),
            "browser.download.useDownloadDir": True,
            "browser.helperApps.neverAsk.saveToDisk": "text/html",
        }}
        capabilities = {"browserName": engine, "moz:firefoxOptions": options}

    def driver_ready():
        if process.poll() is not None:
            raise SmokeFailure(f"{driver.name} terminó con código {process.returncode}.")
        try:
            return browser.call("/status")["ready"]
        except URLError:
            return False

    with tempfile.TemporaryFile() as log:
        process = subprocess.Popen([str(driver), f"--port={port}"], stdout=log, stderr=log)
        try:
            wait_until(driver_ready, f"{driver.name} no inició.", timeout=10)
            session = browser.call("/session", {"capabilities": {"alwaysMatch": capabilities}})
            browser.session = "/session/" + session["sessionId"]
            print(f"{engine} {session['capabilities']['browserVersion']}", flush=True)
            if engine == "chrome":
                browser.call("/goog/cdp/execute", {
                    "cmd": "Page.setDownloadBehavior",
                    "params": {"behavior": "allow", "downloadPath": str(downloads)},
                })
            yield browser
        except (OSError, SmokeFailure) as error:
            log.seek(0)
            diagnostics = log.read().decode("utf-8", errors="replace").strip()
            if diagnostics:
                error.add_note(diagnostics[-2400:])
            raise
        finally:
            try:
                if browser.session:
                    browser.call("", method="DELETE")
            except (OSError, SmokeFailure):
                pass
            if process.poll() is None:
                process.terminate()
                process.wait(timeout=10)
