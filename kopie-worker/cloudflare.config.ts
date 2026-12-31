// Data Nadhledu: soubory z GitHub Releases (osm, osm-chuze, uzemni-plan) jako statické soubory Workeru. Web je čte odtud a GitHub
// má jako zálohu (lib/server/data-backup.ts v repozitáři nadhled). Složku telefon čtou rovnou telefony a prohlížeče.
//
//   npm run data      stáhne soubory z releases do public/
//   npm run deploy    nahraje je na Cloudflare (jen změněné); jinak to dělá .github/workflows/kopie.yml
import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "nadhled-data-kopie",
    entrypoint: "./src/index.mjs",
    compatibilityDate: "2026-11-01",
    workersDev: true,
    assets: {
      // Statické soubory neumí Range (vrátí 200 s celým souborem), kusy balíků proto vyřezává Worker. Ostatní soubory
      // jdou mimo něj a do denního stropu 100 000 požadavků tarifu Free se nepočítají.
      runWorkerFirst: ["/osm/balik/*", "/osm-chuze/balik/*"],
    },
    env: { ASSETS: bindings.assets() },
    observability: { enabled: true },
  },
});
