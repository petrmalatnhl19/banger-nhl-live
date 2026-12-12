# FACTOR LAB · audit brankářských součtů pro první dva zápasy 12. prosince

Osm čerstvých klubových záznamů `all` v Supabase přesně odpovídá zápasovým řádkům MoneyPuck. Oficiální logy NHL vykázaly stejných 124 dvojic zápas–brankář a stejných 336 inkasovaných gólů. V šesti z osmi součtů se shodl i počet střel. U dalších dvou se liší jedna střela v opačném směru. Ověření zahrnuje zahajovací zápasy 29. září včetně dvou řádků, které by rozpis od 1. října vynechal.

| Brankář | Klub | Zápas | MoneyPuck SA/GA | Oficiální NHL SA/GA |
| --- | --- | --- | --- | --- |
| Jet Greaves | CBJ | 2026020505 | 36 / 4 | 37 / 4 |
| Connor Hellebuyck | NJD | 2026020496 | 26 / 1 | 25 / 1 |

Obě odchylky potvrzují údaje v oficiálních boxscore. Kandidát používá stávající zdroj MoneyPuck. Kód auditu porovnává klub, brankáře, soupeře, datum a ID zápasu, vyřazuje konfliktní nebo časově nezpůsobilé řádky a zachovává oba údaje bez přepisování. Agregované výsledky obsahují kontrolní otisky vstupů.

Dnešní audit ukazuje zpětnou shodu se součty. Historické časy publikace jednotlivých řádků současné kariérní soubory neposkytují. Doklad pokrytí pro existující pilotní gate proto zůstává nevydaný a kandidát neaktivní. Pro další test je potřeba uložit původní zápasové podklady s časem jejich získání před cílovým zápasem a doložit úplnost klubového rozsahu. Případná změna statistického zdroje potřebuje nové posouzení kandidáta.

```bash
python -m factor_lab.goalie_ledger_audit \
  --snapshots goalie-snapshots-four-clubs.json --schedule schedule-*.json \
  --moneypuck-dir mp-goalie-logs --nhl-dir goalie-logs --season 2026
```

Zdroje jsou zápasové exporty z [MoneyPuck](https://moneypuck.com/data.htm), [oficiální rozpis NHL](https://api-web.nhle.com/v1/schedule/2026-09-24) a oficiální boxscore NHL pro [CBJ](https://api-web.nhle.com/v1/gamecenter/2026020505/boxscore) a [NJD](https://api-web.nhle.com/v1/gamecenter/2026020496/boxscore).
