// KOPIE souboru scripts/kanarek.mjs z repozitáře filiptomanec/nadhled (soukromý). Neupravuj tady: změň originál
// (test hlídá seznam hostitelů) a zkopíruj ho sem.
// Kontrolní dotazy (kanárek): jednou za hodinu se každého neplaceného zdroje zeptá na lehkou adresu (u ArcGIS popis
// služby ?f=json) a výsledek pošle na příjem adminu (POST /api/prijem, druh „kanarek“). Rozhoduje admin: uloží
// výsledky po hodinách a zdroj, který selže dvakrát po sobě, ohlásí do Sentry. Skript sám nic neukládá ani nehlásí.
//
// Každou hodinu ho spouští Cloudflare Worker nadhled-kanarek (kanarek-worker/ ve veřejném repozitáři
// filiptomanec/nadhled-data), ručně workflow .github/workflows/kanarek.yml tamtéž; obojí používá kopii tohoto souboru. Zdroj pravdy je tady: test scripts/kanarek.test.ts hlídá, že seznam pokrývá hostitele
// z HOST_LIMIT v lib/server/upstream.ts. Po změně zkopíruj soubor i do nadhled-data.
//
//   node scripts/kanarek.mjs          bez ADMIN_PRIJEM_URL a PRIJEM_SECRET jen vypíše výsledky
//
// Esri a modely AI se neptá (kvóty). Kontrola pozná výpadek služby, ne chybu v našem dotazu, a nepozná, kdyby zdroj
// blokoval jen adresy Vercelu: proto stojí vedle měření skutečného provozu, ne místo něj. Bez závislostí (Node 20+).

/** Kontakt v User-Agent jako web (lib/server/upstream.ts): provozovatelé služeb chtějí vědět, komu napsat. */
export const USER_AGENT = "Nadhled/1.0 (+https://www.nadhled-lokalit.cz; support@filiptomanec.cz)";
export const TIMEOUT_MS = 15_000;

/**
 * Hostitel → lehká adresa. `arcgis` = odpověď je JSON ArcGIS, který chybu hlásí i s kódem 200 ({ "error": … }).
 * `head` = stačí hlavička (velký soubor).
 */
/** Nejmenší dotaz Overpass (jeden uzel podle čísla): /api/status některé instance neobsluhují. */
const OVERPASS_QUERY = "?data=" + encodeURIComponent("[out:json][timeout:10];node(1);out ids;");

export const PROBES = {
  "ags.cuzk.gov.cz": { url: "https://ags.cuzk.gov.cz/arcgis2/rest/services/dmr5g/ImageServer?f=json", arcgis: true },
  "ags.vuv.cz": { url: "https://ags.vuv.cz/arcgis/rest/services/isvs_voda/isvs_voda/MapServer?f=json", arcgis: true },
  "geoportal.mzcr.cz": { url: "https://geoportal.mzcr.cz/server/rest/services/SHM2022/INSPIRE/MapServer?f=json", arcgis: true },
  "mapy.geology.cz": { url: "https://mapy.geology.cz/arcgis/rest/services/Geohazardy/radon50/MapServer?f=json", arcgis: true },
  "geoportal.npu.cz": { url: "https://geoportal.npu.cz/arcgis/rest/services/Tematicke/CP_UAP_PVO/MapServer?f=json", arcgis: true },
  "bpej.vumop.cz": { url: "https://bpej.vumop.cz/" },
  "re.jrc.ec.europa.eu": { url: "https://re.jrc.ec.europa.eu/api/v5_3/PVcalc?lat=50.08&lon=14.42&peakpower=1&loss=14&outputformat=json" },
  "overpass-api.de": { url: `https://overpass-api.de/api/interpreter${OVERPASS_QUERY}` },
  "overpass.private.coffee": { url: `https://overpass.private.coffee/api/interpreter${OVERPASS_QUERY}` },
  "overpass.openstreetmap.fr": { url: `https://overpass.openstreetmap.fr/api/interpreter${OVERPASS_QUERY}` },
  // Vlastní data: hlavní úložiště a jeho záloha (lib/server/data-backup.ts)
  "nadhled-data-kopie.house-engine.workers.dev": { url: "https://nadhled-data-kopie.house-engine.workers.dev/osm/index.json", head: true },
  "github.com": { url: "https://github.com/filiptomanec/nadhled-data/releases/download/osm/index.json", head: true },
};

/** Hostitelé z HOST_LIMIT, kterých se kanárek záměrně neptá (zatím žádní). */
export const NOT_PROBED = [];

/**
 * HTTP 429 (příliš mnoho dotazů) = služba žije, jen omezuje sdílené adresy (Cloudflare, GitHub Actions); výpadek to není.
 * Web se ptá ze serverů Vercelu, kde toto omezení neplatí stejně.
 */
const BUSY = 429;

/** Výsledek jednoho dotazu: ok, doba v ms (při vypršení času TIMEOUT_MS) a HTTP kód do logu (null = bez odpovědi). */
export async function probe({ url, arcgis = false, head = false }, fetchImpl = fetch, now = () => Date.now()) {
  const start = now();
  const elapsed = () => Math.min(TIMEOUT_MS, Math.max(0, Math.round(now() - start)));
  try {
    const res = await fetchImpl(url, {
      method: head ? "HEAD" : "GET",
      headers: { "User-Agent": USER_AGENT },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    let ok = res.ok || res.status === BUSY;
    if (res.ok && arcgis) {
      const json = await res.json().catch(() => null);
      ok = !!json && typeof json === "object" && !("error" in json);
    } else if (!head) await res.arrayBuffer().catch(() => null);
    return { ok, ms: elapsed(), status: res.status };
  } catch {
    return { ok: false, ms: elapsed(), status: null };
  }
}

/** Všechny dotazy souběžně (každý na jiného hostitele). */
export async function probeAll(probes = PROBES, fetchImpl = fetch) {
  const entries = await Promise.all(Object.entries(probes).map(async ([host, spec]) => [host, await probe(spec, fetchImpl)]));
  return Object.fromEntries(entries);
}

/** Pošle výsledky na příjem adminu; vrací, jestli je přijal. Bez adresy a tajemství nic neposílá. */
export async function report(results, env = process.env, fetchImpl = fetch) {
  const url = env.ADMIN_PRIJEM_URL?.trim();
  const secret = env.PRIJEM_SECRET?.trim();
  if (!url || !secret) return false;
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
      // Adminu jen ok a doba; HTTP kód zůstává v logu úlohy
      body: JSON.stringify({
        druh: "kanarek",
        zdroje: Object.fromEntries(Object.entries(results).map(([host, { ok, ms }]) => [host, { ok, ms }])),
      }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function main() {
  const results = await probeAll();
  for (const [host, { ok, ms, status }] of Object.entries(results))
    console.log(`${ok ? "ok    " : "CHYBA "} ${String(ms).padStart(5)} ms  HTTP ${status ?? "–"}  ${host}`);
  const sent = await report(results);
  console.log(
    sent ? "Admin přijal výsledky." : "Výsledky se adminu neposlaly (chybí ADMIN_PRIJEM_URL a PRIJEM_SECRET, nebo admin neodpověděl).",
  );
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
