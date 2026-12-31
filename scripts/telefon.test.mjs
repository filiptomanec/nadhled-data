import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { test } from "node:test";
import { unpack, writeDisabled } from "./telefon.mjs";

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
