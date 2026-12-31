# Nadhled – data

Data, která čte web [Nadhled](https://www.nadhled-lokalit.cz) za běhu. Soubory leží v GitHub Releases, ne v gitu:

| Release (tag) | Obsah | Vyrábí |
| --- | --- | --- |
| `uzemni-plan` | stav územních plánů obcí (`obce.json`) a plochy obcí (`plochy__<kód>-<hash>.json`) | `scripts/uzemni_plany.py`, měsíčně |
| `osm` | výběr z OpenStreetMap: vybavenost, parky, trasy (`index.json`, `balik__*.bin`) | `scripts/osm.py`, týdně |
| `osm-chuze` | síť cest z OpenStreetMap, po které web počítá chůzi a kolo (`index.json`, `balik__*.bin`) | `scripts/osm_chuze.py`, týdně |
| `telefon` | soubory po dlaždicích, ze kterých počítá telefon a prohlížeč (`index.json`, `telefon-<hash>.tar.gz`) | `scripts/telefon.mjs`, týdně |

Lomítko v cestě souboru je v názvu nahrazené `__` (`plochy/123-ab.json` → `plochy__123-ab.json`).
Soubory s hashem v názvu se nemění, indexy (`obce.json`, `index.json`) se přepisují.

## Zdroje a licence

- **OpenStreetMap:** © přispěvatelé OpenStreetMap, data pod licencí [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), výřez Česka od [Geofabriku](https://download.geofabrik.de/).
- **Územní plány:** Národní geoportál územního plánování (Ministerstvo pro místní rozvoj) a krajské portály, převedeno do WGS 84.

Repozitář plní automaticky GitHub Actions projektu Nadhled; ručně do něj nic nepřidávej.

## Kopie na Cloudflare

Web čte soubory z Cloudflare Workeru `nadhled-data-kopie`, releases tady jsou jeho předloha a záloha, když Cloudflare neodpovídá.

| Kde | Co |
| --- | --- |
| `kopie-worker/` | Worker: statické soubory a vyřezávání kusů balíků (HTTP Range) |
| `scripts/stahni_kopii.mjs` | stáhne releases a ověří, že jsou úplné |
| `scripts/telefon.mjs` | rozbalí balík `telefon` do `telefon/v1/`; proměnná repozitáře `TELEFON_VYPNUTY=1` a „Kopie dat“ výpočet v telefonech vypne |
| `scripts/telefon_plany.mjs` | rozdělí územní plány na malé soubory `telefon/v1/plany/` (kopie z repozitáře `nadhled`, kde je i test shody se serverem) |
| `.github/workflows/kopie.yml` | přenos dat; spouští ho úlohy webu po nahrání nových dat, nebo ručně Run workflow |

## Kontrolní dotazy

Každou hodinu (v :23 UTC) se Cloudflare Worker `nadhled-kanarek` zeptá neplacených zdrojů dat Nadhledu (ČÚZK, VÚV, MZd, ČGS, NPÚ, VÚMOP, PVGIS, Overpass, data na GitHubu) na lehkou adresu a výsledek pošle adminu Nadhledu. `scripts/kanarek.mjs` je kopie z repozitáře `nadhled`, kde je i jeho test.

| Kde | Co |
| --- | --- |
| `kanarek-worker/` | Worker s plánem: `npm ci && npm run deploy` (přihlášené `cf`), výpis běhů ve Workers Logs |
| `.github/workflows/kanarek.yml` | ruční spuštění z GitHubu; plánované běhy GitHubu na tomto účtu chodí o hodiny později |

Tajemství `PRIJEM_SECRET` má Worker nastavené zvlášť: `npx cf workers secrets update PRIJEM_SECRET --worker nadhled-kanarek` ve složce `kanarek-worker/`.
