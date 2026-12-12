# FACTOR LAB 08A–08F · úsporný model, cestování a společný benchmark

## 08A · varianty na shodných zápasech

MAE skóre je průměr absolutních chyb domácích a hostů. MAE rozdílu měří chybu v rozdílu skóre. Každé období používá společný úplný vzorek pro všech pět variant a všechny ablace. Trénink 2024/25 obsahoval 967 zápasů a následný test 2025/26 **928 z 1 308**. Trénink 2025/26 obsahoval 928 zápasů a kontrola citlivosti 2026/27 **173 z 510**. Obě testovací období jsou již dříve analyzované, v novější části jen pět testovacích týdnů. Odhady a intervaly jsou retrospektivní.

| Varianta | MAE skóre 2025/26 / 2026/27 | MAE rozdílu 2025/26 / 2026/27 | Úspěšnost vítěze 2025/26 / 2026/27 |
| --- | ---: | ---: | ---: |
| M0 · jeden ligový průměr pro obě strany | 1,3797 / 1,4615 | 2,2435 / 2,2717 | žádný tip při shodě |
| M1 · domácí prostředí a Elo | 1,4002 / 1,4504 | 2,1812 / 2,1920 | 55,2 % / 58,4 % |
| M2 · M1 + 5v5 xGF/xGA | 1,3918 / 1,4603 | 2,1561 / 2,1038 | 57,5 % / 60,7 % |
| M3 · M2 + odpočinek | 1,3870 / 1,4629 | 2,1470 / 2,1036 | 57,4 % / 60,7 % |
| M4 · M3 + střely | 1,3900 / 1,4922 | 2,1528 / 2,1611 | 55,5 % / 57,2 % |

M2 proti M1 snížila MAE rozdílu o **0,0251 [0,0124, 0,0366]** a v novějším vzorku o **0,0882 [0,0080, 0,1322]**. Korelace rozdílu střel pro s rozdílem xGF byla **0,86 a 0,74**. M2 proti M1 změnila MAE skóre o **−0,0083 [−0,0127, −0,0036]** a v novějším vzorku o **+0,0099 [−0,0006, +0,0263]**. M3 proti M2 přidala −0,0048 [−0,0119, −0,0002] a +0,0025 [−0,0038, +0,0150]. Přidání střel v M4 přidalo +0,0030 [−0,0026, +0,0093] a +0,0293 [−0,0008, +0,0493]. Odebrání střel z M4 je opačné párové porovnání. Odebrání xG z plné M4 v novějším vzorku zlepšilo MAE skóre o 0,0349 [0,0085, 0,0484], což je varování před souběžným použitím statisticky překrývajících se bloků.

Ve variantě M2 zůstal směr všech čtyř koeficientů xGF/xGA stejný. Změna domácí projekce na jednotku rozdílu xGF/60 v odhadu M2 vzrostla z +0,311 na +0,746 gólu. Ve variantě M4 se změnilo znaménko odhadu efektu střel proti na domácí skóre i znaménko efektu xGF na hosty oproti M2 v prvním období. Výstup zahrnuje posuny na jednotku v původních jednotkách, matice korelací na shodném vzorku i párové intervaly pro MAE rozdílu. Výsledek podporuje M2 jako kandidáta pro predikci rozdílu skóre. Stabilní zlepšení jednotlivých skóre zůstává nepotvrzené. Uvedená úspěšnost vítěze počítá pouze rozhodné projekce a očekávané remízy jsou vykázány v pokrytí.

## 08B · dostupnost sestav a budoucí měření

Audit prošel 60 posledních změn hlavního souboru sestav. Celkem našel 1 919 týmových řádků s publikací, 1 593 kompletních formací podle počtu pozic a 1 901 textových poznámek o zranění. **Žádný z 1 919 řádků neměl Game ID a kompletní NHL ID.** Týmový archiv ani čtyři ručně ověřené týmy tento nedostatek v kontrolovaných souborech neřeší. Historická data přesilovek obsahují pozápasové směny 32 týmových řádků ze 17 zápasů. Tyto směny patří k ověření výsledků a expozice až po zápase.

Pro budoucí pilot ukládej konkrétní Game ID, NHL ID 18 bruslařů, zdroj, časy vydání a skutečného zachycení, status projected/confirmed a konkrétní první dvě PP jednotky. Klíčoví hráči se vymezí předem podle dříve odehrané role a času na ledě včetně přesilovek. Absence vyžaduje doložený status a přítomnost na původním ověřeném klubovém rosteru. Náhrada se porovná s tímto hráčem na totožné pozici a pouze se statistikami již dostupnými v době prognózy. U útoků, obranných dvojic a PP sleduj podíl stejných skupin mezi po sobě jdoucími předzápasovými snapshoty. Chybějící údaje mají vlastní stav. Existující `LineupEvidence` už kontroluje čas, tým, Game ID a identitu; nedostatek doložených vstupů zachovává odhad dopadu jako nevyčíslený.

