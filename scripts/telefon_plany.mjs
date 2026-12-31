// Územní plány pro telefon a prohlížeč: ze stažených dat (obce.json a plochy obcí, scripts/uzemni_plany.py) udělá malé
// soubory, aby si klient pro jedno místo nestahoval celý index obcí (1,9 MB) ani plochy celého města.
//
// Na Cloudflare je vyrábí kopie tohohle souboru v repozitáři nadhled-data při každém přenosu dat, takže vždycky patří
// k plochám, které tam zrovna leží. Shodu s výpočtem serveru hlídá lib/on-device/zoning.test.ts.
//
//   plany/obce/<část>.bin    gzip JSON { kód obce: záznam z obce.json }, část = kód obce % ZONING_PARTS
//   plany/plochy/<x_y>.bin   gzip JSON { kód obce: plochy, které do dlaždice zasahují }
//   plany/mapa.bin           gzip JSON { kód obce: { data: { soubor, bbox } } } všech obcí s plochami
//
// Dlaždici má celý obdélník každé obce s plochami: chybějící soubor tak vždycky znamená poruchu, ne prázdné místo.

import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

const ZONING_PARTS = 128;
/** Souřadnice ploch jsou celá čísla v milióntinách stupně (ZONING_SCALE v lib/zoning/logic.ts). */
const SCALE = 1_000_000;

const gzipJson = (value) => gzipSync(JSON.stringify(value), { level: 9 });

/** Obálka plochy ve stupních z rozdílového zápisu prstenců (první bod absolutně, další jako rozdíly). */
function plotBbox(rings) {
  const bbox = [Infinity, Infinity, -Infinity, -Infinity];
  for (const flat of rings) {
    let [x, y] = [0, 0];
    for (let i = 0; i + 1 < flat.length; i += 2) {
      x += flat[i];
      y += flat[i + 1];
      bbox[0] = Math.min(bbox[0], x);
      bbox[1] = Math.min(bbox[1], y);
      bbox[2] = Math.max(bbox[2], x);
      bbox[3] = Math.max(bbox[3], y);
    }
  }
  return bbox.map((value) => value / SCALE);
}

/** Dlaždice, kterých se obdélník dotýká (stejné číslování jako tilesAround v lib/osm/elements.ts). */
function* tilesOf([west, south, east, north], grid) {
  const column = (lon) => Math.floor((lon - grid.lon0) / grid.dLon + 1e-9);
  const row = (lat) => Math.floor((lat - grid.lat0) / grid.dLat + 1e-9);
  for (let x = column(west); x <= column(east); x++) for (let y = row(south); y <= row(north); y++) yield `${x}_${y}`;
}

/**
 * Popis dat pro index.json (pole `plany`) a soubory jako dvojice [cesta, obsah].
 * `obce` = obce.json, `plots(soubor)` = obsah souboru ploch, `grid` = mřížka dlaždic z index.json.
 */
export function zoningFiles({ obce, plots, grid }) {
  const parts = Array.from({ length: ZONING_PARTS }, () => ({}));
  const tiles = new Map();
  const map = {};
  const tile = (key) => tiles.get(key) ?? tiles.set(key, {}).get(key);
  for (const [kod, entry] of Object.entries(obce.obce)) {
    parts[Number(kod) % ZONING_PARTS][kod] = entry;
    if (!entry.data) continue;
    const { soubor, bbox } = entry.data;
    map[kod] = { data: { soubor, bbox } };
    for (const key of tilesOf(bbox, grid)) tile(key);
    for (const plot of plots(soubor).f) for (const key of tilesOf(plotBbox(plot[2]), grid)) (tile(key)[kod] ??= []).push(plot);
  }
  return {
    index: {
      verze: createHash("sha256").update(JSON.stringify(obce)).digest("hex").slice(0, 12),
      generated: obce.generated,
      casti: ZONING_PARTS,
    },
    files: [
      ...parts.map((part, number) => [`plany/obce/${number}.bin`, gzipJson(part)]),
      ...[...tiles].map(([key, plotsByMunicipality]) => [`plany/plochy/${key}.bin`, gzipJson(plotsByMunicipality)]),
      ["plany/mapa.bin", gzipJson(map)],
    ],
  };
}
