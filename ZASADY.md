# Eco Quest – zasady gry

Wszystkie liczby siedzą w `apps/szs_ecoquest/config.js` (punkty, progi) i `apps/szs_ecoquest/rules.js` (rangi,
osiągnięcia, wyzwania, nagrody), więc każdą można zmienić jedną linijką.

## Punkty w czasie jazdy

| Zdarzenie | Warunek | Punkty |
|---|---|---|
| Płynne zatrzymanie | hamowanie do zera, maks. 0,2 g | +20 |
| Zatrzymanie | 0,2–0,4 g | +6 |
| Płynne zwolnienie | spadek o 20+ km/h bez zatrzymania, maks. 0,2 g | +10 |
| Mocne hamowanie | ponad 0,4 g | −10 |
| Pełny odzysk | średnio 30 %+ rekuperacji przy hamowaniu | +5 |
| Łagodne ruszanie | 0→50 km/h, maks. 0,18 g | +15 |
| Ruszanie | 0,18–0,32 g | +5 |
| Ostre ruszanie | ponad 0,32 g | −8 |
| Toczenie się | tylko w ECO PRO, ponad 20 km/h, bez mocy i hamowania, 3 s+ | +1 / s |
| Jazda na prądzie | silnik spalinowy wyłączony | +2 / 100 m |
| Kick-down | pełna moc albo ponad 0,4 g | −5 (raz na 10 s) |

**Ocena trasy 0–100:** 40 % płynne hamowanie, 20 % łagodne ruszanie, 25 % jazda na prądzie, 15 % toczenie się, −4 za
każde mocne zdarzenie. Trasa krótsza niż 300 m się nie liczy.

## XP, seria, mnożnik

- XP = punkty z trasy × mnożnik.
- Mnożnik = seria (+5 % za dzień, maks. ×2) × booster tygodniowy (+25 %), jeśli działa.
- Dzień serii: trasa 3 km+ z oceną 50+. Opuszczony dzień obcina serię o połowę zamiast ją zerować. Tarcza serii
  ratuje jeden opuszczony dzień.

## Rangi i progi

Na górnym poziomie rangi poziom stoi, a XP zbiera się jako „czekające”, dopóki nie spełnisz **wszystkich** warunków
progu. Potem czekające XP wpada od razu.

| Ranga | Poziomy | Warunki przejścia | Nagroda |
|---|---|---|---|
| Rookie | 1–5 | 5 tras 60+ • 10 płynnych zatrzymań łącznie • 1 wyzwanie dzienne | |
| Bronze | 6–10 | seria 3 dni • 25 km na prądzie łącznie • 5 łagodnych ruszeń na trasie • 3 wyzwania dzienne | motyw Ice |
| Silver | 11–15 | 50 km na prądzie w 7 dni • seria 5 dni • trasa 80+ • 1 wyzwanie tygodniowe • 3 kWh odzysku | motyw M Red |
| Gold | 16–20 | 10 płynnych zatrzymań na trasie • 2 wyzwania tygodniowe • 10 km+ bez mocnego zdarzenia • seria 7 dni • 10 osiągnięć | motyw Amber |
| Platinum | 21–25 | seria 14 dni • 500 km na prądzie • trasa 90+ • 4 wyzwania tygodniowe • średnia 75+ z 10 ostatnich tras | |
| Legend | 26+ | bez limitu, gwiazdka co 5 poziomów | |

## Wyzwania

- **Dzienne:** 3 losowane z puli, każde +50 XP. Za wszystkie trzy jest bonus +50 XP i przedmiot (Zmiana wyzwania albo Podwójne XP).
- **Tygodniowe:** 2 losowane, każde +200 XP i losowy przedmiot.
- Losowanie jest stałe przez cały dzień albo tydzień i inne dla każdego gracza.

## Nagrody i plecak

Nagrody trafiają od razu do plecaka (bez skrzynek). Używasz ich na postoju przyciskiem **Użyj** na stronie Plecak
(**Dalej** wybiera przedmiot).

| Przedmiot | Skąd | Co robi |
|---|---|---|
| Tarcza serii | awans na nową rangę, tygodniowe (20 %) | ratuje serię przy jednym opuszczonym dniu (działa sama) |
| Zmiana wyzwania | wszystkie dzienne (50 %), tygodniowe (30 %) | wymienia jedno niezrobione wyzwanie dzienne |
| Podwójne XP | wszystkie dzienne (50 %), tygodniowe (30 %) | ×2 XP za następną trasę |
| Booster tygodniowy | tygodniowe (20 %) | +25 % XP przez 7 dni |

