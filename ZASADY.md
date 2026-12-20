# Eco Quest – zasady gry

Wszystkie liczby siedzą w `apps/szs_ecoquest/config.js` (punkty, progi) i `apps/szs_ecoquest/rules.js` (rangi,
osiągnięcia, wyzwania, nagrody), więc każdą można zmienić jedną linijką.

## Punkty w czasie jazdy

| Zdarzenie | Warunek | Punkty |
|---|---|---|
| Płynne zatrzymanie | hamowanie do zera, maks. 0,2 g (dotoczenie się pod światła to dalej jedno zatrzymanie) | +20 |
| Zatrzymanie | 0,2–0,4 g | +6 |
| Płynne zwolnienie | spadek o 20+ km/h bez zatrzymania, maks. 0,2 g (samo puszczenie gazu pod górę się nie liczy) | +10 |
| Mocne hamowanie | ponad 0,4 g | −10 |
| Pełny odzysk | średnio 30 %+ rekuperacji przy hamowaniu | +5 |
| Łagodne ruszanie | z miejsca do co najmniej 25 km/h, maks. 0,18 g | +15 |
| Ruszanie | 0,18–0,32 g | +5 |
| Ostre ruszanie | ponad 0,32 g | −8 |
| Żeglowanie | tylko w ECO PRO, ponad 20 km/h, silnik spalinowy zgaszony, noga z gazu i bez hamowania, 3 s+ | +1 / s |
| Jazda na prądzie | silnik spalinowy wyłączony | +2 / 100 m |
| Kick-down | pełna moc (od ok. 170 z 290 kW) albo ponad 0,4 g | −5 (raz na 10 s) |

Siła hamowania i ruszania jest liczona ze zmiany prędkości (ostatnie 0,8 s), a nie z czujnika przyspieszenia, bo ten czuje
też górki i dziury. Ruszanie jest oceniane, gdy przestajesz przyspieszać, hamujesz albo przy 50 km/h, każde osobno.

Od wersji 0.5.2 żeglowanie to tylko toczenie się bez gazu. Wcześniej gra zaliczała też lekki gaz (na prądzie wskazówka
eDRIVE stoi wtedy na 2 %) i jazdę na silniku spalinowym (wskazówka pokazuje sam silnik elektryczny, więc stoi na zerze).
Żeglowanie daje najwyżej 15 ze 100 punktów oceny, więc o tyle oceny mogą być niższe. Od tej samej wersji kick-down to też
pełna moc na benzynie (dotąd gra widziała tylko elektryczną). Zebrane wcześniej punkty zostają.

Od wersji 0.3.1 liczy się też każde ruszanie w mieście (wcześniej dopiero po przekroczeniu 50 km/h). Wyzwanie „3 łagodne
ruszenia” i warunek „5 łagodnych ruszeń na trasie” są więc łatwiejsze, a ukryta „Lekka stopa” trudniejsza, bo psuje ją
każde ostrzejsze ruszenie.

**Ocena trasy 0–100:** 40 % płynne hamowanie, 20 % łagodne ruszanie, 25 % jazda na prądzie, 15 % żeglowanie, −4 za
każde mocne zdarzenie. Trasa krótsza niż 300 m się nie liczy.

## XP, seria, mnożnik

- XP = punkty z trasy × mnożnik.
- Mnożnik = seria (+5 % za dzień, maks. ×2).
- Dzień serii: trasa 3 km+ z oceną 50+. Opuszczony dzień obcina serię o połowę zamiast ją zerować (na Start widać ją już
  po obcięciu).

## Rangi i progi

Górny poziom rangi (np. 5 u Nowicjusza) zapełnia się jak każdy inny. Gdy jest pełny, poziom stoi, a dalsze XP zbiera
się jako „czekające”, dopóki nie spełnisz **wszystkich** warunków progu. Potem ranga idzie w górę, a czekające XP wpada
od razu. Na Start widać wtedy, ile XP czeka i ile warunków progu zostało.

Odznaka rangi i poziom to jedno: zewnętrzny pierścień odznaki zapala się z poziomami rangi, a wewnętrzny z warunkami
progu. Pod odznaką na stronie Start są kroki poziomów rangi (zrobione w kolorach M, obecny wypełnia się XP), na końcu
próg jako ostatni krok (kłódka, a po spełnieniu warunków strzałka), wszystko wyśrodkowane; nad nimi ranga › następna
ranga.

