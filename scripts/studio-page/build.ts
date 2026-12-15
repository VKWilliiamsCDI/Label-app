/**
 * Standalone, password-locked build of the label builder:
 *
 *   STUDIO_PAGE_PASSWORD=... bun run studio:page [out.html]
 *
 * Bundles scripts/studio-page/entry.tsx (React + the builder + the catalog),
 * encrypts the bundle with AES-GCM under a PBKDF2 key from the password, and
 * writes one HTML file that shows only a password box until it is unlocked.
 * The password is never written to the file or the repo.
 */
import { createCipheriv, pbkdf2Sync, randomBytes } from "node:crypto";
import { dirname, join } from "node:path";

const password = process.env["STUDIO_PAGE_PASSWORD"];
if (!password) {
  console.error("Set STUDIO_PAGE_PASSWORD.");
  process.exit(1);
}
const out = process.argv[2] ?? "label-studio.html";
const here = dirname(new URL(import.meta.url).pathname);

const result = await Bun.build({
  entrypoints: [join(here, "entry.tsx")],
  target: "browser",
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [
    {
      // catalog label images aren't used by the builder: import them as empty strings
      name: "stub-images",
      setup(build) {
        build.onLoad({ filter: /\.(jpe?g|png|webp|gif)$/ }, () => ({
          contents: "export default ''",
          loader: "js",
        }));
      },
    },
    {
      // PDF fonts: inline as data: URLs so the one-file page can still embed them
      name: "inline-fonts",
      setup(build) {
        build.onLoad({ filter: /\.ttf$/ }, async (args) => ({
          contents: `export default ${JSON.stringify(
            "data:font/ttf;base64," +
              Buffer.from(await Bun.file(args.path).arrayBuffer()).toString("base64"),
          )}`,
          loader: "js",
        }));
      },
    },
  ],
});
if (!result.success) {
  for (const l of result.logs) console.error(l);
  process.exit(1);
}
let js = "";
let css = "";
for (const o of result.outputs) {
  if (o.path.endsWith(".js")) js += await o.text();
  else if (o.path.endsWith(".css")) css += await o.text();
}
const payload = JSON.stringify({ js, css });
const salt = randomBytes(16);
const iv = randomBytes(12);
const key = pbkdf2Sync(password, salt, 250000, 32, "sha256");
const c = createCipheriv("aes-256-gcm", key, iv);
const ct = Buffer.concat([c.update(payload, "utf8"), c.final(), c.getAuthTag()]);
const tpl = await Bun.file(join(here, "template.html")).text();
await Bun.write(
  out,
  tpl
    .replace("__SALT__", salt.toString("base64"))
    .replace("__IV__", iv.toString("base64"))
    .replace("__CT__", ct.toString("base64")),
);
console.log(
  `${out}: ${(js.length / 1024).toFixed(0)} KB js, ${(css.length / 1024).toFixed(0)} KB css, encrypted`,
);
