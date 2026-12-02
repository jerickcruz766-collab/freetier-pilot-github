import { defineConfig } from "wxt";

export default defineConfig({
  srcDir: "apps/extension",
  publicDir: "apps/extension/public",
  manifest: {
    name: "FreeTier Pilot",
    description: "Prepara un objetivo, comprueba una respuesta localmente y continúa en tu chat.",
    minimum_chrome_version: "116",
    permissions: ["sidePanel", "storage"],
    action: { default_title: "Abrir FreeTier Pilot" },
    sandbox: { pages: ["checks-sandbox.html"] },
    content_security_policy: {
      extension_pages: "default-src 'none'; script-src 'self'; style-src 'self'; frame-src 'self'; img-src 'self' data:; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'",
      sandbox: "sandbox allow-scripts; default-src 'none'; script-src 'self'; object-src 'none'; connect-src 'none'; base-uri 'none'; form-action 'none'",
    },
  },
});
