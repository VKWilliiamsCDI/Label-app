/**
 * Minimal ZIP reader for logo bundles: reads the central directory and inflates
 * stored or deflated entries with the platform's DecompressionStream ("deflate-raw",
 * built into current Chrome, Edge, Safari, Firefox and Node). No ZIP64, no
 * encryption — those are reported, not guessed at.
 */

export interface ZipEntry {
  /** full path inside the zip, e.g. "logos/merit.png" */
  path: string;
  /** file name without folders, e.g. "merit.png" */
  name: string;
  data: Uint8Array;
}

const SIG_END = 0x06054b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_LOCAL = 0x04034b50;

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart])
    .stream()
    .pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Skip folders, macOS resource forks and dotfiles. */
const junk = (path: string) => /[\\/]$/.test(path) || /(^|[\\/])(__MACOSX|\.)/.test(path);

export async function unzip(
  bytes: Uint8Array,
  keep: (name: string) => boolean = () => true,
): Promise<ZipEntry[]> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  // the end-of-central-directory record sits in the last 64 KB + 22 bytes
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (view.getUint32(i, true) === SIG_END) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error("That isn't a ZIP file (or it's damaged).");
  const count = view.getUint16(end + 10, true);
  let p = view.getUint32(end + 16, true);
  if (p === 0xffffffff || count === 0xffff)
    throw new Error("ZIP64 archives aren't supported; re-zip with a standard tool.");

  const out: ZipEntry[] = [];
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(p, true) !== SIG_CENTRAL) throw new Error("The ZIP's file list is damaged.");
    const flags = view.getUint16(p + 8, true);
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localAt = view.getUint32(p + 42, true);
    const path = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;

    const name = path.split(/[\\/]/).pop() ?? path; // Windows tools may use backslashes
    if (junk(path) || !keep(name)) continue;
    if (flags & 1)
      throw new Error(`"${path}" is password-protected; zip the logos without a password.`);
    if (view.getUint32(localAt, true) !== SIG_LOCAL)
      throw new Error(`"${path}" is damaged in the ZIP.`);
    const start =
      localAt + 30 + view.getUint16(localAt + 26, true) + view.getUint16(localAt + 28, true);
    const raw = bytes.subarray(start, start + compSize);
    if (method === 0) out.push({ path, name, data: raw.slice() });
    else if (method === 8) out.push({ path, name, data: await inflateRaw(raw) });
    else
      throw new Error(
        `"${path}" uses a compression method this reader doesn't support (${method}).`,
      );
  }
  return out;
}

const MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  svg: "image/svg+xml",
  webp: "image/webp",
};

/** image/* type for a logo file name, or null if it isn't a logo format we read */
export const logoMime = (name: string) => MIME[name.toLowerCase().split(".").pop() ?? ""] ?? null;

export const isZip = (f: File) => /\.zip$/i.test(f.name) || /zip/.test(f.type);

/** bytes → data: URL */
export function toDataUrl(data: Uint8Array, mime: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const fr = new FileReader();
    fr.onload = () => resolve(String(fr.result));
    fr.onerror = () => reject(fr.error ?? new Error("Couldn't read the file."));
    fr.readAsDataURL(new Blob([data as BlobPart], { type: mime }));
  });
}