| Ranga | Poziomy | Warunki przejścia |
|---|---|---|
| Nowicjusz | 1–5 | 5 tras 60+ • 10 płynnych zatrzymań łącznie • 1 wyzwanie dzienne |
| Brąz | 6–10 | seria 3 dni • 25 km na prądzie łącznie • 5 łagodnych ruszeń na trasie • 3 wyzwania dzienne |
| Srebro | 11–15 | 50 km na prądzie w 7 dni • seria 5 dni • trasa 80+ • 1 wyzwanie tygodniowe • 3 kWh odzysku |
| Złoto | 16–20 | 10 płynnych zatrzymań na trasie • 2 wyzwania tygodniowe • 10 km+ bez mocnego zdarzenia • seria 7 dni • 10 osiągnięć |
| Platyna | 21–25 | seria 14 dni • 500 km na prądzie • trasa 90+ • 4 wyzwania tygodniowe • średnia 75+ z 10 ostatnich tras |
| Legenda | 26+ | bez limitu, gwiazdka co 5 poziomów |

## Wyzwania

- **Dzienne:** 3 losowane z puli, każde +50 XP. Za wszystkie trzy jest bonus +50 XP.
- **Tygodniowe:** 2 losowane, każde +200 XP.
- Losowanie jest stałe przez cały dzień albo tydzień i inne dla każdego gracza.

## Nagrody

Nagrodą za wyzwania jest XP, a za warunki progu kolejna ranga i jej odznaka. Bez plecaka, przedmiotów i kolekcji.

## Zarobione

Na ekranie widać, ile **zarobiłeś** na jeździe: za ostatnią trasę, w tym miesiącu i łącznie.

- **Jazda na prądzie:** km na prądzie × (spalanie bazowe × cena paliwa − zużycie prądu × cena prądu).
- **Odzysk energii:** odzyskane kWh × cena prądu.
- **Ustawienia:** cena paliwa 6,50 zł/l, prądu 1,00 zł/kWh, spalanie bazowe 9,5 l/100 km, zużycie 24 kWh/100 km.

## Osiągnięcia (31)

- **Zwykłe, rzadkie i epickie**, część ukryta, np. pierwsza trasa, 100 km na prądzie, 10 kWh odzysku, seria 7 i 30 dni,
  wynik 90 i 100, „Zimowy wojownik”, „Nocny marek”, zarobione 10 / 100 / 500 zł.
- **Ukryte:** „Lekka stopa”, „Pobij samego siebie”.

## Sezon, duch, ranking

- **Sezon:** miesięczny licznik XP i zarobionych.
- **Duch:** porównanie z Twoją najlepszą wcześniejszą trasą o podobnej długości (±15 %), na stronie Trasa pod kwotą.
- **Ranking:** do 5 graczy. Na stronie są dwa przyciski: **Pokaż ligę hybrydy / Pokaż ranking** przełącza tabelę, a
  **Sortuj** sortuje tabelę, która jest na ekranie (ranking: XP sezonu albo zarobione; liga: punkty, km na prądzie albo
  koszt na 100 km). Każda tabela pamięta swoje sortowanie.
- **Gracze = profile BMW:** każdy profil kierowcy w aucie to osobny gracz z nazwą profilu. Gracz powstaje sam, gdy
  profil pierwszy raz się zaloguje (auto podaje tylko zalogowany profil, nie listę wszystkich, więc gracze dochodzą po
  kolei). Jeździ ten, kto jest zalogowany; trasa liczy się graczowi, który ją zaczął, a zmiana profilu w trakcie trasy
  działa po trasie. Wyjątek: gdy auto zaloguje kierowcę dopiero po ruszeniu (do 3 minut), cała trasa jest jego. Wszyscy goście (profil Gość) dzielą jednego gracza „Gość”. Gracz sprzed tej zmiany (bez profilu)
  przechodzi z całym postępem na pierwszy zalogowany profil. Bez sygnału profili gra działa z jednym graczem.
