import "./style.css";
import {
  artifacts, CAPSULE_LIMIT, capsuleJSON, capsuleMarkdown, compileBrief, compileRepair,
  FILE_LIMIT, newTask, parseCapsule, recipes, sha256, warnings, type Evidence, type Recipe, type Task,
} from "../../../../packages/core/pilot.ts";
import { unwrap, verify } from "../../../../packages/core/verify.ts";
import { compareVerifiedRuns, nextVerification, type VerificationDelta } from "../../../../packages/core/review.ts";
import { importFiles } from "../../../../packages/core/import.ts";
import { deleteProject, readDraft, saveProject, savedProjects, sessionKey, writeDraft } from "../../lib/save.ts";
import { canSimulate, simulate } from "../../lib/simulate.ts";

const incorrect = "1. La Comunidad de Lectura Eterna\n2. Café y Capítulos\n3. Páginas del Parque\n4. Historias al Anochecer";
const corrected = "1. Letras Compartidas\n2. Café y Capítulos\n3. Páginas del Parque\n4. Club del Margen\n5. Historias al Anochecer";

const by = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const textField = (id: string) => by<HTMLTextAreaElement>(id);
const fileField = (id: string) => by<HTMLInputElement>(id);
const button = (id: string) => by<HTMLButtonElement>(id);
const select = (id: string) => by<HTMLSelectElement>(id);
const dialog = (id: string) => by<HTMLDialogElement>(id);
const state: { task: Task | null; evidence: Evidence[]; comparison: VerificationDelta | null } = {
  task: null, evidence: [], comparison: null,
};
let draftKey = "";
let storage = Promise.resolve();
let job = 0;
let view: "home" | "resume" | "work" = "home";

function status(message: string) {
  by("status").textContent = message;
}

function errorStatus(error: unknown) {
  status(error instanceof Error ? error.message : "No se pudo completar la acción.");
}

function persist() {
  if (!draftKey) return;
  const snapshot = state.task;
  storage = storage.then(() => writeDraft(draftKey, snapshot)).catch(() => {
    status("El navegador no pudo guardar el borrador de esta sesión.");
  });
}

function update(patch: Partial<Task>) {
  if (!state.task) return;
  state.task = { ...state.task, ...patch };
  persist();
}

function switchView(next: typeof view) {
  view = next;
  for (const id of ["home", "resume", "work"]) by(id).hidden = id !== next;
  by("home-button").hidden = next === "home";
  status("");
  by({ home: "welcome-title", resume: "resume-title", work: "task-title" }[next]).focus();
}

function showWarnings(id: string, text: string) {
  const messages = warnings(text);
  by(id).textContent = messages.join(" ");
  by(id).hidden = !messages.length;
}

function renderBrief() {
  const task = state.task!;
  const value = task.brief;
  textField("brief").value = value;
  by("brief-section").hidden = !value;
  renderBriefControls();
}

function renderBriefControls() {
  const task = state.task!;
  button("copy-brief").disabled = !task.brief.trim();
  button("sent").disabled = !task.brief.trim() || task.sends.length >= 1000;
  button("sent-repair").disabled = task.sends.length >= 1000;
  showWarnings("brief-warning", task.brief);
  by("turns").textContent = task.budget
    ? task.sends.length + " de " + task.budget + " turnos personales usados."
    : "Envíos registrados: " + task.sends.length;
}

function listFiles(id: string, files: Task["candidate"]) {
  by(id).textContent = files.map((file) => file.name).join(" · ");
}

function refreshEvidence(previous: Task["candidate"] = state.task!.baseline) {
  const task = state.task!;
  state.evidence = verify(task);
  state.comparison = previous.length && task.candidate.length
    ? compareVerifiedRuns(verify({ ...task, candidate: previous }), state.evidence)
    : null;
}

function renderComparison() {
  const comparison = state.comparison;
  const panel = by("verification-comparison");
  panel.hidden = !comparison;
  if (!comparison) return;
  by("comparison-summary").textContent = comparison.checked_in_both + " comprobaciones estáticas en ambas versiones.";
  const changes = by("comparison-changes");
  changes.replaceChildren();
  for (const [label, checks] of [
    ["Corregido", comparison.fixed], ["Volvió a fallar", comparison.regressions],
    ["Pendiente de volver a comprobar", comparison.not_rechecked],
  ] as const) {
    for (const check of checks) {
      const entry = document.createElement("li");
      entry.textContent = label + ". " + check.expected;
      changes.append(entry);
    }
  }
  changes.hidden = !changes.childElementCount;
}