## 08C · cestování a rozpis

| Blok nad Elo, odpočinkem a back-to-back | Δ MAE rozdílu 2025/26 | Δ MAE rozdílu 2026/27 |
| --- | ---: | ---: |
| Přímá vzdálenost mezi arénami | −0,0003 | +0,0026 |
| Rozdíl pásem při stejném UTC okamžiku | −0,0020 | +0,0012 |
| Délka venkovní série a návrat | −0,0008 | +0,0009 |
| Délka venkovní série samostatně | −0,0006 | −0,0002 |
| Návrat samostatně | −0,0001 | +0,0011 |
| Vzdálenost při krátkém odpočinku | −0,0004 | +0,0001 |
| Celý blok | −0,0005 [−0,0074, +0,0070] | +0,0008 [−0,0085, +0,0097] |

Společný vzorek měl 1 246 z 1 308 a 429 z 510 utkání. Vzdálenost je retrospektivní délka velké kružnice mezi dvěma uvedenými arénami podle současného katalogu. Skutečné letové časy, itineráře a přenocování nebyly k dispozici. Při striktním dobovém ověření souřadnic je pokrytí obou stran 0 a 77 zápasů. Faktor vzdálenosti při krátkém odpočinku koreloval s venkovním back-to-back **0,65 a 0,68**. Zvláštní přínos cestování v tomto testu zůstává nepotvrzený.

## 08D · živý pilot

Koeficient TEAM RELATIVE GOALIE v0 zůstává 0,025. V read-only Supabase jsem znovu našel 61 doložených finálních stavů ze 116 potřebných zápasů. Gitový audit přímých per-game souborů ke stejnému cutoffu nenašel žádný z 55 chybějících. Supabase snapshot rozpisu má kickoff, ale nedokládá včasný finální stav. Dnešní příkaz proti živému rozpisu NHL pro BOS–NJD a CBJ–MTL skončil před oknem **17:45–18:15 českého času**. V tomto běhu nevznikl živý párový výpočet. Pro chybějící časový doklad potřebuji nezávislý, dobově uložený záznam o konečném stavu nebo nový klubový snapshot postavený z od počátku zaznamenávaných vstupů. Časová kontrola a pravidla evidence zůstávají v platnosti.

## 08E · společný archivní benchmark

Read-only export obsahoval 263 dokončených utkání, z nich 249 s potvrzeným předzápasovým kickoffem. Pro dvojici i skupinu vyžaduje benchmark totožné NHL ID, stejné výsledky, shodné pásmo lead time a nejvýše 15 minut rozdílu času výpočtu. U CORE 4.0/4.1 jsou párové vzorky od 6 h do 12 h (2), 12–24 h (10), 24–72 h (19) a nad 72 h (218). V největší skupině měla 4.0/4.1 MAE skóre 1,4476 / 1,4486, MAE rozdílu 2,2097 / 2,2083 a shodnou úspěšnost vítěze 61,0 %. Párová změna MAE skóre 4.1 vůči 4.0 je +0,0010 [−0,0006, +0,0026].

CORE 4.2 mělo 186 časově způsobilých dokončených prognóz v pásmech 75 minut až 12 hodin. Žádná nesplnila podmínku páru s CORE 4.1. CORE 4.3 měl jeden neměnný experimentální snapshot v předzápasovém archivu. Pro něj nebyl k dispozici časově srovnatelný pár s CORE 4.2. Projekce z živého pohledu bez neměnného archivního času jsou vyřazené. M0–M4 používají historické rekonstrukce a zůstávají ve své oddělené části benchmarku.

## 08F · plán dosud nepoužitého období

Před zahájením uzamkni M2, M1, diagnostickou M0, čas sběru T−75 až T−45, datovou metodiku z minulého tréninku a seznam všech dříve analyzovaných i pilotních ID. Zveřejni kontrolní otisk fitu M2 a přesná pravidla zachycení oficiálního rozpisu a historických xG snapshotů. Předem zvol 16 celých budoucích UTC týdnů, minimálně 400 způsobilých zápasů a minimálně 12 vyplněných bloků. Pokud nebude minimum dosaženo, výsledek je neúplný. Druhotná kontrola sleduje MAE skóre s prahem přípustného zhoršení +0,01 gólu, úspěšnost vítěze a pokrytí. Hlavní metrikou je párový MAE rozdílu M2 proti M1. Praktický cíl je nejméně o 0,02 nižší MAE s celým 95% týdenním intervalem pod nulou. Prioritně uzavři pokrytí a neměnné předzápasové záznamy. Záznamy z pilotu nebo již použité soutěžní zápasy patří mimo kohortu. Průběžné výsledky nesmí měnit model ani výběr. Stav registru je plánování bez produkčního zapnutí.
