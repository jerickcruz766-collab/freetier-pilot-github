import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { unzipSync } from "fflate";

const root = new URL("../", import.meta.url);
const release = JSON.parse(await readFile(new URL("apps/desktop/release.json", root)));
const output = new URL(".output/desktop/", root);
const openai = "FreeTier-Pilot-" + release.version + "-openai-desktop.zip";
const claude = "FreeTier-Pilot-" + release.version + "-claude-desktop.mcpb";
const readZip = async (filename) => unzipSync(await readFile(new URL(filename, output)));
const json = (bytes) => JSON.parse(Buffer.from(bytes).toString("utf8"));
const tools = ["get_task_status", "preview_brief", "preview_capsule", "verify_artifact"];
const goodList = "1. Letras Compartidas\n2. Café y Capítulos\n3. Páginas del Parque\n4. Club del Margen\n5. Historias al Anochecer";
const goal = "Un club de lectura";
const list = { goal, recipe: "lista", files: [{ name: "respuesta.txt", text: goodList }] };
const verify = (client, args = list) => call(client, "verify_artifact", args);

async function call(client, name, args) {
  const result = await client.callTool({ name, arguments: args });
  assert.notEqual(result.isError, true, JSON.stringify(result.content));
  assert.equal(typeof result.structuredContent.summary, "string");
  const { summary, ...data } = result.structuredContent;
  assert.equal(result.content[0].text, summary);
  assert.deepEqual(JSON.parse(result.content[1].text), data);
  return result.structuredContent;
}

async function expectError(client, name, args, pattern) {
  const result = await client.callTool({ name, arguments: args });
  assert.equal(result.isError, true);
  assert.match(JSON.stringify(result.content), pattern);
}

async function fromPackage(filename, t) {
  const files = await readZip(filename);
  const directory = await mkdtemp(join(tmpdir(), "Pilot escritorio "));
  let client;
  t.after(async () => {
    try {
      await client?.close();
    } finally {
      assert(dirname(directory) === resolve(tmpdir()) && directory.startsWith(resolve(tmpdir(), "Pilot escritorio ")));
      await rm(directory, { recursive: true, force: true, maxRetries: 3, retryDelay: 150 });
    }
  });
  for (const [path, bytes] of Object.entries(files)) {
    const filename = resolve(directory, path);
    assert(filename.startsWith(directory + sep));
    await mkdir(dirname(filename), { recursive: true });
    await writeFile(filename, bytes);
  }
  const isOpenAI = filename === openai;
  const metadata = isOpenAI ? json(files["plugin.json"]) : json(files["manifest.json"]);
  const config = isOpenAI ? json(files["mcp.json"]).mcpServers.freetier_pilot : metadata.server.mcp_config;
  const expand = (argument) => argument.replace(isOpenAI ? "$" + "{PLUGIN_ROOT}" : "$" + "{__dirname}", directory);
  const command = config.command === "node" ? process.execPath : config.command;
  client = new Client({ name: "pilot-release-test", version: "1.0.0" });
  const transport = new StdioClientTransport({
    command, args: config.args.map(expand), cwd: config.cwd ? expand(config.cwd) : directory,
    stderr: "pipe",
  });
  await client.connect(transport);
  assert.equal(metadata.version, release.version);
  return client;
}

test("los paquetes comparten el servidor y contienen los manifiestos y avisos propios", async () => {
  const [openaiFiles, claudeFiles] = await Promise.all([readZip(openai), readZip(claude)]);
  assert(Buffer.from(openaiFiles["server/pilot.cjs"]).equals(claudeFiles["server/pilot.cjs"]));
  assert(openaiFiles["skills/freetier-pilot/SKILL.md"]);
  assert.equal(json(openaiFiles["mcp.json"]).mcpServers.freetier_pilot.type, "stdio");
  assert(!Object.keys(openaiFiles).some((path) => /(^|\/)(hooks|\.app\.json)(\/|$)/.test(path)));
  assert.equal(json(claudeFiles["manifest.json"]).server.entry_point, "server/pilot.cjs");
  assert.equal(json(claudeFiles["manifest.json"]).user_config, undefined);
  for (const files of [openaiFiles, claudeFiles]) {
    assert(files.LICENSE);
    assert(files["THIRD_PARTY_NOTICES.txt"]);
    assert(files["licenses/@modelcontextprotocol/server/LICENSE"]);
    assert.match(Buffer.from(files["licenses/ecc/LICENSE"]).toString(), /Affaan Mustafa/);
    assert.match(Buffer.from(files["licenses/ecc/ADAPTATIONS.md"]).toString(), /strategic-compact/);
  }
});

