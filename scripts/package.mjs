import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { zipSync } from "fflate";

const root = new URL("../", import.meta.url);
const build = new URL(".output/chrome-mv3/", root);
const release = new URL(".output/releases/", root);
const readJSON = async (filename, directory = root) =>
  JSON.parse(await readFile(new URL(filename, directory), "utf8"));
const manifest = await readJSON("manifest.json", build);
const pkg = await readJSON("package.json");
assert.equal(manifest.version, pkg.version);
assert.equal(manifest.manifest_version, 3);
assert.deepEqual([...manifest.permissions].sort(), ["sidePanel", "storage"]);
for (const field of ["host_permissions", "optional_host_permissions", "content_scripts", "web_accessible_resources"])
  assert.equal(manifest[field], undefined, field);
assert.equal(manifest.side_panel.default_path, "sidepanel.html");
assert.deepEqual(manifest.sandbox.pages, ["checks-sandbox.html"]);
assert.match(manifest.content_security_policy.sandbox, /^sandbox allow-scripts;/);
for (const value of Object.values(manifest.content_security_policy)) assert.match(value, /connect-src 'none'/);
for (const filename of [
  "sidepanel.html", "background.js", "checks-sandbox.html", "checks-sandbox.js",
]) await readFile(new URL(filename, build));

const entries = new Map();
async function collect(directory, prefix = "") {
  for (const item of await readdir(directory, { withFileTypes: true })) {
    const path = new URL(encodeURIComponent(item.name) + (item.isDirectory() ? "/" : ""), directory);
    if (item.isDirectory()) await collect(path, prefix + item.name + "/");
    else if (item.isFile()) entries.set(prefix + item.name, await readFile(path));
  }
}
await collect(build);
entries.set("LICENSE", await readFile(new URL("LICENSE", root)));
const packageLock = await readJSON("package-lock.json");
const runtime = Object.entries(packageLock.packages).filter(([path, info]) => path && !info.dev);
const bundledHelpers = ["wxt", "@wxt-dev/browser", "vite"];
for (const name of bundledHelpers) {
  const path = "node_modules/" + name;
  if (packageLock.packages[path]) runtime.push([path, packageLock.packages[path]]);
}
const notices = ["Licencias de componentes de FreeTier Pilot " + pkg.version, ""];
for (const path of ["licenses/ecc/LICENSE", "licenses/ecc/ADAPTATIONS.md"])
  entries.set(path, await readFile(new URL(path, root)));
notices.push("Flujos adaptados de ECC 2.2.3 · MIT · licenses/ecc/ADAPTATIONS.md");
const components = [];
for (const [path, info] of runtime) {
  const name = path.split("node_modules/").at(-1);
  assert(info.license, "Falta la licencia de " + name);
  components.push({
    type: "library", name, version: info.version,
    purl: "pkg:npm/" + name.replace("@", "%40") + "@" + info.version,
    licenses: [{ license: { id: info.license } }],
  });
  const dir = new URL(path + "/", root);
  if (name === "wxt") {
    assert.equal(info.version, "0.21.5", "Actualiza el aviso de WXT al cambiar la versión.");
    entries.set("licenses/wxt/LICENSE", await readFile(new URL("licenses/wxt/LICENSE", root)));
    notices.push("wxt@0.21.5 · MIT · licenses/wxt/LICENSE · https://github.com/wxt-dev/wxt/blob/wxt-v0.21.5/LICENSE");
    continue;
  }
  const filenames = (await readdir(dir)).filter((filename) => /^(license|copying|notice)(\.|$)/i.test(filename));
  assert(filenames.length, "Falta el aviso de licencia de " + name);
  for (const filename of filenames) {
    const output = "licenses/" + name + "/" + filename;
    entries.set(output, await readFile(new URL(filename, dir)));
    notices.push(name + "@" + info.version + " · " + info.license + " · " + output);
  }
}
entries.set("THIRD_PARTY_NOTICES.txt", Buffer.from(notices.join("\n") + "\n"));
const sbom = {
  $schema: "http://cyclonedx.org/schema/bom-1.5.schema.json",
  bomFormat: "CycloneDX", specVersion: "1.5", version: 1,
  metadata: { component: {
    type: "application", name: pkg.name, version: pkg.version, description: "FreeTier Pilot para Chrome",
    licenses: [{ license: { id: pkg.license } }],
  } },
  components,
};

const archive = zipSync(Object.fromEntries([...entries.keys()].sort().map((path) => [
  path, [entries.get(path), { mtime: new Date(2026, 0, 1), attrs: 0, os: 0 }],
])));
const filename = "FreeTier-Pilot-" + pkg.version + "-chrome.zip";
const sbomFilename = "FreeTier-Pilot-" + pkg.version + "-sbom.cdx.json";
const sbomText = JSON.stringify(sbom, null, 2) + "\n";
const hash = (value) => createHash("sha256").update(value).digest("hex");
const checksums = hash(archive) + "  " + filename + "\n" + hash(sbomText) + "  " + sbomFilename + "\n";
await mkdir(release, { recursive: true });
await Promise.all([
  writeFile(new URL(filename, release), archive),
  writeFile(new URL(sbomFilename, release), sbomText),
  writeFile(new URL("SHA256SUMS.txt", release), checksums),
  writeFile(new URL("FreeTier-Pilot-" + pkg.version + "-chrome-sha256.txt", release), checksums),
]);
console.log(checksums.trimEnd());
