"use strict";

window.addEventListener("message", (event) => {
  const request = event.data;
  if (event.source !== window.parent || !event.origin.startsWith("chrome-extension://") ||
      !request || !/^[a-f0-9-]{36}$/.test(request.nonce) || typeof request.html !== "string" ||
      request.html.length > 256 * 1024 || !["aplicacion", "marketing", "comunidad"].includes(request.recipe)) return;

  // The candidate stays inert. Only the fixed controls created below are interactive.
  const candidate = document.implementation.createHTMLDocument().createElement("template");
  candidate.innerHTML = request.html;
  let status = "not_run";
  let observed = "No se encontró el elemento que requiere esta simulación.";
  if (request.recipe === "aplicacion") {
    const original = candidate.content.querySelector("form input#task");
    if (original) {
      const field = document.createElement("input");
      field.required = original.hasAttribute("required");
      field.disabled = original.matches(":disabled");
      field.readOnly = original.hasAttribute("readonly");
      const blocksEmpty = !field.checkValidity();
      status = blocksEmpty ? "pass" : "fail";
      observed = blocksEmpty ? "El campo obligatorio vacío es inválido en la simulación." : "El campo vacío es válido en la simulación.";
    }
  } else {
    const id = request.recipe === "marketing" ? "menu" : "actividades";
    const originalLink = candidate.content.querySelector('a[href="#' + id + '"]');
    const originalTarget = candidate.content.querySelector('section[id="' + id + '"]');
    const page = document.createElement("div");
    const link = document.createElement("a");
    link.href = "#" + id;
    const target = document.createElement("section");
    target.id = id;
    if (originalTarget && !originalTarget.closest("[hidden]")) page.append(target);
    link.addEventListener("click", (click) => {
      click.preventDefault();
      const found = Boolean(page.querySelector("#" + id));
      status = found ? "pass" : "fail";
      observed = found ? "El enlace encontró su destino en la simulación." : "El enlace quedó sin un destino visible en la simulación.";
    });
    if (originalLink && !originalLink.closest("[hidden]")) link.click();
  }
  window.parent.postMessage({ nonce: request.nonce, status, observed }, event.origin);
});