function renderReport(focus = false) {
  const task = state.task!;
  listFiles("baseline-list", task.baseline);
  listFiles("candidate-list", task.candidate);
  const responseDraft = by("response-draft");
  const pasted = textField("response").value;
  responseDraft.textContent = task.candidate.length
    ? "El informe corresponde a la última importación. Comprueba el texto editado para actualizarlo."
    : "Comprueba el texto pegado para generar el informe.";
  responseDraft.hidden = !pasted || (task.candidate.length === 1 && task.candidate[0]?.text === unwrap(pasted));
  const checks = by("checks");
  checks.replaceChildren();
  const labels = { pass: "Cumple", fail: "Por corregir", not_run: "Pendiente" };
  const levels = { static: "Estática", simulated: "Simulación", human: "Revisión humana" };
  for (const item of state.evidence) {
    const card = document.createElement("li");
    const badge = document.createElement("strong");
    badge.textContent = labels[item.status] + " · " + levels[item.level];
    const expected = document.createElement("p");
    expected.textContent = item.expected;
    const observation = document.createElement("small");
    observation.textContent = item.observed;
    card.append(badge, expected, observation);
    checks.append(card);
  }
  const automatic = state.evidence.filter((item) => item.status !== "not_run");
  const summary = automatic.length
    ? automatic.filter((item) => item.status === "pass").length + " de " + automatic.length + " comprobaciones aplicadas cumplen."
    : "Aún no hay comprobaciones aplicadas.";
  by("summary").textContent = summary;
  const next = nextVerification(state.evidence, state.comparison);
  by("verification-next").textContent = next
    ? (next.status === "fail" ? "Empieza por corregir este criterio. " : "Falta comprobar este criterio. ") + next.expected
    : "";
  renderComparison();
  const repairChoice = select("repair-check");
  const previousCheck = repairChoice.value;
  const failures = state.evidence.filter((item) => item.status === "fail");
  const defaultLabel = state.comparison?.regressions.length ? "Fallo que volvió a aparecer" : "Primer fallo detectado";
  repairChoice.replaceChildren(new Option(defaultLabel, ""), ...failures.map((item) => new Option(item.expected, item.id)));
  repairChoice.value = failures.some((item) => item.id === previousCheck) ? previousCheck : "";
  renderRepair();
  by("repair-choice").hidden = failures.length < 2;
  by("repair-preview").hidden = failures.length === 0;
  by("simulate").hidden = !canSimulate(task);
  by("correct-practice").hidden = task.kind !== "practice" || task.candidate[0]?.text !== incorrect || task.pasted !== incorrect;
  if (focus) by("report-title").focus();
}

function renderRepair() {
  if (!state.task) return;
  textField("repair-message").value = compileRepair(
    state.task, state.evidence, select("repair-check").value || undefined, state.comparison,
  );
}

function openTask(task: Task) {
  job++;
  state.task = task;
  refreshEvidence();
  select("repair-check").value = "";
  select("recipe").value = task.recipe;
  for (const id of ["goal", "criterion", "constraints", "problem", "notes"] as const) textField(id).value = task[id];
  fileField("budget").value = task.budget === null ? "" : String(task.budget);
  textField("response").value = task.pasted;
  by("task-title").textContent = task.kind === "practice" ? "Practica sin chat" :
    task.kind === "repair" ? "Repara una página" : "Crea tu primera tarea";
  by("practice-note").hidden = task.kind !== "practice";
  by("recipe-setting").hidden = task.kind !== "create";
  by("repair-fields").hidden = task.kind !== "repair";
  by("criterion-label").textContent = task.recipe === "lista" ? "Reglas del ejemplo" : "Resultado esperado";
  textField("criterion").readOnly = task.recipe === "lista";
  renderBrief();
  renderReport();
  switchView("work");
  persist();
}

function canReplace() {
  return !state.task || window.confirm("Se abrirá otra tarea en este panel. Guarda o exporta el borrador actual si quieres recuperarlo después.");
}

async function makeTask(kind: Task["kind"]) {
  if (!canReplace()) return;
  const task = newTask(kind, kind === "repair" ? "pagina" : "lista");
  if (kind === "practice") {
    task.candidate = await artifacts([{ name: "respuesta.txt", text: incorrect }]);
    task.pasted = incorrect;
  }
  openTask(task);
  if (kind === "practice") by("report-title").focus();
}

async function showResume() {
  switchView("resume");
  button("resume-draft").hidden = !state.task;
  const list = by("saved-list");
  list.replaceChildren();
  const projects = await savedProjects();
  if (view !== "resume") return;
  for (const project of projects) {
    const row = document.createElement("li");
    const open = document.createElement("button");
    open.textContent = "Abrir " + (project.goal || recipes[project.recipe].name);
    open.addEventListener("click", () => {
      if (state.task?.id === project.id || canReplace()) openTask(project);
    });
    row.append(open);
    list.append(row);
  }
  if (!projects.length) {
    const row = document.createElement("li");
    row.textContent = "Todavía no hay proyectos guardados.";
    list.append(row);
  }
}

