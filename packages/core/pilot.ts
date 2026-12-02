import { nextVerification, type VerificationDelta } from "./review.ts";

export const VERSION = 1;
export const FILE_LIMIT = 256 * 1024;
export const IMPORT_LIMIT = 1024 * 1024;
export const CAPSULE_LIMIT = 5 * IMPORT_LIMIT;
const encoder = new TextEncoder();

export const recipes = {
  lista: { name: "Lista con reglas", goal: "un club de lectura", criterion: "Cinco nombres numerados, de hasta tres palabras." },
  aplicacion: { name: "Aplicación web", goal: "Mis tareas", criterion: "Añadir una tarea, rechazar entradas vacías y conservar la lista." },
  marketing: { name: "Página de marketing", goal: "Pan de Casa", criterion: "Explicar la oferta y abrir el menú desde un enlace local." },
  comunidad: { name: "Página de comunidad", goal: "Barrio Vivo", criterion: "Abrir la próxima actividad y mostrar su fecha, hora y lugar." },
  pagina: { name: "Página estática", goal: "", criterion: "" },
};

export type Recipe = keyof typeof recipes;
export type Artifact = { name: string; text: string; sha256: string };
export type Evidence = {
  id: string;
  status: "pass" | "fail" | "not_run";
  level: "static" | "simulated" | "human";
  expected: string;
  observed: string;
};
export type Task = {
  id: string;
  created_at: string;
  kind: "create" | "repair" | "practice";
  recipe: Recipe;
  goal: string;
  criterion: string;
  constraints: string;
  problem: string;
  baseline: Artifact[];
  candidate: Artifact[];
  pasted: string;
  brief: string;
  budget: number | null;
  sends: { at: string; sha256: string }[];
  notes: string;
};
export type Capsule = {
  schema_version: 1;
  recipe_version: 1;
  locale: "es";
  task: Task;
  evidence: Evidence[];
};

export function newTask(kind: Task["kind"], recipe: Recipe): Task {
  const template = recipes[recipe];
  return {
    id: crypto.randomUUID(), created_at: new Date().toISOString(),
    kind, recipe, goal: template.goal, criterion: template.criterion,
    constraints: "", problem: "", baseline: [], candidate: [], pasted: "", brief: "",
    budget: null, sends: [], notes: "",
  };
}

export async function sha256(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(text));
  return Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}

export function validName(name: string): boolean {
  return name.length <= 120 && name.split("/").every((part) =>
    part !== "." && part !== ".." && /^[\p{L}\p{N}_ .-]+$/u.test(part) && part.trim() === part)
    && /\.(html?|css|(?:m|c)?js|txt)$/i.test(name);
}

export function validateFiles(files: Pick<Artifact, "name" | "text">[]) {
  if (files.length > 20) throw new Error("Importa hasta 20 archivos.");
  const names = new Set();
  let total = 0;
  for (const file of files) {
    const lower = file.name.normalize("NFC").toLowerCase();
    if (!validName(file.name) || names.has(lower)) throw new Error("Hay nombres de archivo inválidos o repetidos.");
    names.add(lower);
    const size = encoder.encode(file.text).byteLength;
    if (size > FILE_LIMIT || file.text.includes("\0")) throw new Error("Usa archivos de texto de hasta 256 KiB.");
    total += size;
    if (total > IMPORT_LIMIT) throw new Error("El total importado supera 1 MiB.");
  }
}

export async function artifacts(files: Pick<Artifact, "name" | "text">[]) {
  validateFiles(files);
  return Promise.all(files.map(async ({ name, text }) => ({ name, text, sha256: await sha256(text) })));
}

export function hasPossibleCredential(text: string) {
  return /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----|(?:sk-(?:proj-)?|gh[pousr]_|github_pat_|AKIA)[A-Za-z0-9_-]{16,}/i.test(text);
}

export function warnings(text: string) {
  const result: string[] = [];
  if (hasPossibleCredential(text))
    result.push("El texto contiene una posible clave o credencial. Revísala antes de compartir.");
  if (/\b(?:persistir|persistencia|guardar al recargar)\b/i.test(text) && /\bsin (?:ning[uú]n )?almacenamiento\b/i.test(text))
    result.push("Hay requisitos de persistencia y una restricción de almacenamiento. Aclara cuál debe aplicarse.");
  return result;
}

