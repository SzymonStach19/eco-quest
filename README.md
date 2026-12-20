# Eco Quest (`szs_ecoquest`)

Gra w ekologiczną jazdę na iDrive 7 (MGU) dla hybryd plug-in, pisana pod X5 xDrive45e (G05). Punkty dostajesz za płynne
hamowanie, łagodne ruszanie, żeglowanie i km na prądzie. Do tego rangi z progami, wyzwania dzienne i tygodniowe, seria
z mnożnikiem, 31 osiągnięć, ranking kierowców i kwota, ile zaoszczędziłeś.
Zasady gry: [ZASADY.md](ZASADY.md).

![Start](docs/1-start.png)

Na HUD (domyślnie) albo na dole zegarów aplikacja pokazuje mały wskaźnik żeglowania, odzysku energii i km na prądzie, bez
punktów gry:

![Zegary](docs/kombi-indicators.png)

## Jak działa

- **Trasa** (`session.js`, `trip.js`): zaczyna się od 3 km/h, kończy w P albo po 90 s postoju. Zdarzenia i ocena są
  liczone w tle z prędkości, obrotów i wskazówki eDRIVE/CHARGE, a żeglowanie też z momentu napędu i czujnika
  przyspieszenia: liczy się tylko toczenie bez gazu przy zgaszonym silniku spalinowym. Co 30 s trasa jest zapisywana na
  dysku, więc po odcięciu zasilania zostanie policzona przy następnym starcie, za dzień, w którym jechałeś.
- **Postęp** (`progress.js`, `rules.js`): po trasie XP, seria, wyzwania, nagrody, osiągnięcia i zarobione trafiają do
  kierowcy, który zaczął trasę (a gdy auto zaloguje go dopiero po ruszeniu, do 3 minut, też jest jego). Zapis do `player_<id>.json` w folderze danych aplikacji (zapis atomowy, uszkodzony plik
  odkładany jako `.bad`).
- **Ekran centralny** (`pages.js`): 6 stron, bez dolnego paska przycisków (Ustawienia są kartą w nagłówku). Przyciski
  są na stronach i działają tylko na postoju: w rankingu **Pokaż ligę hybrydy / Pokaż ranking** i **Sortuj** (każda
  tabela sortuje się osobno), w osiągnięciach **Strona … dalej**.
- **Liga hybrydy** (`league.js`): miesięczna rywalizacja rodziny o km na prądzie, podłączanie auta po postoju (czy
  bateria była ładowana, widać po naładowaniu na starcie następnej trasy) i koszt 100 km. Zasady w [ZASADY.md](ZASADY.md).
- **HUD i zegary** (`kombi.js`): warstwa obrazu przez usługę **cluster-render** na HUD (cel `hud`) i/lub na zegarach (klasa
  `content`, nigdy na wyłączność), jedno połączenie. Ustawienie **Gdzie pokazywać wskaźnik**: HUD (domyślnie), Zegary,
  HUD i zegary, Nigdzie. Co się wtedy dzieje z widgetami BMW, jest niżej. Gdy wskaźnika nie widać, nic nie jest rysowane.
  **To ustawienie jest osobne dla każdego profilu BMW**: zmiana zapisuje się dla kierowcy, który teraz jedzie
  (`players.json`, pole `where`), a gdy wsiada inny kierowca, ustawienie przełącza się na jego wybór. Kierowca, który
  jeszcze nic nie wybrał, zostaje przy tym, co ustawienie pokazuje w tej chwili.
- **Wskaźnik na zegarach a widgety BMW.** Wskaźnik na zegarach sam trafia w pierwsze z trzech miejsc, które jest w aucie:
  - **miejsce strzałki BMW** (cel `badge`), gdy zainstalowana jest aplikacja M Logo: widgety BMW zostają zawsze, z mapą BMW
    i z Waze. Podczas trasy pierwszeństwo ma strzałka BMW, chyba że w jej miejscu jest logo M;
  - **mapa Waze** (cel `map`), dopóki jest na środku zegarów: widgety BMW zostają. Sama nasza warstwa zasłoniłaby tam mapę
    BMW, więc bez Waze wskaźnik tam nie trafia;
  - **całe zegary** (cel `panel`): BMW chowa swój widget, np. multimedia, na czas, gdy wskaźnik jest widoczny.
