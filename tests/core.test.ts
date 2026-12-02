import assert from "node:assert/strict";
import { test } from "node:test";
import { strToU8, zipSync } from "fflate";
import {
  artifacts, capsuleJSON, capsuleMarkdown, compileBrief, compileRepair, FILE_LIMIT,
  newTask, parseCapsule, warnings,
} from "../packages/core/pilot.ts";
import { importFiles, unzipText } from "../packages/core/import.ts";
import { compareVerifiedRuns, nextVerification } from "../packages/core/review.ts";
import { unwrap, verify } from "../packages/core/verify.ts";

const goodList = "1. Letras Compartidas\n2. Café y Capítulos\n3. Páginas del Parque\n4. Club del Margen\n5. Historias al Anochecer";
const encoder = new TextEncoder();
const zip = (files: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([name, text]) => [name, strToU8(text)])));
const assertStatus = (findings: ReturnType<typeof verify>, id: string, status: string) =>
  assert.equal(findings.find((check) => check.id === id)?.status, status, id);

test("la primera tarea conserva literalmente el objetivo y su límite", () => {
  const task = newTask("create", "lista");
  task.goal = "Club ⌘";
  task.constraints = "Usa solo texto con " + String.fromCharCode(96).repeat(3);
  const brief = compileBrief(task);
  assert.equal(brief, compileBrief(task));
  assert(brief.includes(task.goal));
  assert(brief.includes(task.constraints));
  assert.match(brief, /exactamente cinco/);
  assert.match(brief, /hasta tres palabras/);
});

test("las tres recetas web dan al chat los identificadores que se comprueban", () => {
  const expected = { aplicacion: "tasks", marketing: "#menu", comunidad: "#actividades" };
  for (const [recipe, id] of Object.entries(expected)) {
    const task = newTask("create", recipe as keyof typeof expected);
    const brief = compileBrief(task);
    assert(brief.includes(id));
    assert.match(brief, /Prueba manual prevista/);
    task.criterion = "Mi propio resultado esperado";
    assert.doesNotMatch(compileBrief(task), /Prueba manual prevista/);
  }
});

test("repasa los mismos controles y prioriza una regresión", async () => {
  const task = newTask("create", "marketing");
  task.candidate = await artifacts([{
    name: "index.html", text: '<!doctype html><h1>Pan</h1><a href="#otro">Menú</a><section id="menu"></section><script>const x=0;</script>',
  }]);
  const before = verify(task);
  task.candidate = await artifacts([{
    name: "index.html", text: '<!doctype html><p>Pan</p><a href="#menu">Menú</a><section id="menu"></section>',
  }]);
  const after = verify(task);
  const delta = compareVerifiedRuns(before, after);
  assert.equal(delta.checked_in_both, 4);
  assert.deepEqual(delta.fixed.map((check) => check.id), ["local-link"]);
  assert.deepEqual(delta.regressions.map((check) => check.id), ["heading"]);
  assert.deepEqual(delta.not_rechecked.map((check) => check.id), ["javascript"]);
  assert.equal(nextVerification(after, delta)?.id, "heading");
  assert.match(compileRepair(task, after, undefined, delta), /fallo que volvió a aparecer/);
  assertStatus(after, "manual", "not_run");
});