function block(label: string, data: string) {
  const longest = (data.match(/`+/g) ?? []).reduce((size, run) => Math.max(size, run.length), 2);
  const fence = String.fromCharCode(96).repeat(longest + 1);
  return label + "\n" + fence + "\n" + data + "\n" + fence;
}

export function compileBrief(task: Task) {
  if (!task.goal.trim()) throw new Error("Escribe el objetivo de la tarea.");
  if (task.kind === "repair" && (!task.baseline.length || !task.problem.trim() || !task.criterion.trim()))
    throw new Error("Añade el archivo inicial, el fallo observado y el resultado esperado.");
  if (task.recipe === "lista" && task.kind !== "repair") {
    return [
      "Propón exactamente cinco nombres en español, de hasta tres palabras cada uno, para el objetivo indicado.",
      block("Objetivo", task.goal),
      ...(task.constraints.trim() ? [block("Restricciones", task.constraints)] : []),
      "Devuelve solo la lista numerada del 1 al 5.",
    ].join("\n\n");
  }
  const conventions = {
    aplicacion: "Identifica el campo de texto con id=\"task\" y la lista con id=\"tasks\".",
    marketing: "Usa un enlace a #menu y una sección con id=\"menu\".",
    comunidad: "Usa un enlace a #actividades y una sección con id=\"actividades\".",
  };
  const convention = task.recipe === "lista" || task.recipe === "pagina" ? "" : conventions[task.recipe];
  const trial = {
    aplicacion: "Al abrir la página, escribiré una tarea, probaré el campo vacío y recargaré para comprobar si se conserva.",
    marketing: "Al abrir la página, leeré la oferta y pulsaré el enlace al menú para comprobar su destino.",
    comunidad: "Al abrir la página, pulsaré el enlace a actividades y comprobaré la fecha, hora y lugar.",
  };
  const manualTrial = task.recipe !== "lista" && task.recipe !== "pagina" &&
    task.criterion === recipes[task.recipe].criterion ? trial[task.recipe] : "";
  return [
    task.kind === "repair" ? "Corrige un fallo concreto de la página estática." : "Construye un primer hito de una página estática.",
    block("Objetivo", task.goal),
    ...(task.problem ? [block("Fallo que debo poder reproducir", task.problem)] : []),
    block("Resultado esperado", task.criterion || "Una página HTML con contenido y encabezado principal."),
    ...(task.constraints ? [block("Restricciones", task.constraints)] : []),
    ...(convention ? [convention] : []),
    ...(manualTrial ? [block("Prueba manual prevista", manualTrial)] : []),
    ...task.baseline.map((file) => block("Archivo original: " + file.name, file.text)),
    "Entrega HTML, CSS y JavaScript estáticos. Usa recursos locales. Conserva las funciones ajenas al cambio y verifica los criterios antes de responder.",
    task.baseline.length > 1 ? "Separa los archivos por nombre." : "Devuelve solo el HTML, con CSS o JavaScript incluidos si hacen falta.",
  ].join("\n\n");
}

export function compileRepair(task: Task, evidence: Evidence[], checkId?: string, delta?: VerificationDelta | null) {
  const failure = checkId === undefined ? nextVerification(evidence, delta)
    : evidence.find((item) => item.status === "fail" && item.id === checkId);
  if (!failure || failure.status !== "fail") return "";
  const regressed = delta?.regressions[0]?.id === failure.id;
  const passed = evidence.filter((item) => item.status === "pass" && item.level === failure.level);
  return [
    checkId !== undefined ? "Corrige únicamente el fallo seleccionado de la respuesta anterior."
      : regressed ? "Corrige únicamente el fallo que volvió a aparecer en la respuesta."
      : "Corrige únicamente el primer fallo comprobado de la respuesta anterior.",
    block("Objetivo", task.goal),
    block("Fallo observado (" + failure.level + ")", failure.id + "\nEsperado: " + failure.expected + "\nObservado: " + failure.observed),
    ...(task.constraints ? [block("Restricciones", task.constraints)] : []),
    ...(task.recipe !== "lista" && task.candidate.length
      ? [block("Archivos de la respuesta que revisé", task.candidate.map((file) => file.name).join("\n"))] : []),
    ...(passed.length ? [block("Criterios que ya cumplen y deben mantenerse", passed.map((item) => item.expected).join("\n"))] : []),
    "Conserva el resto de la respuesta y devuelve el artefacto corregido y completo.",
  ].join("\n\n");
}

export function capsuleMarkdown(
  task: Task, evidence: Evidence[], mode: "full" | "compact" = "full", delta?: VerificationDelta | null,
) {
  const pending = nextVerification(evidence, delta);
  const compact = mode === "compact";
  const files = compact ? [] : task.candidate.length ? task.candidate : task.baseline;
  const status = { pass: "Cumple", fail: "Por corregir", not_run: "Pendiente" };
  const level = { static: "Estática", human: "Revisión humana", simulated: "Simulación" };
  return [
    compact ? "# Resumen para continuar en otro chat" : "# Continuación en FreeTier Pilot",
    block("Objetivo", task.goal),
    block("Resultado esperado", task.criterion),
    ...(task.constraints ? [block("Restricciones", task.constraints)] : []),
    ...(task.problem ? [block("Fallo informado", task.problem)] : []),
    "Envíos registrados: " + task.sends.length,
    ...(task.notes ? [block("Notas y decisiones", task.notes)] : []),
    ...files.map((file) => block("Archivo: " + file.name, file.text)),
    ...evidence.map((item) => compact
      ? "- " + status[item.status] + " (" + level[item.level] + "). " + item.expected
      : "- " + item.status + " (" + item.level + "): " + item.expected + " — " + item.observed),
    pending ? "Siguiente paso: " + pending.expected : "Siguiente paso: confirma el resultado con una prueba manual.",
  ].join("\n\n");
}

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    throw new Error("El formato de la cápsula es inválido.");
  return value as Record<string, unknown>;
}

function string(value: unknown, limit: number): string {
  if (typeof value !== "string" || value.length > limit) throw new Error("La cápsula contiene un campo inválido.");
  return value;
}

async function readFiles(value: unknown): Promise<Artifact[]> {
  if (!Array.isArray(value) || value.length > 20) throw new Error("La colección de archivos es inválida.");
  const files = value.map((item) => {
    const file = record(item);
    return { name: string(file.name, 120), text: string(file.text, FILE_LIMIT), sha256: string(file.sha256, 64) };
  });
  const checked = await artifacts(files);
  if (checked.some((file, index) => file.sha256 !== files[index]?.sha256)) throw new Error("El hash de un archivo no coincide.");
  return checked;
}

function timestamp(value: unknown): string {
  const date = string(value, 30);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(date) || Number.isNaN(Date.parse(date)))
    throw new Error("Una fecha de la cápsula es inválida.");
  return date;
}

export async function parseCapsule(text: string): Promise<Task> {
  if (encoder.encode(text).byteLength > CAPSULE_LIMIT) throw new Error("La cápsula es demasiado grande.");
  const capsule = record(JSON.parse(text) as unknown);
  if (capsule.schema_version !== VERSION || capsule.recipe_version !== VERSION || capsule.locale !== "es")
    throw new Error("Esta versión de cápsula requiere una migración.");
  const t = record(capsule.task);
  if (typeof t.kind !== "string" || !["create", "repair", "practice"].includes(t.kind) ||
      typeof t.recipe !== "string" || !Object.hasOwn(recipes, t.recipe))
    throw new Error("La tarea o receta no es compatible.");
  if (t.budget !== null && (typeof t.budget !== "number" || !Number.isInteger(t.budget) || t.budget < 1 || t.budget > 100))
    throw new Error("El presupuesto debe estar entre 1 y 100.");
  const id = string(t.id, 36);
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Error("El identificador de tarea es inválido.");
  if (!Array.isArray(t.sends) || t.sends.length > 1000) throw new Error("El historial de envíos es inválido.");
  const sends = t.sends.map((send) => {
    const entry = record(send);
    const hash = string(entry.sha256, 64);
    if (!/^[0-9a-f]{64}$/.test(hash)) throw new Error("El hash de un envío es inválido.");
    return { at: timestamp(entry.at), sha256: hash };
  });
  const [baseline, candidate] = await Promise.all([readFiles(t.baseline), readFiles(t.candidate)]);
  return {
    id, kind: t.kind as Task["kind"], recipe: t.recipe as Recipe, created_at: timestamp(t.created_at),
    goal: string(t.goal, 800), criterion: string(t.criterion, 800), constraints: string(t.constraints, 800),
    problem: string(t.problem, 800), brief: string(t.brief, 2 * IMPORT_LIMIT), notes: string(t.notes, 4000),
    baseline, candidate, pasted: string(t.pasted, FILE_LIMIT), budget: t.budget as Task["budget"], sends,
  };
}

export function capsuleJSON(task: Task, evidence: Evidence[]) {
  const capsule: Capsule = { schema_version: VERSION, recipe_version: VERSION, locale: "es", task, evidence };
  return JSON.stringify(capsule);
}
