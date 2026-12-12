# Factor Lab 09 · měření dostupnosti bez VPS

Sedmidenní pilot měří cestu Cloudflare Cron → GitHub Actions → první krok runneru. Používá veřejný rozpis NHL a ukládá pouze měřicí doklady. Zapnutí sběru modelu, archiv R2 a 16týdenní kampaň jsou až navazující provozní změny.

## Nasazení po schválení cíle

1. Vyberte samostatný GitHub repozitář s výchozí větví `main` a povolenými Actions. Zkopírujte do něj `factor-lab-transport-probe.yml` pod `.github/workflows/`. Workflow má prázdná oprávnění a nepotřebuje checkout ani přístup k Supabase.
2. V odděleném Cloudflare Workeru nastavte `PILOT_REPOSITORY`, `PILOT_END_UTC` (UTC čas za sedm dní) a uložte `PILOT_TOKEN` jako secret. Použijte krátkodobý token s oprávněním Actions write jen pro pilotní repozitář. Nastavte `PILOT_MODE=measure` a Cron `*/5 * * * *`. Ve vzorové konfiguraci je Cron prázdný a probe vypnutý.
3. První živý běh ověřte shodou GitHub run ID z Cloudflare logu a JSON artefaktu. Zkontrolujte využití účtu a režim fakturace pro zvolený repozitář. Po sedmi dnech vypněte Cron a zrušte krátkodobý token.

Na jeden časový slot jde jedna GitHub žádost pro všechny současně cílené zápasy. Worker používá tři sloty s plánovaným předstihem 70–75, 60–65 a 50–55 minut. Opožděný slot po pěti minutách zahodí. Rozhodující čas se odečítá v prvním kroku runneru. Protože tento krok ještě nenačítá data modelu, naměřená rezerva je horní odhad času zbývajícího pro skutečný sběr.

## Vyhodnocení

Proti nezávisle uloženému oficiálnímu rozpisu za všech sedm dní spočítejte podíl způsobilých zápasů s alespoň jedním platným dokladem v okně 45 až 75 minut před startem. Do jmenovatele patří i utkání, k nimž nedorazil žádný doklad. Zohledněte změny času a odklady podle oficiálního rozpisu. Zaznamenejte počet chyb, propadlé sloty, medián a maximum prodlevy i spotřebu Actions. Duplicity počítejte jednou na zápas, pro latenci uchovejte jednotlivé pokusy.

Před ostrým sběrem zbývá ověřit úplný průchod s výpočtem M2/M1 a podmíněným zápisem do samostatného R2 úložiště včetně opakovaného běhu a finálního výsledku.

Lokální kontrola: `node --test factor_lab/transport_pilot/worker.test.mjs`.