for (const pkg of [openai, claude]) {
  test("protocolo MCP y recorrido completo desde " + pkg, async (t) => {
    const client = await fromPackage(pkg, t);
    const { tools: listed } = await client.listTools();
    assert.deepEqual(listed.map((tool) => tool.name).sort(), tools);
    for (const tool of listed) {
      assert.deepEqual(tool.annotations, { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true });
      assert.equal(tool.outputSchema.type, "object");
    }

    await t.test("prepara instrucciones deterministas y un brief de reparación", async () => {
      const args = { goal: "Agenda del barrio", recipe: "comunidad" };
      const result = await call(client, "preview_brief", args);
      assert.equal(result.brief_sha256, (await call(client, "preview_brief", args)).brief_sha256);
      assert.match(result.brief_markdown, /#actividades/);
      const original = "<h1>Agenda</h1>";
      const repair = await call(client, "preview_brief", {
        goal: args.goal, criterion: "Abrir el programa", problem: "Falta el enlace",
        originals: [{ name: "index.html", text: original }],
      });
      assert.match(repair.brief_markdown, /Falta el enlace/);
      assert(repair.brief_markdown.includes(original));
    });

    await t.test("lista inválida, reparación y criterio manual pendiente", async () => {
      const wrong = await verify(client, { ...list, files: [{ name: "respuesta.txt", text: "1. Un nombre demasiado largo" }] });
      assert(wrong.counts.fail > 0);
      assert.match(wrong.repair_markdown, /primer fallo comprobado/);
      const failure = wrong.evidence.filter((check) => check.status === "fail")[1];
      const selection = { ...list, files: [{ name: "respuesta.txt", text: "1. Un nombre demasiado largo" }], repair_check: failure.id };
      const repair = await verify(client, selection);
      assert.match(repair.repair_markdown, /fallo seleccionado/);
      assert(repair.repair_markdown.includes(failure.observed));
      await expectError(client, "verify_artifact", { ...selection, repair_check: "manual" }, /fallos actuales/);
      const fixed = await verify(client);
      assert.deepEqual(fixed.counts, { pass: 3, fail: 0, not_run: 1 });
      assert.equal(fixed.repair_markdown, "");
      assert.equal(fixed.evidence.at(-1).level, "human");
    });

    await t.test("compara versiones de marketing y muestra el criterio que volvió a fallar", async () => {
      const result = await verify(client, {
        goal: "Una página de panadería", recipe: "marketing",
        previous_files: [{
          name: "index.html",
          text: '<!doctype html><h1>Pan</h1><a href="#otro">Menú</a><section id="menu"></section><script>const x=0;</script>',
        }],
        files: [{
          name: "index.html", text: '<!doctype html><p>Pan</p><a href="#menu">Menú</a><section id="menu"></section>',
        }],
      });
      assert.equal(result.comparison.checked_in_both, 4);
      assert.deepEqual(result.comparison.fixed.map((check) => check.id), ["local-link"]);
      assert.deepEqual(result.comparison.regressions.map((check) => check.id), ["heading"]);
      assert.deepEqual(result.comparison.not_rechecked.map((check) => check.id), ["javascript"]);
      assert.match(result.next_step, /encabezado principal/);
      assert.match(result.repair_markdown, /fallo que volvió a aparecer/);
      assert.equal(result.evidence.at(-1).status, "not_run");
    });

    await t.test("actualiza una cápsula conservando su tarea y excluye el texto por defecto", async () => {
      const start = await call(client, "preview_capsule", {
        goal: "Página de museo", recipe: "pagina", include_artifacts: true,
        constraints: "Usa recursos locales.",
        files: [{ name: "index.html", text: "<h1>Versión original</h1>" }],
      });
      const capsule = JSON.parse(start.capsule_json);
      capsule.task.kind = "repair";
      capsule.task.baseline = capsule.task.candidate;
      capsule.task.brief = "Brief de la versión original";
      capsule.task.pasted = "Pega de la versión original";
      capsule.task.budget = 4;
      const original = JSON.stringify(capsule);
      const fields = {
        capsule_json: original,
        files: [{ name: "index.html", text: "<h1>Versión corregida</h1>" }],
        notes: "Verifica el diseño a mano.",
      };
      const limited = await call(client, "preview_capsule", fields);
      const safe = JSON.parse(limited.capsule_json).task;
      assert.equal(safe.id, capsule.task.id);
      assert.equal(safe.budget, 4);
      assert.equal(safe.notes, fields.notes);
      assert.deepEqual(safe.baseline, []);
      assert.deepEqual(safe.candidate, []);
      assert.equal(safe.brief, "");
      assert.equal(safe.pasted, "");
      assert.match(limited.capsule_markdown, /Resumen para continuar en otro chat/);
      assert.match(limited.capsule_markdown, /Pendiente \(Revisión humana\)/);
      assert(!limited.capsule_markdown.includes(fields.files[0].text));
      const full = await call(client, "preview_capsule", { ...fields, include_artifacts: true });
      const updated = JSON.parse(full.capsule_json).task;
      assert.equal(updated.created_at, capsule.task.created_at);
      assert.equal(updated.constraints, capsule.task.constraints);
      assert.equal(updated.baseline[0].text, "<h1>Versión original</h1>");
      assert.equal(updated.candidate[0].text, fields.files[0].text);
      assert.deepEqual((await call(client, "get_task_status", { capsule_json: full.capsule_json })).counts,
        { pass: 3, fail: 0, not_run: 1 });
      await expectError(client, "preview_capsule", { ...fields, goal: "Cámbialo" }, /datos de una tarea nueva/);
    });

    await t.test("los artefactos entregados permanecen inertes y no contactan la red", async () => {
      let requests = 0;
      const listener = createServer((request, response) => {
        requests++;
        response.end();
      });
      await new Promise((done) => listener.listen(0, "127.0.0.1", done));
      try {
        const url = "http://127.0.0.1:" + listener.address().port + "/fixture";
        const result = await verify(client, { goal: "Validación local", files: [{
          name: "index.html", text: '<!doctype html><h1>Ejemplo</h1><script>fetch("' + url + '")</script>',
        }] });
        assert.equal(result.evidence.find((row) => row.id === "resources").status, "fail");
        assert.equal(result.evidence.at(-1).status, "not_run");
        assert.equal(requests, 0);
      } finally {
        await new Promise((done) => listener.close(done));
      }
    });

    await t.test("continúa desde una cápsula y recalcula en vez de confiar en el informe recibido", async () => {
      const hidden = await call(client, "preview_capsule", list);
      assert(hidden.requires_artifacts_for_recheck);
      assert(!hidden.capsule_json.includes("Letras Compartidas"));
      assert.equal((await call(client, "get_task_status", { capsule_json: hidden.capsule_json })).counts.not_run, 1);
      const full = await call(client, "preview_capsule", { ...list, include_artifacts: true });
      assert.equal(full.artifacts_included, 1);
      const capsule = JSON.parse(full.capsule_json);
      capsule.evidence = [{ id: "manual", status: "pass", level: "human", expected: "Dato inventado" }];
      const status = await call(client, "get_task_status", { capsule_json: JSON.stringify(capsule) });
      assert.deepEqual(status.counts, { pass: 3, fail: 0, not_run: 1 });
      await expectError(client, "get_task_status", {
        capsule_json: full.capsule_json.replace("Letras Compartidas", "Letras cambiadas"),
      }, /hash inválido/);
    });

    await t.test("rechaza rutas inseguras, texto sobredimensionado y credenciales aparentes", async () => {
      await expectError(client, "verify_artifact", { ...list, files: [{ name: "../archivo.html", text: "x" }] }, /nombres/);
      await expectError(client, "verify_artifact", { ...list, files: [{ name: "a.txt", text: "á".repeat(131073) }] }, /256 KiB/);
      const fake = "sk-" + "synthetic".repeat(4);
      await expectError(client, "verify_artifact", { ...list, files: [{ name: fake + ".txt", text: "x" }] }, /posible credencial/);
      const result = await client.callTool({ name: "preview_brief", arguments: { goal: fake } });
      assert(result.isError);
      assert.match(JSON.stringify(result.content), /posible credencial/);
      assert(!JSON.stringify(result).includes(fake));
    });
  });
}