async function loadArtifacts(files: Promise<Task["candidate"]>, field: "baseline" | "candidate", value?: string) {
  const ticket = ++job;
  try {
    const items = await files;
    if (ticket !== job || view !== "work") return;
    if (field === "baseline") {
      update({ baseline: items, brief: "" });
      renderBrief();
      refreshEvidence();
      renderReport();
      status("Archivos originales importados.");
    } else {
      const task = state.task!;
      const previous = task.candidate.length ? task.candidate : task.baseline;
      const pasted = value ?? "";
      update({ candidate: items, pasted });
      textField("response").value = pasted;
      refreshEvidence(previous);
      select("repair-check").value = "";
      renderReport(true);
      status("Respuesta importada.");
    }
  } catch (error) {
    if (ticket === job) errorStatus(error);
  }
}

async function copy(text: string) {
  if (!text.trim()) return;
  if (warnings(text).length && !window.confirm("El texto contiene una advertencia. ¿Ya lo revisaste y quieres copiarlo?")) return;
  const current = state.task;
  try {
    await navigator.clipboard.writeText(text);
    if (state.task === current && view === "work") {
      if (dialog("share-dialog").open) by("share-status").textContent = "Texto copiado.";
      else status("Texto copiado.");
    }
  } catch {
    if (state.task !== current || view !== "work") return;
    const overlay = dialog("copy-dialog");
    if (overlay.open) return;
    const preview = textField("copy-preview");
    preview.value = text;
    overlay.showModal();
    preview.select();
  }
}

function makeSharePreview() {
  const task = state.task!;
  const format = select("share-format").value;
  const preview = format === "json"
    ? capsuleJSON(task, state.evidence)
    : capsuleMarkdown(task, state.evidence, format === "compact" ? "compact" : "full", state.comparison);
  textField("share-preview").value = preview;
  showWarnings("share-warning", preview);
  by("share-status").textContent = "";
}