- **Wyzeruj postęp kierowcy** (ustawienia): kierowca, który jedzie, zaczyna od nowa (nazwa i profil zostają). Nie w trakcie
  trasy.
- **Pasek poziomu w trakcie jazdy:** punkty trasy pokazują się na pasku od razu (z mnożnikiem serii), z dopiskiem
  „w tym +N XP z tej trasy”. Na konto trafiają po trasie, razem z wyzwaniami i nagrodami.

## Liga hybrydy

Osobna, miesięczna rywalizacja: kto najlepiej wykorzystuje to, że auto jest hybrydą plug-in. Ma własne punkty i nie
zmienia XP ani rang. Widać ją w rankingu przyciskiem **Pokaż ligę hybrydy**. Nowy miesiąc zaczyna od zera, poprzednie zostają
zapisane (rok wstecz).

- **+1 pkt za każdy km na prądzie** (silnik spalinowy wyłączony).
- **+10 pkt za podłączenie:** aplikacja zapamiętuje, z jakim naładowaniem baterii HV auto zostało zaparkowane i kto nim
  jechał. Przy następnej trasie (każdego kierowcy) sprawdza naładowanie na starcie: wyższe o co najmniej 3 % = auto było
  ładowane, punkty dostaje ten, kto je zaparkował. Postój liczy się jako okazja do podłączenia, gdy trwał co najmniej
  godzinę, a bateria miała mniej niż 80 %. W tabeli: „podłączenia / okazje”.
- **-15 pkt za pustą baterię zostawioną innym:** zaparkowałeś z baterią na 15 % albo mniej, nikt jej nie naładował, a po
  co najmniej 6 godzinach (noc) pojechał ktoś inny.
- **zł / 100 km** (bez punktów, dla porównania): prąd = zużyte procenty baterii × 21 kWh × 1,1 (straty ładowania) ×
  cena prądu; paliwo = ubytek w baku (z sygnału poziomu paliwa) × cena paliwa. Bez poziomu paliwa paliwo jest liczone
  z km na silniku spalinowym i spalania z ustawień. Pokazuje się od 20 km w miesiącu.

Wszystkie liczby są w `config.js` → `league`. Pojemność baterii (21 kWh) i sygnał poziomu paliwa
(`KombiIF.statusRangeTankStatus`) są do sprawdzenia na aucie (w logu: `fuel level: …`, `league: …`).

![Liga hybrydy](docs/7-liga-hybrydy.png)

## Zegary

Na HUD albo na zegarach pojawia się mały wskaźnik, że coś się dzieje i jak długo, bez punktów gry. Zawsze ten sam kształt: ikona,
nazwa, wartość i pod spodem 6 segmentów w kolorach M.

- **Żeglowanie:** tylko w trybach ECO PRO (też HYBRID ECO PRO), od 3 s toczenia się bez gazu i bez hamowania, przy
  zgaszonym silniku spalinowym; liczy sekundy, segmenty pełne po 30 s. W SPORT, HYBRID, ELECTRIC i COMFORT puszczenie gazu to odzysk albo hamowanie silnikiem.
- **Odzysk energii:** od 15 % na wskazówce CHARGE, pokazuje %; 6 segmentów = pełny odzysk.
- **Na prądzie:** przez 4 s po każdym pełnym km na prądzie.
- Po zakończeniu wskaźnik zostaje jeszcze 2 s. Gdzie się pokazuje, wybierasz w ustawieniach (**Gdzie pokazywać
  wskaźnik**: HUD, Zegary, HUD i zegary, Nigdzie), a **Pozycja na zegarach** przesuwa go na zegarach w górę lub w dół.

## Trasa

Trasa zaczyna się od 3 km/h, kończy w P albo po 90 s postoju. Trasa krótsza niż 0,3 km się nie liczy. Co 30 s aplikacja
zapisuje trasę na dysku, więc po odcięciu zasilania zostanie policzona przy następnym starcie, za dzień, w którym jechałeś.

## Bezpieczeństwo

W czasie jazdy punkty liczą się w tle. Dolnego paska przycisków nie ma; przyciski są na stronach (tabela i sortowanie
w rankingu, następna strona osiągnięć), działają dotykiem i pokrętłem, tylko na postoju; w trakcie jazdy pokazują
„Na postoju”.
