// Plánovaný běh kontrolních dotazů: stejný skript jako ruční workflow v .github/workflows/kanarek.yml.
import { probeAll, report } from "../../scripts/kanarek.mjs";

export default {
  async scheduled(_controller, env) {
    const results = await probeAll();
    for (const [host, { ok, ms, status }] of Object.entries(results))
      console.log(`${ok ? "ok    " : "CHYBA "} ${String(ms).padStart(5)} ms  HTTP ${status ?? "–"}  ${host}`);
    const sent = await report(results, env);
    if (!sent) throw new Error("Admin výsledky nepřijal (chybí PRIJEM_SECRET, nebo admin neodpověděl).");
    console.log("Admin přijal výsledky.");
  },
};