**Kolekcja:** trasa z oceną 85+ ma 25 % szansy na jedną z 12 odznak (3 epickie rzadsze). Duplikat daje 100 XP.
Awans na rangę odblokowuje też motyw.

## Zarobione

Na ekranie widać, ile **zarobiłeś** na jeździe: za ostatnią trasę, w tym miesiącu i łącznie.

- **Jazda na prądzie:** km na prądzie × (spalanie bazowe × cena paliwa − zużycie prądu × cena prądu).
- **Odzysk energii:** odzyskane kWh × cena prądu.
- **Ustawienia:** cena paliwa 6,50 zł/l, prądu 1,00 zł/kWh, spalanie bazowe 9,5 l/100 km, zużycie 24 kWh/100 km.

## Osiągnięcia (34)

- **Zwykłe, rzadkie i epickie**, część ukryta, np. pierwsza trasa, 100 km na prądzie, 10 kWh odzysku, seria 7 i 30 dni,
  wynik 90 i 100, „Zimowy wojownik”, „Nocny marek”, zarobione 10 / 100 / 500 zł, komplet kolekcji.
- **Ukryte:** „Lekka stopa”, „Pobij samego siebie”, „Uratowany przez tarczę”.

## Sezon, duch, ranking

- **Sezon:** miesięczny licznik XP i zarobionych.
- **Duch:** porównanie z Twoją najlepszą trasą o podobnej długości (±15 %).
- **Ranking:** do 5 graczy, domyślnie sortowany po XP z sezonu, z przełączeniem na zarobione w miesiącu. Liczbę kierowców
  ustawiasz w ustawieniach, a przycisk **Zmień kierowcę** przełącza, kto jedzie (tylko między trasami). Trasa liczy się
  kierowcy, który ją zaczął. Z ustawieniem **Kierowca wg profilu BMW** kierowcę wybiera zalogowany profil BMW: nowy
  profil dostaje aktywnego kierowcę (jeśli nie ma jeszcze profilu) albo pierwszego wolnego, a kierowca bierze nazwę
  profilu. **Zmień kierowcę** zapamiętuje wybór dla zalogowanego profilu. Zmiana profilu w trakcie trasy działa po trasie.
- **Pasek poziomu w trakcie jazdy:** punkty trasy pokazują się na pasku od razu (z mnożnikiem serii), z dopiskiem
  „w tym +N XP z tej trasy”. Na konto trafiają po trasie, razem z wyzwaniami i nagrodami.

## Zegary

Na HUD albo na zegarach pojawia się mały wskaźnik, że coś się dzieje i jak długo, bez punktów gry. Zawsze ten sam kształt: ikona,
nazwa, wartość i pod spodem 6 segmentów w kolorach M.

- **Żeglowanie:** tylko w trybach ECO PRO (też HYBRID ECO PRO), od 3 s toczenia się bez napędu i odzysku, liczy sekundy;
  segmenty pełne po 30 s. W SPORT, HYBRID, ELECTRIC i COMFORT puszczenie gazu to odzysk albo hamowanie silnikiem.
- **Odzysk energii:** od 15 % na wskazówce CHARGE, pokazuje %; 6 segmentów = pełny odzysk.
- **Na prądzie:** przez 4 s po każdym pełnym km na prądzie.
- Po zakończeniu wskaźnik zostaje jeszcze 2 s. Gdzie się pokazuje, wybierasz w ustawieniach (**Gdzie pokazywać
  wskaźnik**: HUD, Zegary, HUD i zegary, Nigdzie), a **Pozycja na zegarach** przesuwa go na zegarach w górę lub w dół.
  Na zegarach widżet multimediów znika na czas wskaźnika; HUD nie powinien go ruszać (do sprawdzenia w aucie).

## Trasa

Trasa zaczyna się od 3 km/h, kończy w P albo po 90 s postoju. Trasa krótsza niż 0,3 km się nie liczy. Co 30 s aplikacja
zapisuje trasę na dysku, więc po odcięciu zasilania zostanie policzona przy następnym starcie.

## Bezpieczeństwo

W czasie jazdy punkty liczą się w tle. Przyciski (Użyj, Dalej, Zmień kierowcę, Sortuj) działają tylko na postoju; w
trakcie jazdy pokazują „Na postoju”.
