# FACTOR LAB 07A–07E — explorativní výsledky k 12. prosinci 2026

**505 dokončených utkání základní části** od 1. října do 11. prosince. Analýza domácího prostředí použila **502 utkání se standardním domácím prostředím**. Primárním sportovním výsledkem je rozdíl oficiálního skóre. Stav 5 na 5 se ověřuje shodou záznamů obou stran MoneyPuck. JSON obsahuje efekty, intervaly, pokrytí, korelace a otisky souborů všech zdrojů.

| Etapa | Zápasy v párovém holdoutu | Změna MAE rozdílu skóre a 95% týdenní interval |
| --- | ---: | --- |
| 07A · domácí výhoda nad rozdíl Elo | 374 | +0,001 [−0,035, +0,044] |
| 07B · odpočinek a zápasová zátěž | 280 | +0,045 [+0,019, +0,068] |
| 07C · back-to-back nad odpočinek a zátěž | 280 | −0,005 [−0,073, +0,072] |
| 07D · ofenzivní a defenzivní síla | 280 | +0,048 [−0,075, +0,185] |
| 07E · síla soupeřů a očištěná forma nad hrubé GF/GA | 280 | +0,017 [+0,011, +0,021] |

Kladná změna MAE znamená větší chybu na stejných validačních utkáních. Domácí vyhráli 52,4 % utkání (95% interval 46,8–57,3 %) a dávali 3,26 gólu proti 3,13. Hrubý rozdíl byl +0,137 gólu [−0,173, +0,379]. Rozdíl 5v5 xG činil +0,142 [+0,077, +0,195] na 498 utkáních. Domácí výsledky klubů a týdnů se lišily, například VAN −1,88 na 16 a COL +2,42 na 12. Jde o hrubé klubové hodnoty. Oddělení od týmové kvality používá rating vypočtený výhradně z dřívějších zápasů.

Úplná historie odpočinku a back-to-back byla k dispozici u 403 z 502 utkání. Druhý den hráli domácí 28krát a hosté 71krát, z toho v 19 utkáních obě strany. Na jiném domácím trhu hrálo podle rozpisu 15 domácích a 71 hostů. Trh je klub posledního domácího místa v rozpisu a slouží jako proxy přesunu. Otevřený zápasový export doložil 17 dvojic se skutečnými startéry, z nich 15 se změnou. Pozápasová identita je samostatná popisná metrika. MAE samostatné predikce gólů se po přidání faktorů odpočinku zvýšilo o 0,040 doma a 0,043 venku.

Překryv ukázal Pearsonovo r = 0,79 u střel proti a dlouhodobých 5v5 xGA, 0,78 u krátkých a dlouhých xGF a 0,70 u zátěže za 5 a 7 dní. Rozdíl Elo a archivovaný rozdíl CORE 4.1 měly r = 0,88 na 247 společných utkáních. Síla posledních soupeřů měla s CORE 4.1 r = 0,12. Užší metriky vyžadují další časovou analýzu před zařazením do modelu.

## Metodika a reprodukce

Snímky rozpisu pokrývají 11 týdenních exportů od 1. října z oficiálního NHL API. Zátěž jsou počty již ukončených utkání v předchozích 3, 5, 7 a 14 NHL kalendářních dnech. Back-to-back znamená sousední NHL kalendářní dny. Chybějící den rozpisu nebo neuzavřený předchozí zápas snižuje pokrytí. Hodnoty GF/GA jsou ze dřívějších oficiálních výsledků a střely jsou z MoneyPuck `all`. Očekávané góly jsou z `5on5`. Posledních pět a sezóna do okamžiku výpočtu tvoří krátké a dlouhé okno. Pro sílu soupeře používá analýza průměr předzápasových ratingů posledních pěti soupeřů a formu měří jako zbytkovou odchylku skóre od očekávání ratingu se zohledněním domácího prostředí.

Pro zachycení nejistoty dostupnosti při rekonstrukci mají oficiální výsledky rezervu šest hodin od plánovaného startu. Vstupy MoneyPuck mají 48 hodin. Tyto rezervy jsou výzkumné předpoklady. Dnešní export může obsahovat pozdější opravy. Označení autentické předzápasové predikce by vyžadovalo původní dobové snímky. Jeden holdoutový týden vždy používá trénink z dřívějších týdnů. Obě párová ramena mají stejné řádky, minimálně 100 tréninkových utkání, stejný ridge model a interval resampluje celé týdny. Intervaly z šesti až osmi holdoutových týdnů jsou explorativní. Korelace a efekty teď slouží k návrhu dalších kandidátů.

```bash
python -m factor_lab.multifactor_research \
  --schedule schedule-*.json --moneypuck moneypuck-all.csv \
  --core41-archive core41-parity.json \
  --official-starters diagnostics/official-final-goalies.json
```

Data

- [Oficiální rozpis NHL](https://api-web.nhle.com/v1/schedule/2026-10-01)
- [MoneyPuck zápasové údaje týmů](https://moneypuck.com/moneypuck/playerData/careers/gameByGame/all_teams.csv)
- `nhl_prediction_archive` z existujícího Supabase a verzovaný `diagnostics/official-final-goalies.json`.

Pořadí dalšího výzkumu je domácí efekt s delším historickým tréninkem, úsporný back-to-back model se shodnými dvojicemi a jeden reprezentant z každé skupiny ofenzivních a defenzivních signálů. Poté zopakuj odpočinek a sílu soupeřů s předem vybranými definicemi na jiném období.
