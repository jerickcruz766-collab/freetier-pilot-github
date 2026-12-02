"""Install the OpenAI plugin and call its tools through Codex app-server."""

import argparse
import json
import os
from pathlib import Path
from queue import Empty, Queue
import subprocess
import tempfile
from threading import Thread
import time
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]
RELEASE = json.loads((ROOT / "apps/desktop/release.json").read_text(encoding="utf-8"))
PACKAGE = ROOT / ".output/desktop" / f"FreeTier-Pilot-{RELEASE['version']}-openai-desktop.zip"
MARKET = "pilot-desktop-test"
NAME = RELEASE["name"]
TOOLS = {"preview_brief", "verify_artifact", "preview_capsule", "get_task_status"}


def install(binary, env, workspace):
    plugin = workspace / "plugins" / NAME
    plugin.mkdir(parents=True)
    with ZipFile(PACKAGE) as archive:
        for entry in archive.infolist():
            target = (plugin / entry.filename).resolve()
            if not target.is_relative_to(plugin):
                raise RuntimeError("El ZIP contiene una ruta ajena al paquete de prueba.")
        archive.extractall(plugin)
    catalog = workspace / ".agents" / "plugins" / "marketplace.json"
    catalog.parent.mkdir(parents=True)
    catalog.write_text(json.dumps({"name": MARKET, "plugins": [{
        "name": NAME,
        "source": {"source": "local", "path": "./plugins/" + NAME},
        "policy": {"installation": "AVAILABLE", "authentication": "ON_INSTALL"},
    }]}), encoding="utf-8")
    for command in [("marketplace", "add", str(workspace)), ("add", f"{NAME}@{MARKET}")]:
        subprocess.run([binary, "plugin", *command], env=env, cwd=workspace,
                       check=True, timeout=45, capture_output=True, text=True, encoding="utf-8")


class Connection:
    def __init__(self, process):
        self.process = process
        self.messages = Queue()
        self.identifier = 0
        Thread(target=self.read, daemon=True).start()

    def read(self):
        for row in self.process.stdout:
            self.messages.put(json.loads(row))
        self.messages.put(None)

    def send(self, message):
        self.process.stdin.write(json.dumps({"jsonrpc": "2.0", **message}) + "\n")
        self.process.stdin.flush()

    def call(self, method, params):
        self.identifier += 1
        self.send({"id": self.identifier, "method": method, "params": params})
        deadline = time.monotonic() + 30
        while time.monotonic() < deadline:
            try:
                message = self.messages.get(timeout=max(0.1, deadline - time.monotonic()))
            except Empty:
                break
            if message is None:
                raise RuntimeError("Codex app-server terminó antes de responder.")
            if message.get("id") == self.identifier and message.get("method") is None:
                if "error" in message:
                    raise RuntimeError(f"{method}: {message['error']}")
                return message["result"]
        raise TimeoutError(method)


def exercise(connection, workspace):
    connection.call("initialize", {
        "clientInfo": {"name": "pilot-desktop-test", "version": RELEASE["version"]},
        "capabilities": {"experimentalApi": True},
    })
    connection.send({"method": "initialized"})
    thread = connection.call("thread/start", {
        "cwd": str(workspace), "ephemeral": True, "approvalPolicy": "never",
    })["thread"]["id"]
    inventory = connection.call("mcpServerStatus/list", {"threadId": thread, "detail": "toolsAndAuthOnly"})
    selected = next((server for server in inventory["data"] if set(server["tools"]) == TOOLS), None)
    if selected is None:
        raise RuntimeError("Codex no expuso las cuatro herramientas del plugin instalado.")

    def tool(name, args):
        result = connection.call("mcpServer/tool/call", {
            "server": selected["name"], "threadId": thread, "tool": name, "arguments": args,
        })
        assert not result.get("isError"), result["content"]
        return result["structuredContent"]

    task = {"goal": "Página para una panadería", "recipe": "marketing"}
    brief = tool("preview_brief", task)
    assert "#menu" in brief["brief_markdown"], brief
    task["files"] = [{"name": "index.html", "text": (
        '<!doctype html><h1>Pan de Casa</h1><a href="#menú">Menú</a><section id="menu">Pan</section>'
    )}]
    broken = tool("verify_artifact", task)
    assert broken["counts"]["fail"] == 1 and broken["repair_markdown"], broken
    previous_files = [dict(task["files"][0])]
    task["files"][0]["text"] = task["files"][0]["text"].replace("#menú", "#menu")
    repaired = tool("verify_artifact", {**task, "previous_files": previous_files})
    assert [check["id"] for check in repaired["comparison"]["fixed"]] == ["local-link"], repaired
    assert repaired["comparison"]["regressions"] == [], repaired
    compact = tool("preview_capsule", task)
    assert "Pendiente (Revisión humana)" in compact["capsule_markdown"], compact
    assert task["files"][0]["text"] not in compact["capsule_markdown"], compact
    capsule = tool("preview_capsule", {**task, "include_artifacts": True})
    revised = tool("preview_capsule", {
        "capsule_json": capsule["capsule_json"],
        "notes": "Comprobar la oferta con el dueño de la panadería.",
        "include_artifacts": True,
    })
    original_task = json.loads(capsule["capsule_json"])["task"]
    revised_task = json.loads(revised["capsule_json"])["task"]
    assert original_task["id"] == revised_task["id"], revised_task
    assert original_task["candidate"] == revised_task["candidate"], revised_task
    assert "panadería" in revised_task["notes"], revised_task
    resumed = tool("get_task_status", {"capsule_json": revised["capsule_json"]})
    assert resumed["counts"] == {"pass": 4, "fail": 0, "not_run": 1}, resumed
    print("Codex instaló el ZIP local, detectó cuatro herramientas y pasó el recorrido de marketing.",
          flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--codex", default="codex")
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="pilot-codex-") as temporary:
        base = Path(temporary).resolve()
        profile = base / "codex"
        workspace = base / "workspace"
        profile.mkdir()
        workspace.mkdir()
        (profile / "config.toml").write_text(
            "[features]\nremote_plugin = false\n[analytics]\nenabled = false\n", encoding="utf-8",
        )
        env = dict(os.environ, CODEX_HOME=str(profile))
        for key in ("OPENAI_API_KEY", "CODEX_API_KEY"):
            env.pop(key, None)
        try:
            install(args.codex, env, workspace)
        except subprocess.CalledProcessError as error:
            raise RuntimeError(f"Instalación del plugin local: {error.stderr.strip()}") from error
        log = base / "codex.log"
        with log.open("w", encoding="utf-8") as stderr:
            with subprocess.Popen([args.codex, "app-server", "--listen", "stdio://"], env=env,
                                  cwd=workspace, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                  stderr=stderr, text=True, encoding="utf-8") as process:
                try:
                    exercise(Connection(process), workspace)
                finally:
                    process.stdin.close()
                    try:
                        process.wait(timeout=10)
                    except subprocess.TimeoutExpired:
                        process.terminate()
                        process.wait(timeout=10)


if __name__ == "__main__":
    main()
