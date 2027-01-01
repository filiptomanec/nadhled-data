// Stáhne soubory z GitHub Releases (osm, osm-chuze, uzemni-plan, telefon) do složky, ze které je kopie-worker nahraje na Cloudflare.
// Stačí Node 22+, bez závislostí.
//
//   node scripts/stahni_kopii.mjs <složka>      (GITHUB_TOKEN zvedne limit dotazů na API GitHubu)
//
// TELEFON_VYPNUTY=1 vypne výpočet v telefonu a v prohlížeči: klienti se pak na všechno ptají webu.
//
// Neúplná data skončí chybou a nenasadí se: kopie na Cloudflare pak zůstane taková, jaká byla.

import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { addZoning, unpack, writeDisabled } from "./telefon.mjs";

const REPO = process.env.GITHUB_REPOSITORY || "filiptomanec/nadhled-data";
const PARALLEL = 8;
const TRIES = 4;
const TIMEOUT_MS = 60_000;

/** Data po dlaždicích (scripts/osm.py a osm_chuze.py v repozitáři nadhled) mají stejný tvar indexu. */
const TILES = { index: "index.json", refs: (doc) => Object.values(doc.bundles).map((bundle) => bundle.soubor) };

/** Release → index a soubory, na které odkazuje. */
const RELEASES = {
  osm: TILES,
  "osm-chuze": TILES,
  "uzemni-plan": { index: "obce.json", refs: (doc) => Object.values(doc.obce).flatMap((obec) => obec.data?.soubor ?? []) },
};

async function get(url, headers = {}) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    } catch (error) {
      if (attempt >= TRIES) throw new Error(`${url}: ${error.message}`);
      await new Promise((resolve) => setTimeout(resolve, attempt * 2_000));
    }
  }
}

async function api(url) {
  const token = process.env.GITHUB_TOKEN;
  const headers = { Accept: "application/vnd.github+json", ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  return JSON.parse(await get(`https://api.github.com/repos/${REPO}${url}`, headers));
}

async function assetsOf(tag) {
  const { id } = await api(`/releases/tags/${tag}`);
  const out = [];
  for (let page = 1; ; page++) {
    const batch = await api(`/releases/${id}/assets?per_page=100&page=${page}`);
    out.push(...batch);
    // „.nove“ = index, který se právě nahrává (data_store.mjs v repozitáři nadhled)
    if (batch.length < 100) return out.filter((asset) => asset.state === "uploaded" && !asset.name.endsWith(".nove"));
  }
}

const sha256 = (body) => `sha256:${createHash("sha256").update(body).digest("hex")}`;

/** Soubor z minulého běhu se stejným otiskem se znovu nestahuje. */
async function alreadyHere(file, asset) {
  if (!asset.digest || !(await stat(file).catch(() => null))) return false;
  return sha256(await readFile(file)) === asset.digest;
}

async function download(dir, asset) {
  const file = path.join(dir, asset.name.replaceAll("__", "/"));
  if (await alreadyHere(file, asset)) return;
  const body = await get(asset.browser_download_url);
  if (body.length !== asset.size) throw new Error(`${asset.name}: ${body.length} B místo ${asset.size} B`);
  if (asset.digest && sha256(body) !== asset.digest) throw new Error(`${asset.name}: nesedí otisk souboru`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, body);
}

async function mirror(tag, root) {
  const { index, refs } = RELEASES[tag];
  const dir = path.join(root, tag);
  const assets = await assetsOf(tag);
  const queue = [...assets];
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      for (let asset = queue.shift(); asset; asset = queue.shift()) await download(dir, asset);
    }),
  );
  const have = new Set(assets.map((asset) => asset.name.replaceAll("__", "/")));
  const wanted = refs(JSON.parse(await readFile(path.join(dir, index), "utf8")));
  const missing = wanted.filter((rel) => !have.has(rel));
  if (!wanted.length || missing.length) throw new Error(`${tag}: v release chybí ${missing.length} z ${wanted.length} souborů indexu`);
  await removeOld(dir, have);
  const megabytes = assets.reduce((sum, asset) => sum + asset.size, 0) / 1e6;
  console.log(`${tag}: ${assets.length} souborů, ${megabytes.toFixed(0)} MB`);
}

/** Soubory z minulého běhu, které už v release nejsou. */
async function removeOld(dir, have) {
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    if (!have.has(path.relative(dir, file).split(path.sep).join("/"))) await rm(file);
  }
}

/** Balík pro telefony: má přes 25 MB (strop jednoho souboru Workeru), stahuje se proto stranou a nasadí se rozbalený. */
async function deviceFiles(root) {
  if (process.env.TELEFON_VYPNUTY === "1") {
    await writeDisabled(root);
    return console.log("telefon: výpočet v telefonu je vypnutý (TELEFON_VYPNUTY)");
  }
  const assets = new Map((await assetsOf("telefon")).map((asset) => [asset.name, asset]));
  const release = JSON.parse(await get(assets.get("index.json").browser_download_url));
  const archive = assets.get(release.soubor);
  if (!archive) throw new Error(`telefon: v release chybí ${release.soubor}`);
  const dir = await mkdtemp(path.join(os.tmpdir(), "telefon-"));
  try {
    await download(dir, archive);
    console.log(`telefon: ${await unpack(root, path.join(dir, archive.name), release)} souborů ze dne ${release.generated}`);
    console.log(`telefon: ${await addZoning(root)} souborů územních plánů`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const root = process.argv[2];
if (!root) {
  console.error("Použití: node scripts/stahni_kopii.mjs <složka>");
  process.exit(1);
}
for (const tag of Object.keys(RELEASES)) await mirror(tag, root);
await deviceFiles(root);
