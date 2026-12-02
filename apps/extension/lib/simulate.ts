import { browser } from "wxt/browser";
import { type Evidence, type Task } from "../../../packages/core/pilot.ts";

export const canSimulate = (task: Task) =>
  ["aplicacion", "marketing", "comunidad"].includes(task.recipe) &&
  task.candidate.some((item) => /\.html?$/i.test(item.name));

export function simulate(task: Task): Promise<Evidence> {
  const html = task.candidate.find((item) => item.name.toLowerCase() === "index.html") ??
    task.candidate.find((item) => /\.html?$/i.test(item.name));
  const frame = document.createElement("iframe");
  const nonce = crypto.randomUUID();
  const expected = task.recipe === "aplicacion" ? "Validez del campo vacío en una representación del formulario."
    : "Resolución del enlace local en una representación de la página.";
  frame.hidden = true;
  frame.sandbox.add("allow-scripts");
  frame.src = browser.runtime.getURL("/checks-sandbox.html");
  return new Promise((resolve) => {
    const finish = (status: Evidence["status"], observed: string) => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      frame.remove();
      resolve({ id: "simulation", level: "simulated", status, expected, observed });
    };
    const timer = window.setTimeout(() => finish("not_run", "La simulación no respondió dentro del plazo."), 2500);
    function onMessage(event: MessageEvent) {
      const data = event.data;
      if (event.source !== frame.contentWindow || event.origin !== "null" || !data ||
          data.nonce !== nonce || !["pass", "fail", "not_run"].includes(data.status) ||
          typeof data.observed !== "string" || data.observed.length > 200) return;
      finish(data.status, data.observed);
    }
    window.addEventListener("message", onMessage);
    frame.addEventListener("load", () => frame.contentWindow?.postMessage({ nonce, recipe: task.recipe, html: html?.text }, "*"), { once: true });
    document.body.append(frame);
  });
}
