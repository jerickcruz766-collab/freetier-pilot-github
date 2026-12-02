import { parse as htmlParse, type DefaultTreeAdapterTypes as Html } from "parse5";
import { parse as jsParse } from "acorn";
import cssParse from "css-tree/parser";
import cssWalk from "css-tree/walker";
import { type Task, type Evidence } from "./pilot.ts";
import "./list-checks.js";

declare global {
  var PilotChecks: {
    checkListResponse: (response: string, rules: { purpose: string; count: number; maxWords: number }) =>
      { checks: { id: string; status: "pass" | "fail" | "human"; expected: string; observed: string }[] };
  };
}

export function unwrap(text: string) {
  const marker = String.fromCharCode(96);
  const start = new RegExp("^\\s*(" + marker + "{3,})(?:html?|text)?[ \\t]*\\r?\\n", "i").exec(text);
  if (!start) return text;
  const closing = text.trimEnd().lastIndexOf("\n" + start[1]);
  const end = closing + 1;
  if (closing < start[0].length - 1 || text.slice(end).trimEnd() !== start[1]) return text;
  return text.slice(start[0].length, closing).replace(/\r$/, "");
}

function documentElements(document: Html.Node) {
  const elements: Html.Element[] = [];
  const pending = [document];
  while (pending.length > 0) {
    const node = pending.pop()!;
    if ("tagName" in node) elements.push(node);
    if ("childNodes" in node) {
      for (const child of node.childNodes) pending.push(child);
    }
  }
  return elements;
}

const attr = (node: Html.Element, name: string) => node.attrs.find((item) => item.name === name)?.value;
const bodyText = (node: Html.Element) => node.childNodes
  .filter((child) => child.nodeName === "#text")
  .map((child) => (child as Html.TextNode).value)
  .join("");

function check(id: string, expected: string, observed: string, ok: boolean): Evidence {
  return { id, expected, observed, level: "static", status: ok ? "pass" : "fail" };
}

function pending(expected: string): Evidence {
  return { id: "manual", expected, observed: "Pendiente de comprobación.", level: "human", status: "not_run" };
}