function downloadCapsule() {
  const preview = textField("share-preview").value;
  if (warnings(preview).length && !window.confirm("La cápsula contiene una advertencia. ¿Ya la revisaste y quieres descargarla?")) return;
  const format = select("share-format").value;
  if (new TextEncoder().encode(preview).length > CAPSULE_LIMIT) {
    by("share-status").textContent = "La cápsula supera el tamaño admitido. Reduce los archivos o las instrucciones.";
    return;
  }
  const url = URL.createObjectURL(new Blob([preview], { type: format === "json" ? "application/json" : "text/markdown" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = format === "compact" ? "pilot-resumen.md" : "pilot-capsula." + format;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

for (const [key, item] of Object.entries(recipes)) select("recipe").add(new Option(item.name, key));
for (const next of document.querySelectorAll<HTMLButtonElement>("[data-new]")) {
  next.addEventListener("click", () => { void makeTask(next.dataset.new as Task["kind"]).catch(errorStatus); });
}

button("home-button").addEventListener("click", () => { job++; switchView("home"); });
button("continue").addEventListener("click", () => { void showResume().catch(errorStatus); });
button("resume-draft").addEventListener("click", () => {
  if (state.task) openTask(state.task);
});

select("recipe").addEventListener("change", () => {
  if (!state.task) return;
  const recipe = select("recipe").value as Recipe;
  const selected = recipes[recipe];
  const goal = state.task.goal === recipes[state.task.recipe].goal ? selected.goal : state.task.goal;
  if (state.task.candidate.length || state.task.pasted) {
    if (!window.confirm("Cambiar el tipo de tarea quitará la respuesta y el informe actuales. ¿Quieres continuar?")) {
      select("recipe").value = state.task.recipe;
      return;
    }
  }
  openTask({ ...state.task, recipe, goal, criterion: selected.criterion, brief: "", candidate: [], pasted: "" });
});
for (const id of ["goal", "criterion", "constraints", "problem", "notes"] as const) {
  textField(id).addEventListener("input", () => {
    update(id === "notes" ? { notes: textField(id).value } : { [id]: textField(id).value, brief: "" });
    if (id !== "notes") {
      renderBrief();
      refreshEvidence();
      renderReport();
    }
  });
}
fileField("budget").addEventListener("input", () => {
  const input = fileField("budget");
  if (!input.checkValidity()) {
    status("Elige entre 1 y 100 turnos o deja el límite en blanco.");
    return;
  }
  update({ budget: input.value ? input.valueAsNumber : null });
  renderBriefControls();
});

button("compile").addEventListener("click", () => {
  try {
    update({ brief: compileBrief(state.task!) });
    renderBrief();
    textField("brief").focus();
  } catch (error) { errorStatus(error); }
});
textField("brief").addEventListener("input", () => {
  const editor = textField("brief");
  const last = state.task!.brief;
  if (editor.value.length > 2 * 1024 * 1024) {
    editor.value = last;
    status("Las instrucciones son demasiado extensas.");
    return;
  }
  update({ brief: editor.value });
  renderBriefControls();
});
button("copy-brief").addEventListener("click", () => { void copy(textField("brief").value); });
function recordSend(text: string) {
  const task = state.task!;
  if (!text.trim() || task.sends.length >= 1000) return;
  if (task.budget !== null && task.sends.length >= task.budget &&
      !window.confirm("Alcanzaste tu límite personal. ¿Quieres registrar otro envío?")) return;
  void sha256(text).then((hash) => {
    if (state.task !== task || view !== "work") return;
    update({ sends: [...task.sends, { at: new Date().toISOString(), sha256: hash }] });
    renderBriefControls();
    status("Envío anotado en tu presupuesto personal.");
  }).catch(errorStatus);
}
button("sent").addEventListener("click", () => recordSend(textField("brief").value));
button("sent-repair").addEventListener("click", () => recordSend(textField("repair-message").value));

for (const id of ["baseline", "candidate"] as const) {
  fileField(id).addEventListener("change", () => {
    const files = Array.from(fileField(id).files ?? []);
    fileField(id).value = "";
    if (files.length) void loadArtifacts(importFiles(files), id);
  });
}

textField("response").addEventListener("input", () => {
  const value = textField("response").value;
  job++;
  if (value.length <= FILE_LIMIT) update({ pasted: value });
  else status("El texto supera el tamaño admitido. Usa una respuesta más corta.");
  renderReport();
});
button("import-text").addEventListener("click", () => {
  const value = textField("response").value;
  if (!value.trim() || value.length > FILE_LIMIT) {
    status("Pega una respuesta de texto de hasta 256 KiB.");
    return;
  }
  const name = state.task!.recipe === "lista" ? "respuesta.txt" : "index.html";
  void loadArtifacts(artifacts([{ name, text: unwrap(value) }]), "candidate", value);
});
button("correct-practice").addEventListener("click", () => {
  if (textField("response").value !== incorrect) return;
  void loadArtifacts(artifacts([{ name: "respuesta.txt", text: corrected }]), "candidate", corrected);
});
button("simulate").addEventListener("click", () => {
  const task = state.task!;
  button("simulate").disabled = true;
  void simulate(task).then((result) => {
    if (state.task?.candidate !== task.candidate || view !== "work") return;
    state.evidence = [...verify(state.task), result];
    renderReport(true);
  }).catch(errorStatus).finally(() => { button("simulate").disabled = false; });
});
button("copy-repair").addEventListener("click", () => { void copy(textField("repair-message").value); });
select("repair-check").addEventListener("change", renderRepair);

fileField("capsule").addEventListener("change", () => {
  const file = fileField("capsule").files?.[0];
  fileField("capsule").value = "";
  if (!file || !canReplace()) return;
  if (file.size > CAPSULE_LIMIT) {
    status("La cápsula supera el límite de tamaño.");
    return;
  }
  const ticket = ++job;
  void file.text().then(parseCapsule).then((task) => {
    if (ticket === job && view === "resume") openTask(task);
  }).catch(errorStatus);
});

button("export").addEventListener("click", () => {
  makeSharePreview();
  dialog("share-dialog").showModal();
});
select("share-format").addEventListener("change", makeSharePreview);
button("share-close").addEventListener("click", () => dialog("share-dialog").close());
button("share-copy").addEventListener("click", () => { void copy(textField("share-preview").value); });
button("share-download").addEventListener("click", downloadCapsule);
for (const id of ["done", "cancel"]) button("copy-" + id).addEventListener("click", () => dialog("copy-dialog").close());
dialog("copy-dialog").addEventListener("close", () => { textField("copy-preview").value = ""; });
button("save").addEventListener("click", () => {
  if (!window.confirm("Esta copia queda en el perfil del navegador hasta que la borres. ¿Quieres guardar el proyecto?")) return;
  void saveProject(state.task!).then(() => status("Proyecto guardado en este navegador.")).catch(errorStatus);
});
button("discard").addEventListener("click", () => {
  const task = state.task!;
  if (!window.confirm("¿Quieres borrar este proyecto y su copia guardada en el navegador?")) return;
  void deleteProject(task.id).then(() => {
    if (state.task?.id !== task.id) return;
    job++;
    state.task = null;
    state.evidence = [];
    state.comparison = null;
    persist();
    switchView("home");
    status("Proyecto borrado.");
  }).catch(errorStatus);
});

void sessionKey().then((key) => {
  draftKey = key;
  return readDraft(key);
}).then((task) => {
  if (task && !state.task && view === "home") openTask(task);
  else if (state.task) persist();
}).catch(errorStatus);
