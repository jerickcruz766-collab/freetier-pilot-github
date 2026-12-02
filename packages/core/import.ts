import { Unzip, UnzipInflate } from "fflate";
import { artifacts, FILE_LIMIT, IMPORT_LIMIT, validName } from "./pilot.ts";

const decode = (bytes: Uint8Array) => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes);

export function unzipText(bytes: Uint8Array) {
  if (bytes.length > IMPORT_LIMIT || bytes.length < 22) throw new Error("Usa un ZIP de hasta 1 MiB.");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557)) {
    if (view.getUint32(end, true) === 0x06054b50 && end + 22 + view.getUint16(end + 20, true) === bytes.length) break;
    end--;
  }
  if (end < Math.max(0, bytes.length - 65557) || view.getUint16(end + 4, true) || view.getUint16(end + 6, true))
    throw new Error("El ZIP está incompleto o usa varios discos.");
  const count = view.getUint16(end + 10, true);
  if (count !== view.getUint16(end + 8, true) || count > 20) throw new Error("El ZIP debe contener hasta 20 entradas.");
  const files: { name: string; text: string }[] = [];
  let total = 0;
  let entries = 0;
  let expectedFiles = 0;
  let limitExceeded = false;
  const reader = new Unzip((file) => {
    if (++entries > count) throw new Error("El índice del ZIP no coincide.");
    if (file.name.endsWith("/")) {
      file.terminate();
      return;
    }
    if (!validName(file.name)) throw new Error("El ZIP contiene una ruta o tipo de archivo inválido.");
    if ((file.originalSize ?? 0) > FILE_LIMIT)
      throw new Error("Los archivos del ZIP superan los límites de texto.");
    expectedFiles++;
    let size = 0;
    const chunks: Uint8Array[] = [];
    file.ondata = (error, chunk, final) => {
      if (error) throw new Error("No se pudo leer un archivo del ZIP.");
      total += chunk.length;
      size += chunk.length;
      if (size > FILE_LIMIT || total > IMPORT_LIMIT) limitExceeded = true;
      if (limitExceeded) return;
      chunks.push(chunk);
      if (final) {
        const content = new Uint8Array(size);
        let offset = 0;
        for (const item of chunks) {
          content.set(item, offset);
          offset += item.length;
        }
        files.push({ name: file.name, text: decode(content) });
      }
    };
    file.start();
  });
  reader.register(UnzipInflate);
  for (let offset = 0; offset < bytes.length; offset += 512) {
    reader.push(bytes.subarray(offset, offset + 512), offset + 512 >= bytes.length);
    if (limitExceeded) throw new Error("Los archivos del ZIP superan los límites de texto.");
  }
  if (!files.length || entries !== count || files.length !== expectedFiles)
    throw new Error("El ZIP no contiene los archivos esperados.");
  return files;
}

export async function importFiles(files: File[]) {
  const [first] = files;
  if (!first || files.length > 20) throw new Error("Elige entre 1 y 20 archivos.");
  if (files.length === 1 && /\.zip$/i.test(first.name)) {
    if (first.size > IMPORT_LIMIT) throw new Error("Usa un ZIP de hasta 1 MiB.");
    return artifacts(unzipText(new Uint8Array(await first.arrayBuffer())));
  }
  if (files.some((f) => !validName(f.name) || f.size > FILE_LIMIT) ||
      files.reduce((total, file) => total + file.size, 0) > IMPORT_LIMIT)
    throw new Error("Selecciona archivos de texto compatibles. Máximo 256 KiB por archivo y 1 MiB en total.");
  return artifacts(await Promise.all(files.map(async (file) => ({
    name: file.name, text: decode(new Uint8Array(await file.arrayBuffer())),
  }))));
}