- **Logo M na zegarach** ma od wersji 0.5.0 osobna aplikacja,
  [M Logo](https://github.com/SzymonStach19/m-logo-overlay): widgety BMW zostają przy nim i z mapą BMW, i z Waze.

Gracze: **każdy profil BMW to osobny gracz z nazwą profilu**, tworzony sam, gdy profil pierwszy raz się zaloguje
(`profiles.js`); jeździ ten, kto jest zalogowany. Wszyscy goście (profil Gość) dzielą jednego gracza „Gość”.

Ustawienia: gdzie pokazywać wskaźnik (osobno dla każdego profilu), pozycja na zegarach i na HUD, ceny paliwa i prądu, spalanie bez
prądu i zużycie prądu (do kwoty „Zarobione”), wyzerowanie postępu kierowcy, który jedzie (stary plik zostaje jako
`player_<id>.json.reset-<czas>`). Wszystkie liczby gry są w `apps/szs_ecoquest/config.js`.

## Status: niesprawdzone na aucie

- **Pozycja wskaźnika na zegarach** jest dobrana ze zdjęcia zegarów (`config.js` → `kombi`). Na aucie trzeba ją
  sprawdzić i w razie potrzeby przesunąć ustawieniem **Pozycja na zegarach** albo poprawić `x`/`y` w configu.
- **Żeglowanie od 0.5.2** ma progi oszacowane z krótkich zapisów X5 45e (bez położenia pedału): wskazówka eDRIVE
  (`Efficiencytainment2`) pokazywała 2 % przy spokojnej jeździe ok. 50 km/h na prądzie i 0 przy pracy silnika spalinowego,
  a moment napędu (`FES.statusActualValueTorque2`) ruszał się też przy zgaszonym silniku. Na drodze trzeba to sprawdzić.
  Bez sygnałów hybrydy nie ma żeglowania ani odzysku, a reszta gry działa.
- **Odzyskana energia** to szacunek, na X5 45e możliwe, że zaniżony: gra przyjmuje 60 kW przy pełnej wskazówce odzysku
  (`regenKwAtFull`), a po stronie napędu wskazówka wydaje się liczyć udział w całej mocy auta. Od tej liczby zależą też
  wyzwania w kWh, premia „Pełny odzysk” i próg wskaźnika odzysku. Skalę pokaże linia `session: rolling …` w logu.
- **Liga hybrydy:** pojemność użyteczna baterii (21 kWh) to szacunek. Poziom paliwa (`KombiIF.statusRangeTankStatus`)
  przychodzi w całych litrach, więc paliwo krótkiej trasy bywa zaokrąglone do zera.
- **Tryb jazdy** (`FES.statusFESVehicleDynamicSwitchHMI`): żeglowanie liczy się tylko w ECO PRO; bez tego sygnału w
  każdym trybie.
- **Widżet multimediów na zegarach** bez aplikacji M Logo i bez Waze znika, gdy wskaźnik jest widoczny, i wraca ok. 3 s po nim: tak robią same zegary,
  gdy usługa cluster-render coś pokazuje (README cluster-render).
- **Wyświetlacz HUD:** pozycja wskaźnika na HUD (`config.js` → `hud`) i jego czytelność do sprawdzenia na aucie.

W logu aplikacji (`szs_ecoquest.log` w folderze danych) co 5 minut jest linia `status:` z prędkością, wskazówką,
biegiem i kierowcą, a przy każdej trasie `session: trip …`. Przy każdym hamowaniu i ruszaniu jest linia z tym, co
zmierzono (`session: smooth, stop from 52 km/h, peak 0.14 g`). Na końcu trasy linia `session: rolling in ECO PRO: …` mówi,
ile sekund jazdy powyżej 20 km/h było żeglowaniem, a ile nie i dlaczego, oraz ile kW znaczy 1 % wskazówki.

## Instalacja (przez MGU Store, gdy będziesz gotów)

1. Wrzuć ten folder jako **własne repozytorium na GitHubie**.
2. W Store zainstaluj najpierw **cluster-render** z `robertnisipeanu/idrive-apps`.
3. Store → Settings → **Add source** → `<twój-login>/<repo>` → zainstaluj **Eco Quest**.

Nigdy nie zabijaj aplikacji ani MainApp ręcznie (3 awarie w ~30 s kasują wszystkie aplikacje). Aplikację, która się
wysypała, usuń przez Store zamiast instalować ponownie.

## Testy (na komputerze, bez auta)

```bash
node test/run.js
```

`test/szs_ecoquest/main_flow.test.js` uruchamia całą aplikację na atrapie sygnałów auta i atrapie usługi cluster-render.
Podglądy ekranów są w `docs/`. Ikonę rysuje `node tools/make_icon.js apps/szs_ecoquest/icon.png`, a atlasy czcionki
`tools/bake_fonts.py`.

## Licencje

Kod aplikacji i kit: MIT (`LICENSE`, `kit/LICENSE`). `cluster_render_client.js`: MPL-2.0 (Robert Nisipeanu), patrz
`apps/szs_ecoquest/NOTICE`. Czcionka Manrope: SIL OFL 1.1.
