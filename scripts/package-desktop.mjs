import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { zipSync } from "fflate";

const root = new URL("../", import.meta.url);
const output = new URL(".output/desktop/", root);
const read = (path) => readFile(new URL(path, root));
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const release = JSON.parse(await read("apps/desktop/release.json"));
const { name, displayName, version, author, description } = release;
const serverPath = "server/pilot.cjs";
const result = await build({
  absWorkingDir: fileURLToPath(root), entryPoints: ["apps/desktop/server.ts"], platform: "node",
  bundle: true, target: "node20", format: "cjs", metafile: true, minify: true, write: false, outfile: serverPath,
});
const [bundle] = result.outputFiles;
assert(bundle, "Falta el servidor de escritorio.");
const [bundleMeta] = Object.values(result.metafile.outputs);
assert(bundleMeta.imports.every((entry) => entry.external && entry.path.startsWith("node:")),
  "El servidor debe poder arrancar sin buscar paquetes npm externos.");
const desktopComponents = new Set();
for (const [input, meta] of Object.entries(bundleMeta.inputs)) {
  const match = input.replaceAll("\\", "/").match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
  if (match && meta.bytesInOutput > 0) desktopComponents.add(match[1]);
}

const lock = JSON.parse(await read("package-lock.json"));
const common = { [serverPath]: bundle.contents, LICENSE: await read("LICENSE") };
for (const path of ["licenses/ecc/LICENSE", "licenses/ecc/ADAPTATIONS.md"]) common[path] = await read(path);
const notices = ["Flujos adaptados de ECC 2.2.3 · MIT · licenses/ecc/ADAPTATIONS.md"];
const components = [];
for (const path of [...desktopComponents].sort()) {
  const info = lock.packages[path];
  assert(info?.license, "Licencia faltante para " + path);
  const component = path.split("node_modules/").at(-1);
  const dir = new URL(path + "/", root);
  const licenses = (await readdir(dir)).filter((file) => /^(license|copying|notice)(\.|$)/i.test(file)).sort();
  assert(licenses.length, "Aviso de licencia faltante para " + component);
  for (const file of licenses) common["licenses/" + component + "/" + file] = await read(path + "/" + file);
  notices.push(component + "@" + info.version + " · " + info.license);
  components.push({
    type: "library", name: component, version: info.version,
    purl: "pkg:npm/" + component.replace("@", "%40") + "@" + info.version,
    licenses: [{ license: { id: info.license } }],
  });
}
common["THIRD_PARTY_NOTICES.txt"] = Buffer.from(notices.join("\n") + "\n");
const sbom = json({
  $schema: "http://cyclonedx.org/schema/bom-1.5.schema.json",
  bomFormat: "CycloneDX", specVersion: "1.5", version: 1,
  metadata: { component: { type: "application", name, version, licenses: [{ license: { id: "MIT" } }] } },
  components,
});

const openai = {
  ...common,
  "plugin.json": Buffer.from(json({
    $schema: "https://agent-plugins.org/schemas/1.0.0/plugin.schema.json",
    name, version, description, author: { name: author }, license: "MIT",
    extensions: { "com.openai": { interface: {
      displayName, shortDescription: "Prepara, comprueba y retoma una tarea web.",
      developerName: author,
      defaultPrompt: ["Ayúdame a preparar mi primera aplicación web.", "Comprueba este HTML con FreeTier Pilot."],
    } } },
  })),
  "mcp.json": Buffer.from(json({
    $schema: "https://agent-plugins.org/schemas/1.0.0/mcp.schema.json",
    mcpServers: {
      freetier_pilot: { type: "stdio", command: "node", args: ["${PLUGIN_ROOT}/" + serverPath], cwd: "${PLUGIN_ROOT}" },
    },
  })),
  "skills/freetier-pilot/SKILL.md": await read("apps/desktop/skills/freetier-pilot/SKILL.md"),
};
const claude = {
  ...common,
  "manifest.json": Buffer.from(json({
    manifest_version: "0.3", name, display_name: displayName, version, description,
    author: { name: author }, license: "MIT",
    compatibility: { runtimes: { node: ">=20" } },
    server: { type: "node", entry_point: serverPath, mcp_config: { command: "node", args: ["${__dirname}/" + serverPath] } },
    tools: [
      { name: "preview_brief", description: "Prepara instrucciones." },
      { name: "verify_artifact", description: "Comprueba archivos como texto." },
      { name: "preview_capsule", description: "Prepara una cápsula." },
      { name: "get_task_status", description: "Revisa una cápsula." },
    ],
  })),
};

function archive(files) {
  return zipSync(Object.fromEntries(Object.keys(files).sort().map((path) =>
    [path, [files[path], { mtime: new Date(2026, 0, 1), attrs: 0, os: 0 }]])));
}
const artifacts = {
  ["FreeTier-Pilot-" + version + "-openai-desktop.zip"]: archive(openai),
  ["FreeTier-Pilot-" + version + "-claude-desktop.mcpb"]: archive(claude),
  ["FreeTier-Pilot-" + version + "-desktop-sbom.cdx.json"]: sbom,
};
await mkdir(output, { recursive: true });
const hashes = [];
for (const [path, bytes] of Object.entries(artifacts)) {
  await writeFile(new URL(path, output), bytes);
  hashes.push(createHash("sha256").update(bytes).digest("hex") + "  " + path);
}
await writeFile(new URL("SHA256SUMS.txt", output), hashes.join("\n") + "\n");
await writeFile(new URL("FreeTier-Pilot-" + version + "-desktop-sha256.txt", output), hashes.join("\n") + "\n");
console.log(hashes.join("\n"));