test("el resumen compacto incluye el paso pendiente y omite archivos y observaciones", async () => {
  const task = newTask("create", "marketing");
  task.notes = "Conservar el diseño actual.";
  task.candidate = await artifacts([{ name: "index.html", text: "<h1>Ejemplo reservado</h1>" }]);
  const report = verify(task);
  const compact = capsuleMarkdown(task, report, "compact");
  assert.match(compact, /Conservar el diseño actual/);
  assert.match(compact, /Pendiente \(Revisión humana\)/);
  assert.match(compact, /Siguiente paso: Enlace y sección #menu/);
  assert.doesNotMatch(compact, /Ejemplo reservado|No se encontró|El enlace o el destino faltan/);
  assert.match(capsuleMarkdown(task, report), /Ejemplo reservado/);
});

test("la práctica distingue tres fallos, corrección y revisión humana", async () => {
  const task = newTask("practice", "lista");
  assert.equal(verify(task)[0].status, "not_run");
  task.candidate = await artifacts([{ name: "respuesta.txt", text: "1. La Comunidad de Lectura Eterna\n2. Café y Capítulos\n3. Páginas del Parque\n4. Historias al Anochecer" }]);
  const defective = verify(task);
  assert.deepEqual(defective.map((row) => row.status), ["fail", "fail", "fail", "not_run"]);
  const repair = compileRepair(task, defective);
  assert(repair.includes(defective[0].observed));
  assert(!repair.includes(defective[1].observed));
  const selected = compileRepair(task, defective, defective[1].id);
  assert.match(selected, /fallo seleccionado/);
  assert(selected.includes(defective[1].observed));
  assert(!selected.includes(defective[0].observed));
  assert.equal(compileRepair(task, defective, "manual"), "");
  task.candidate = await artifacts([{ name: "respuesta.txt", text: goodList }]);
  assert.deepEqual(verify(task).map((row) => row.status), ["pass", "pass", "pass", "not_run"]);
  assert.equal(compileRepair(task, verify(task)), "");
});

test("reparar requiere el original, el fallo y un criterio", async () => {
  const task = newTask("repair", "pagina");
  task.goal = "Página con receta";
  assert.throws(() => compileBrief(task), /archivo inicial/);
  task.baseline = await artifacts([{ name: "index.html", text: "<h1>Pan</h1>" }]);
  task.criterion = "Abrir el menú";
  task.problem = "El enlace no tiene un destino";
  const brief = compileBrief(task);
  assert.match(brief, /<h1>Pan<\/h1>/);
  assert(capsuleMarkdown(task, verify(task)).includes(task.baseline[0].text));
});

test("la revisión HTML, CSS y JavaScript conserva evidencia manual pendiente", async () => {
  const task = newTask("create", "aplicacion");
  task.candidate = await artifacts([
    { name: "index.html", text: '<!doctype html><h1>Tareas</h1><link rel="stylesheet" href="style.css"><script src="app.js"></script><form><input id="task" required></form><ol id="tasks"></ol>' },
    { name: "style.css", text: "body{color:blue}" },
    { name: "app.js", text: "const items = [];" },
  ]);
  const checked = verify(task);
  for (const id of ["html", "heading", "resources", "javascript", "css", "task-form"])
    assertStatus(checked, id, "pass");
  assertStatus(checked, "manual", "not_run");
  assert(!checked.some((row) => row.level === "simulated"));
});

test("detecta recursos ausentes, sintaxis rota y patrones externos reconocidos", async () => {
  const task = newTask("create", "marketing");
  task.candidate = await artifacts([
    { name: "index.html", text: '<h1>Pan</h1><link rel="stylesheet" href="missing.css"><img src="https://example.invalid/banner.jpg"><a href="#incorrecto">Menú</a><section id="menu"></section>' },
    { name: "style.css", text: "@import 'https://example.invalid/x.css';" },
    { name: "app.js", text: "function f() { const = 42; }" },
  ]);
  const checked = verify(task);
  for (const id of ["resources", "javascript", "local-link"]) assertStatus(checked, id, "fail");
  const resources = checked.find((row) => row.id === "resources")?.observed;
  assert.match(resources ?? "", /Falta missing.css/);
  assert.match(resources ?? "", /index.html · src/);
  assert.match(resources ?? "", /style.css/);
});

test("quita únicamente un envoltorio de código válido y conserva el original", () => {
  const fence = String.fromCharCode(96).repeat(3);
  const body = "<h1>Árbol</h1>\r\n<p>Pilot</p>";
  assert.equal(unwrap("\r\n" + fence + "html\r\n" + body + "\r\n" + fence + "\n "), body);
  assert.equal(unwrap(body), body);
  assert.equal(unwrap(fence + "js\n" + body + "\n" + fence), fence + "js\n" + body + "\n" + fence);
});

test("ZIP comprimido y archivos de texto conservan Unicode, BOM y CRLF", async () => {
  const text = "\uFEFF<h1>Árbol 🌳</h1>\r\n";
  const content = zip({ "sub/index.html": text, "sub/style.css": "body{}" });
  assert.deepEqual(unzipText(content), [{ name: "sub/index.html", text }, { name: "sub/style.css", text: "body{}" }]);
  const [file] = await importFiles([new File([encoder.encode(text)], "index.html")]);
  assert.equal(file.text, text);
  await assert.rejects(importFiles([new File([Uint8Array.of(0xff)], "mal.html")]));
});

test("ZIP inválido, salida comprimida grande, rutas y duplicados se rechazan", async () => {
  assert.throws(() => unzipText(Uint8Array.of(1, 2, 3)), /ZIP/);
  assert.throws(() => unzipText(zip({ "../outside.html": "dato" })), /ruta/);
  assert.throws(() => unzipText(zip({ "index.html": "a".repeat(FILE_LIMIT + 1) })), /límites/);
  assert.throws(() => unzipText(zip(Object.fromEntries(Array.from({ length: 21 }, (_, i) => [i + ".txt", "x"])))), /20 entradas/);
  await assert.rejects(importFiles([new File([zip({ "a.html": "x", "A.HTML": "y" })], "archivos.zip")]), /repetidos/);
});

test("la cápsula valida versiones, contenido y hash y recalcula el informe", async () => {
  const task = newTask("create", "lista");
  task.notes = "Qué tal 🧪";
  task.budget = 4;
  task.candidate = await artifacts([{ name: "respuesta.txt", text: goodList }]);
  const encoded = capsuleJSON(task, [{ id: "manual", status: "pass", level: "human", expected: "Falso", observed: "Dato del chat" }]);
  const restored = await parseCapsule(encoded);
  assert.deepEqual(restored, task);
  assert.equal(verify(restored).at(-1)?.status, "not_run");
  await assert.rejects(parseCapsule(encoded.replace('"schema_version":1', '"schema_version":2')), /migración/);
  await assert.rejects(parseCapsule(encoded.replace("Letras Compartidas", "Letras de Prueba")), /hash/);
  await assert.rejects(parseCapsule(encoded.replace('"kind":"create"', '"kind":["create"]')), /compatible/);
});

test("señala credenciales aparentes y restricciones contradictorias", () => {
  assert.equal(warnings("Texto para " + "sk-" + "fake".repeat(6)).length, 1);
  assert.equal(warnings("Quiero persistencia sin almacenamiento").length, 1);
  assert.equal(warnings("Escribe una página de prueba.").length, 0);
});