function remote(value: string) {
  return /(?:^|[\s,("'])(?:(?:[a-z][a-z0-9+.-]*:)?\/\/|(?:https?|wss?|ftp):|javascript:)/i.test(value.trim());
}

const NETWORK_APIS = new Set(["fetch", "XMLHttpRequest", "WebSocket", "EventSource", "sendBeacon", "RTCPeerConnection", "Worker", "SharedWorker", "open"]);

function usesNetworkPattern(tree: object) {
  const stack: unknown[] = [tree];
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== "object") continue;
    if (Array.isArray(value)) {
      for (const item of value) stack.push(item);
      continue;
    }
    const node = value as Record<string, unknown>;
    if (node.type === "ImportExpression" || node.type === "ImportDeclaration" || node.type === "ExportAllDeclaration")
      return true;
    if ((node.type === "Identifier" && NETWORK_APIS.has(String(node.name))) ||
        (node.type === "Literal" && typeof node.value === "string" && (remote(node.value) || NETWORK_APIS.has(node.value))))
      return true;
    for (const child of Object.values(node)) stack.push(child);
  }
  return false;
}

export function verify(task: Task): Evidence[] {
  const [first] = task.candidate;
  if (!first)
    return [{ ...pending(task.criterion || "Importar una respuesta"), id: "artifact", level: "static" }];
  if (task.recipe === "lista") {
    if (task.candidate.length !== 1 || !/\.txt$/i.test(first.name))
      return [check("list-text", "Una respuesta de texto.", "Pega la lista o abre un solo archivo TXT.", false),
        pending("Confirma que los nombres encajan con tu objetivo.")];
    const result = PilotChecks.checkListResponse(first.text, { purpose: task.goal, count: 5, maxWords: 3 });
    return result.checks.map((item) => item.status === "human"
      ? { ...pending(item.expected), observed: item.observed }
      : { ...item, level: "static", status: item.status });
  }

  const html = task.candidate.filter((file) => /\.html?$/i.test(file.name));
  const htmlErrors: string[] = [];
  const jsErrors: string[] = [];
  const cssErrors: string[] = [];
  const network = new Set<string>();
  let countScripts = 0;
  let countStyles = 0;
  const knownFiles = new Set(task.candidate.map((file) => file.name));
  const missing = new Set<string>();
  const js = (text: string, origin: string, sourceType: "module" | "script") => {
    countScripts++;
    try {
      const tree = jsParse(text, { ecmaVersion: "latest", sourceType, allowReturnOutsideFunction: origin.includes(" (evento)") });
      if (usesNetworkPattern(tree)) network.add(origin);
    } catch {
      jsErrors.push(origin);
    }
  };
  const css = (text: string, origin: string, context: "stylesheet" | "declarationList" = "stylesheet") => {
    countStyles++;
    try {
      const ast = cssParse(text, { context, onParseError: (error) => { throw error; } });
      cssWalk(ast, (node) => {
        if ((node.type === "Url" && remote(node.value)) || (node.type === "Atrule" && node.name.toLowerCase() === "import"))
          network.add(origin);
      });
    } catch {
      cssErrors.push(origin);
    }
  };
  const documents = html.map((file) => {
    if (!/^\s*</.test(file.text)) htmlErrors.push(file.name);
    const nodes = documentElements(htmlParse(file.text, { onParseError(error) {
      if (error.code !== "missing-doctype") htmlErrors.push(file.name);
    } }));
    for (const node of nodes) {
      if (["iframe", "frame", "object", "embed", "base"].includes(node.tagName) ||
          (node.tagName === "meta" && attr(node, "http-equiv")?.toLowerCase() === "refresh"))
        network.add(file.name + " · " + node.tagName);
      for (const { name, value } of node.attrs) {
        if (["src", "srcset", "href", "action", "formaction", "poster", "ping", "data", "background"].includes(name) && remote(value))
          network.add(file.name + " · " + name);
        if (["src", "href"].includes(name) && /\.(?:css|(?:m|c)?js)(?:[?#].*)?$/i.test(value) && !remote(value)) {
          const folder = file.name.includes("/") ? file.name.slice(0, file.name.lastIndexOf("/") + 1) : "";
          const normalized = (value.split(/[?#]/, 1)[0] ?? "").replace(/^\.\//, "");
          if (!knownFiles.has(folder + normalized)) missing.add(normalized);
        }
        if (name === "style") css(value, file.name + " (estilo)", "declarationList");
        if (name.startsWith("on")) js(value, file.name + " (evento)", "script");
      }
      if (node.tagName === "script" && !attr(node, "src")) {
        const type = attr(node, "type")?.toLowerCase().trim() || "";
        if (["", "module", "text/javascript", "application/javascript"].includes(type))
          js(bodyText(node), file.name, type === "module" ? "module" : "script");
      }
      if (node.tagName === "style") css(bodyText(node), file.name);
    }
    return nodes;
  });
  for (const file of task.candidate) {
    if (/\.(?:m|c)?js$/i.test(file.name)) js(file.text, file.name, "module");
    if (/\.css$/i.test(file.name)) css(file.text, file.name);
  }
  const good = (items: string[]) => [...new Set(items)].join(", ");
  const primary = documents[html.findIndex((file) => file.name.toLowerCase() === "index.html")] ?? documents[0] ?? [];
  const nodeWith = (tag: string, name?: string, value?: string) => primary.some((node) =>
    node.tagName === tag && (!name || attr(node, name) === value));
  const result = [
    check("html", "HTML con contenido y sin errores de sintaxis detectados.",
      !html.length ? "Falta un archivo HTML." : htmlErrors.length ? "Revisa " + good(htmlErrors) + "." : "Estructura analizada.",
      html.length > 0 && !htmlErrors.length),
    check("heading", "Un encabezado principal en el HTML.", nodeWith("h1") ? "Se encontró un h1." : "No se encontró h1.", nodeWith("h1")),
    check("resources", "Recursos locales incluidos y sin patrones de red reconocidos.",
      network.size || missing.size
        ? [...network, ...[...missing].map((path) => "Falta " + path)].join(", ")
        : "La revisión estática no detectó coincidencias.",
      !network.size && !missing.size),
  ];
  if (countScripts) result.push(check("javascript", "JavaScript que el analizador pueda leer.",
    jsErrors.length ? "Revisa " + good(jsErrors) + "." : "Sintaxis analizada.", !jsErrors.length));
  if (countStyles) result.push(check("css", "CSS que el analizador pueda leer.",
    cssErrors.length ? "Revisa " + good(cssErrors) + "." : "Sintaxis analizada.", !cssErrors.length));
  if (task.recipe === "aplicacion") {
    const form = nodeWith("form") && nodeWith("input", "id", "task") && (nodeWith("ul", "id", "tasks") || nodeWith("ol", "id", "tasks"));
    result.push(check("task-form", "Formulario con campo #task y lista #tasks.",
      form ? "Se encontraron los elementos." : "Falta alguno de los elementos.", form));
  }
  if (task.recipe === "marketing" || task.recipe === "comunidad") {
    const target = task.recipe === "marketing" ? "menu" : "actividades";
    const link = nodeWith("a", "href", "#" + target) && nodeWith("section", "id", target);
    result.push(check("local-link", "Enlace y sección #" + target + ".", link ? "Se encontró el destino." : "El enlace o el destino faltan.", link));
  }
  return [...result, pending(task.criterion || "Confirma la interacción, el contenido y el diseño en un navegador.")];
}
