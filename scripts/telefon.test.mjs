import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import { addZoning, unpack, writeDisabled } from "./telefon.mjs";

async function archive(files) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "telefon-test-"));
  const source = path.join(dir, "zdroj");
  for (const [file, body] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(source, file)), { recursive: true });
    await writeFile(path.join(source, file), body);
  }
  execFileSync("tar", ["--format=ustar", "-czf", path.join(dir, "balik.tar.gz"), "-C", source, "."]);
  return { root: path.join(dir, "public"), file: path.join(dir, "balik.tar.gz") };
}
const FILES = { "index.json": JSON.stringify({ format: 1 }), "mista/1_2.bin": "a", "cesty/1_2.bin": "b" };

test("balík se rozbalí do složky verze a starší soubory zmizí", async () => {
  const { root, file } = await archive(FILES);
  await mkdir(path.join(root, "telefon/v1/mista"), { recursive: true });
  await writeFile(path.join(root, "telefon/v1/mista/stary.bin"), "x");
  assert.equal(await unpack(root, file, { format: 1, files: 3 }), 3);
  assert.equal(await readFile(path.join(root, "telefon/v1/cesty/1_2.bin"), "utf8"), "b");
  assert.match(await readFile(path.join(root, "_headers"), "utf8"), /Access-Control-Allow-Origin: \*/);
});

test("neúplný balík a neznámý tvar skončí chybou, takže se nic nenasadí", async () => {
  const { root, file } = await archive(FILES);
  await assert.rejects(unpack(root, file, { format: 1, files: 4 }), /3 souborů místo 4/);
  await assert.rejects(unpack(root, file, { format: 2, files: 3 }), /neznámý tvar/);
});

test("vypnutý výpočet nechá jen index, který klienti odmítnou", async () => {
  const { root, file } = await archive(FILES);
  await unpack(root, file, { format: 1, files: 3 });
  await writeDisabled(root);
  assert.deepEqual(JSON.parse(await readFile(path.join(root, "telefon/v1/index.json"), "utf8")), { format: 0 });
  await assert.rejects(readFile(path.join(root, "telefon/v1/mista/1_2.bin")));
});

test("územní plány se rozdělí na části obcí a dlaždice a index na ně ukáže", async () => {
  const grid = { lat0: 48.4, lon0: 12, dLat: 0.04, dLon: 0.06, bundle: 8 };
  const { root, file } = await archive({ "index.json": JSON.stringify({ format: 1, generated: "2026-12-31", grid }) });
  await unpack(root, file, { format: 1, files: 1 });
  // Čtverec přes hranici dlaždic 12,06°
  const plot = ["BI", 1, [[12_050_000, 48_410_000, 0, 10_000, 20_000, 0, 0, -10_000, -20_000, 0]]];
  const data = { soubor: "plochy/500-ab.json", bbox: [12.05, 48.41, 12.07, 48.42] };
  await mkdir(path.join(root, "uzemni-plan/plochy"), { recursive: true });
  await writeFile(path.join(root, "uzemni-plan/plochy/500-ab.json"), JSON.stringify({ v: 1, kod: 500, bbox: data.bbox, f: [plot] }));
  const obce = { 500: { nazev: "S daty", data }, 501: { nazev: "Bez dat", data: null } };
  await writeFile(path.join(root, "uzemni-plan/obce.json"), JSON.stringify({ v: 1, generated: "2026-12-03", obce }));

  // 128 částí seznamu obcí, 2 dlaždice a seznam obcí pro mapu
  assert.equal(await addZoning(root), 131);
  const read = async (name) => JSON.parse(gunzipSync(await readFile(path.join(root, "telefon/v1/plany", name))).toString("utf8"));
  const index = JSON.parse(await readFile(path.join(root, "telefon/v1/index.json"), "utf8"));
  assert.deepEqual([index.format, index.generated, index.plany.generated, index.plany.casti], [1, "2026-12-31", "2026-12-03", 128]);
  assert.deepEqual(await read(`obce/${501 % 128}.bin`), { 501: obce[501] });
  assert.deepEqual(await read("plochy/0_0.bin"), { 500: [plot] });
  assert.deepEqual(await read("plochy/1_0.bin"), { 500: [plot] });
  assert.deepEqual(await read("mapa.bin"), { 500: { data } });
  assert.match(await readFile(path.join(root, "_headers"), "utf8"), /\/uzemni-plan\/plochy\/\*\n {2}Access-Control-Allow-Origin: \*/);
});
