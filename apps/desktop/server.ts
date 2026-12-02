import { McpServer } from "@modelcontextprotocol/server";
import { serveStdio, StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import {
  artifacts, CAPSULE_LIMIT, capsuleJSON, capsuleMarkdown, compileBrief, compileRepair,
  FILE_LIMIT, hasPossibleCredential, IMPORT_LIMIT, newTask, parseCapsule, recipes, sha256, warnings,
  type Evidence, type Task,
} from "../../packages/core/pilot.ts";
import { verify } from "../../packages/core/verify.ts";
import { compareVerifiedRuns, nextVerification } from "../../packages/core/review.ts";
import release from "./release.json";

const annotations = { readOnlyHint: true, destructiveHint: false, openWorldHint: false, idempotentHint: true };
const outputLimit = 64 * 1024;
const limitation = "La comprobación de escritorio analiza texto. La interacción, el aspecto y la persistencia requieren prueba manual.";
const utf8 = new TextEncoder();
const file = z.strictObject({
  name: z.string().min(1).max(120).describe("Nombre relativo del archivo dentro del ejemplo."),
  text: z.string().max(FILE_LIMIT).describe("Contenido proporcionado por el usuario."),
});
const files = z.array(file).min(1).max(20);
const recipe = z.enum(Object.keys(recipes) as (keyof typeof recipes)[]);
const taskFields = {
  goal: z.string().min(1).max(800).describe("Qué quiere lograr la persona."),
  recipe: recipe.default("pagina"),
  criterion: z.string().max(800).optional(),
  constraints: z.string().max(800).optional(),
};
const taskInput = z.strictObject(taskFields);
type TaskInput = z.infer<typeof taskInput>;
const hash = z.string().regex(/^[0-9a-f]{64}$/);
const summary = z.string();
const capsuleInput = z.string().min(1).max(CAPSULE_LIMIT);
const checkReference = z.strictObject({ id: z.string(), expected: z.string() });
const evidenceFields = {
  evidence: z.array(z.strictObject({
    id: z.string(), status: z.enum(["pass", "fail", "not_run"]), level: z.enum(["static", "simulated", "human"]),
    expected: z.string(), observed: z.string(), label: z.string().optional(),
  })),
  counts: z.strictObject({ pass: z.int().nonnegative(), fail: z.int().nonnegative(), not_run: z.int().nonnegative() }),
  comparison: z.strictObject({
    checked_in_both: z.int().nonnegative(), fixed: z.array(checkReference),
    regressions: z.array(checkReference), not_rechecked: z.array(checkReference),
  }).nullable(),
  next_step: z.string(),
};

class InputIssue extends Error {}

function taskFrom(input: TaskInput, kind: Task["kind"] = "create") {
  const task = newTask(kind, input.recipe);
  task.goal = input.goal;
  task.criterion = input.criterion ?? task.criterion;
  task.constraints = input.constraints ?? "";
  if (!task.goal.trim()) throw new InputIssue("Escribe el objetivo de la tarea.");
  return task;
}

function rejectTaskCredentials(task: Task) {
  const fields = [
    task.goal, task.criterion, task.constraints, task.problem, task.notes, task.brief, task.pasted,
    ...[...task.baseline, ...task.candidate].flatMap(({ name, text }) => [name, text]),
  ];
  if (fields.some(hasPossibleCredential)) {
    throw new InputIssue("Se detectó una posible credencial. Retírala del contenido antes de volver a usar la herramienta.");
  }
}

function checkOutput(...fields: string[]) {
  if (fields.reduce((size, value) => size + utf8.encode(value).length, 0) > outputLimit)
    throw new InputIssue("La vista previa supera 64 KiB. Usa un ejemplo más pequeño o excluye los artefactos de la cápsula.");
}

async function suppliedFiles(input: z.infer<typeof files>) {
  try {
    return await artifacts(input);
  } catch (error) {
    throw new InputIssue(error instanceof Error ? error.message : "Revisa los archivos del ejemplo.");
  }
}

async function readCapsule(text: string) {
  try {
    return await parseCapsule(text);
  } catch {
    throw new InputIssue("La cápsula tiene un esquema, contenido o hash inválido.");
  }
}

function report(task: Task) {
  const evidence = verify(task).map((entry) => ({
    ...entry,
    observed: entry.observed.length > 2000 ? entry.observed.slice(0, 2000) + "…" : entry.observed,
  }));
  const counts = { pass: 0, fail: 0, not_run: 0 };
  for (const entry of evidence) counts[entry.status]++;
  const comparison = task.baseline.length && task.candidate.length
    ? compareVerifiedRuns(verify({ ...task, candidate: task.baseline }), evidence) : null;
  const next = nextVerification(evidence, comparison);
  return { evidence, counts, comparison, next_step: next?.expected ?? "Revisa el resultado con el usuario." };
}

function line(counts: Record<Evidence["status"], number>) {
  return counts.pass + " cumplen · " + counts.fail + " por corregir · " + counts.not_run + " pendientes";
}

async function respond(action: () => Promise<{ summary: string; [key: string]: unknown }>) {
  try {
    const result = await action();
    const { summary, ...data } = result;
    return {
      content: [{ type: "text" as const, text: summary }, { type: "text" as const, text: JSON.stringify(data) }],
      structuredContent: result,
    };
  } catch (error) {
    const text = error instanceof InputIssue ? error.message : "No se pudo completar la comprobación local.";
    return { content: [{ type: "text" as const, text }], isError: true };
  }
}

function buildServer() {
  const server = new McpServer({ name: release.name, version: release.version }, {
    capabilities: { tools: {} },
    instructions: "Usa solo texto y archivos que la persona haya proporcionado para esta tarea. " +
      "Mantén pendientes las comprobaciones manuales. Devuelve el resultado en español.",
  });

  server.registerTool("preview_brief", {
    title: "Preparar instrucciones", annotations,
    description: "Prepara un brief de un hito o una reparación. Para reparar incluye el fallo, el criterio y el original autorizado.",
    inputSchema: z.strictObject({
      ...taskFields, problem: z.string().min(1).max(800).optional(), originals: files.optional(),
    }),
    outputSchema: z.strictObject({
      summary, brief_markdown: z.string(), brief_sha256: hash, warnings: z.array(z.string()),
      recipe_version: z.literal(1), next_step: z.string(),
    }),
  }, (input) => respond(async () => {
    const task = taskFrom(input, input.problem || input.originals ? "repair" : "create");
    if (task.kind === "repair") {
      if (task.recipe === "lista" || !input.problem?.trim() || !input.criterion?.trim() || !input.originals)
        throw new InputIssue("Para reparar una página indica el fallo, el criterio y los archivos originales.");
      task.problem = input.problem;
      task.baseline = await suppliedFiles(input.originals);
    }
    rejectTaskCredentials(task);
    const brief = compileBrief(task);
    checkOutput(brief);
    return {
      summary: "Instrucciones preparadas. Revísalas antes de usarlas.",
      brief_markdown: brief, brief_sha256: await sha256(brief), warnings: warnings(brief), recipe_version: 1,
      next_step: "Revisa las instrucciones y decide dónde usarlas.",
    };
  }));

  server.registerTool("verify_artifact", {
    title: "Comprobar una respuesta", annotations,
    description: "Analiza una lista o archivos HTML, CSS y JavaScript como texto. Con previous_files compara las mismas comprobaciones y detecta regresiones.",
    inputSchema: z.strictObject({
      ...taskFields, files,
      previous_files: files.optional().describe("Versión anterior de los archivos autorizados por la persona."),
      repair_check: z.string().min(1).max(60).optional().describe("Identificador de un fallo que la persona quiera corregir."),
    }),
    outputSchema: z.strictObject({
      summary, ...evidenceFields, limitation: z.string(), repair_markdown: z.string(),
      artifacts: z.array(z.strictObject({ name: z.string(), sha256: hash })), recipe_version: z.literal(1),
    }),
  }, (input) => respond(async () => {
    const task = taskFrom(input);
    task.candidate = await suppliedFiles(input.files);
    if (input.previous_files) task.baseline = await suppliedFiles(input.previous_files);
    rejectTaskCredentials(task);
    const results = report(task);
    const repair = compileRepair(task, results.evidence, input.repair_check, results.comparison);
    if (input.repair_check !== undefined && !repair)
      throw new InputIssue("Ese control no está entre los fallos actuales. Comprueba primero la respuesta.");
    return {
      summary: line(results.counts) + ". " + limitation,
      ...results, limitation, repair_markdown: repair,
      artifacts: task.candidate.map(({ name, sha256 }) => ({ name, sha256 })), recipe_version: 1,
    };
  }));

  server.registerTool("preview_capsule", {
    title: "Preparar una cápsula de continuación", annotations,
    description: "Genera JSON reimportable y Markdown. Indica un objetivo nuevo o aporta capsule_json para continuar una tarea. Puedes actualizar archivos y notas.",
    inputSchema: z.strictObject({
      ...taskFields, goal: taskFields.goal.optional(), recipe: recipe.optional(),
      capsule_json: capsuleInput.optional(), files: files.optional(), notes: z.string().max(4000).optional(),
      include_artifacts: z.boolean().default(false).describe("Usa true solo si la persona pidió incluir archivos, respuesta e instrucciones."),
    }),
    outputSchema: z.strictObject({
      summary, capsule_json: z.string(), capsule_markdown: z.string(), artifacts_included: z.int().nonnegative(),
      requires_artifacts_for_recheck: z.boolean(),
    }),
  }, (input) => respond(async () => {
    if (input.capsule_json && [input.goal, input.recipe, input.criterion, input.constraints].some((field) => field !== undefined))
      throw new InputIssue("Usa una cápsula para continuar o indica los datos de una tarea nueva.");
    const task = input.capsule_json ? await readCapsule(input.capsule_json)
      : taskFrom({ ...input, goal: input.goal ?? "", recipe: input.recipe ?? "pagina" });
    if (input.notes !== undefined) task.notes = input.notes;
    if (input.files) {
      task.candidate = await suppliedFiles(input.files);
      task.pasted = "";
    }
    rejectTaskCredentials(task);
    const { evidence, comparison } = report(task);
    const include = input.include_artifacts;
    const shared = include ? task : { ...task, baseline: [], candidate: [], pasted: "", brief: "" };
    const capsule_json = capsuleJSON(shared, evidence);
    const capsule_markdown = capsuleMarkdown(shared, evidence, include ? "full" : "compact", comparison);
    checkOutput(capsule_json, capsule_markdown);
    return {
      summary: "Cápsula preparada para revisar. " +
        (include ? "Incluye los archivos y el texto guardados en el proyecto." : "La vista previa conserva criterios e informe sin incluir archivos ni instrucciones."),
      capsule_json, capsule_markdown, artifacts_included: shared.baseline.length + shared.candidate.length,
      requires_artifacts_for_recheck: !include && task.candidate.length > 0,
    };
  }));

  server.registerTool("get_task_status", {
    title: "Revisar una cápsula existente", annotations,
    description: "Valida esquema y hashes de una cápsula JSON. Recalcula la evidencia estática a partir de sus archivos.",
    inputSchema: z.strictObject({ capsule_json: capsuleInput }),
    outputSchema: z.strictObject({
      summary, ...evidenceFields, limitation: z.string(), task_id: z.string(), goal: z.string(), recipe,
    }),
  }, (input) => respond(async () => {
    const task = await readCapsule(input.capsule_json);
    rejectTaskCredentials(task);
    const results = report(task);
    return {
      summary: line(results.counts) + ". " + limitation,
      ...results, limitation, task_id: task.id, goal: task.goal, recipe: task.recipe,
    };
  }));

  return server;
}

serveStdio(buildServer, {
  transport: new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: CAPSULE_LIMIT + 3 * IMPORT_LIMIT }),
  onerror: () => process.stderr.write("FreeTier Pilot: error en la comunicación MCP.\n"),
});
