// Soubory pro výpočet v telefonu a v prohlížeči (release „telefon“, vyrábí je scripts/telefon.mjs v repozitáři nadhled):
// balík se rozbalí do telefon/v1/ mezi statické soubory Workeru. Klienti je čtou přímo, bez webu Nadhledu.

import { execFileSync } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import path from "node:path";

/** Složka verze tvaru dat. Vydané appky čtou svoji verzi napořád, nový tvar patří do nové složky. */
const FOLDER = "telefon/v1";
const FORMAT = 1;
/** Bezplatný Worker unese 20 000 statických souborů, zbytek je rezerva na ostatní data. */
const MAX_FILES = 17_000;

/** Čtou je stránky na jiné adrese (CORS). Verze dat je v adrese (?v=), proto se smí držet týden, index jen hodinu. */
export const HEADERS = `/telefon/*
  Access-Control-Allow-Origin: *
/${FOLDER}/index.json
  Cache-Control: public, max-age=3600
/${FOLDER}/mista/*
  Cache-Control: public, max-age=604800
/${FOLDER}/cesty/*
  Cache-Control: public, max-age=604800
/${FOLDER}/ovzdusi/*
  Cache-Control: public, max-age=604800
`;

const countFiles = (dir) => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).length;

/** Vypnutý výpočet: index s číslem tvaru 0 klienti odmítnou a všechno počítá server webu. */
export async function writeDisabled(root) {
  const dir = path.join(root, FOLDER);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "index.json"), JSON.stringify({ format: 0 }));
  await writeFile(path.join(root, "_headers"), HEADERS);
}

/** Rozbalí balík `archive` a ověří, že je úplný a že mu klienti rozumí. `release` = index.json z release. */
export async function unpack(root, archive, release) {
  const dir = path.join(root, FOLDER);
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  execFileSync("tar", ["-xzf", archive, "-C", dir]);
  const index = JSON.parse(await readFile(path.join(dir, "index.json"), "utf8"));
  const count = countFiles(dir);
  if (release.format !== FORMAT || index.format !== FORMAT) throw new Error(`telefon: neznámý tvar dat ${release.format}/${index.format}`);
  if (count !== release.files) throw new Error(`telefon: v balíku je ${count} souborů místo ${release.files}`);
  if (count > MAX_FILES) throw new Error(`telefon: ${count} souborů, bezplatný Worker jich unese 20 000 i s ostatními daty`);
  await writeFile(path.join(root, "_headers"), HEADERS);
  return count;
}
