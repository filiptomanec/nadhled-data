// Kontrolní dotazy Nadhledu jako Cloudflare Worker s plánem každou hodinu. Plánované běhy GitHub Actions na tomto účtu
// chodí o hodiny později nebo vůbec, cron Workeru se spouští včas. Worker nemá veřejnou adresu, jen plán.
//
//   npm run deploy                                                      nasazení (cf, přihlášený účet)
//   cf workers secrets update PRIJEM_SECRET --worker nadhled-kanarek    tajemství příjmu adminu (jednou)
import { bindings, defineConfig, triggers } from "cf/config";

export default defineConfig({
  worker: {
    name: "nadhled-kanarek",
    entrypoint: "./src/index.mjs",
    compatibilityDate: "2026-11-01",
    // Skript kanarek.mjs je společný s Node (process.argv při spuštění z příkazové řádky)
    // Veřejný fetch: bez něj by dotaz na druhý Worker téhož účtu (nadhled-data-kopie) neprošel přes internet
    compatibilityFlags: ["nodejs_compat", "global_fetch_strictly_public"],
    workersDev: false,
    triggers: [triggers.scheduled({ schedule: "23 * * * *" })],
    // PRIJEM_SECRET je tajemství Workeru nastavené zvlášť (příkaz nahoře) a další nasazení ho ponechají. Deklarace
    // bindings.secret() by zablokovala nasazení, dokud tajemství na Cloudflare není.
    env: {
      ADMIN_PRIJEM_URL: bindings.text("https://admin-nadhled.filiptomanec.cz/api/prijem"),
    },
    // Výpis běhu (ok/CHYBA, doba, HTTP kód) jde do Workers Logs, adminu jen ok a doba
    observability: { enabled: true, logs: { enabled: true, invocationLogs: true } },
  },
});
