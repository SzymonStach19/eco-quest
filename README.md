# Eco Quest (`szs_ecoquest`)

Gra w ekologiczną jazdę na iDrive 7 (MGU) dla hybryd plug-in, pisana pod X5 xDrive45e (G05). Punkty dostajesz za płynne
hamowanie, łagodne ruszanie, żeglowanie i km na prądzie. Do tego rangi z progami, wyzwania dzienne i tygodniowe, seria
z mnożnikiem, 31 osiągnięć, ranking kierowców i kwota, ile zaoszczędziłeś.
Zasady gry: [ZASADY.md](ZASADY.md).

![Start](docs/1-start.png)

U góry zegarów aplikacja pokazuje logo M, a na HUD (domyślnie) albo na dole zegarów mały wskaźnik żeglowania, odzysku energii i km na prądzie, bez punktów gry:

![Zegary](docs/kombi-indicators.png)

## Jak działa

- **Trasa** (`session.js`, `trip.js`): zaczyna się od 3 km/h, kończy w P albo po 90 s postoju. Zdarzenia i ocena są
  liczone w tle z prędkości, obrotów i wskazówki eDRIVE/CHARGE, a żeglowanie też z czujnika przyspieszenia. Co 30 s trasa jest zapisywana na
  dysku, więc po odcięciu zasilania zostanie policzona przy następnym starcie.
- **Postęp** (`progress.js`, `rules.js`): po trasie XP, seria, wyzwania, nagrody, osiągnięcia i zarobione trafiają do
  kierowcy, który zaczął trasę. Zapis do `player_<id>.json` w folderze danych aplikacji (zapis atomowy, uszkodzony plik
  odkładany jako `.bad`).
- **Ekran centralny** (`pages.js`): 6 stron, bez dolnego paska przycisków (Ustawienia są kartą w nagłówku). Przyciski
  są na stronach i działają tylko na postoju: w rankingu **Pokaż ligę hybrydy / Pokaż ranking** i **Sortuj** (każda
  tabela sortuje się osobno), w osiągnięciach **Strona … dalej**.
- **Liga hybrydy** (`league.js`): miesięczna rywalizacja rodziny o km na prądzie, podłączanie auta po postoju (czy
  bateria była ładowana, widać po naładowaniu na starcie następnej trasy) i koszt 100 km. Zasady w [ZASADY.md](ZASADY.md).
- **HUD i zegary** (`kombi.js`): warstwa obrazu przez usługę **cluster-render** na celu `hud` i/lub `panel` (klasa
  `content`, nigdy na wyłączność), jedno połączenie. Ustawienie **Gdzie pokazywać wskaźnik**: HUD (domyślnie), Zegary,
  HUD i zegary, Nigdzie. Co się wtedy dzieje z widgetami BMW,
  jest niżej. Bez logo i bez wskaźnika nic nie jest rysowane.
  **To ustawienie jest osobne dla każdego profilu BMW**: zmiana zapisuje się dla kierowcy, który teraz jedzie
  (`players.json`, pole `where`), a gdy wsiada inny kierowca, ustawienie przełącza się na jego wybór. Kierowca, który
  jeszcze nic nie wybrał, zostaje przy tym, co ustawienie pokazuje w tej chwili.
- **Logo i wskaźnik a widgety BMW** (ustawienie **Logo i wskaźnik na zegarach**). Gdy coś jest rysowane na całych
  zegarach (cel `panel`), BMW chowa swój widget, np. multimedia. Na środku zegarów (cel `map`) widget powinien zostać, ale
  sama nasza warstwa zasłoniłaby tam mapę BMW. Dlatego:
  - **Zawsze, widgety BMW przy Waze** (domyślnie): gdy na środku jest mapa Waze, logo i wskaźnik są na niej, a widgety BMW
    zostają. Bez Waze są na całych zegarach, bez widgetów BMW.
  - **Tylko przy Waze, widgety zawsze**: bez Waze nie ma logo ani wskaźnika na zegarach, a widgety BMW są cały czas.

  Że widget zostaje przy Waze, trzeba jeszcze sprawdzić na aucie.
- **Logo M na zegarach** (`mlogo.js`): aplikacja sama rysuje logo M u góry zegarów, osobną warstwą (`panel`, z 93),
  gdy jest włączone (domyślnie tak); gdzie i kiedy, patrz wyżej. Ustawia się je w **Ustawieniach** (bez osobnej karty): Logo M na zegarach
  (wł./wył.), wysokość (domyślnie 550 px od dołu, co 20 px), lewo/prawo, rozmiar, cień (brak/lekki/mocny) i jasność. Listy są krótkie (do 14
  pozycji), bo długa lista w menu BMW psuje pokrętło iDrive. Zegary i HUD mają w cluster-render osobne sceny (`panel`
  0x010004f8, `hud` 0x01000400; sprawdzone na aucie), więc logo na zegarach i wskaźnik na HUD są widoczne naraz.
  Osobną aplikację M Logo Overlay wtedy wyłącz albo odinstaluj, żeby dwa loga nie nakładały się na siebie.

Gracze: **każdy profil BMW to osobny gracz z nazwą profilu**, tworzony sam, gdy profil pierwszy raz się zaloguje
(`profiles.js`); jeździ ten, kto jest zalogowany. Wszyscy goście (profil Gość) dzielą jednego gracza „Gość”.

Ustawienia: gdzie pokazywać wskaźnik (osobno dla każdego profilu), logo M (włączenie, wysokość, lewo/prawo, rozmiar, cień, jasność), pozycja na zegarach i na HUD, ceny paliwa i prądu, spalanie bez
prądu i zużycie prądu (do kwoty „Zarobione”), wyzerowanie postępu kierowcy, który jedzie (stary plik zostaje jako
`player_<id>.json.reset-<czas>`). Wszystkie liczby gry są w `apps/szs_ecoquest/config.js`.

## Status: niesprawdzone na aucie

- **Pozycja wskaźnika na zegarach** jest dobrana ze zdjęcia zegarów (`config.js` → `kombi`). Na aucie trzeba ją
  sprawdzić i w razie potrzeby przesunąć ustawieniem **Pozycja na zegarach** albo poprawić `x`/`y` w configu.
- **Sygnały hybrydy** (`Efficiencytainment2`) mają nazwy pól z Cluster+, sprawdzone na G30 530e, a na X5 45e jeszcze
  nie. Bez nich nie ma żeglowania, odzysku ani kick-down, a reszta gry działa.
- **Liga hybrydy:** pojemność użyteczna baterii (21 kWh) to szacunek; poziom paliwa (`KombiIF.statusRangeTankStatus`)
  nie jest jeszcze sprawdzony na X5 (bez niego paliwo liczone jest z km na silniku spalinowym).
- **Profile BMW:** aplikacja czyta zalogowany profil (`personalization.SessionManager`) i jego nazwę
  (`personalization.UserAccount`), tak jak aplikacja Waze na zegarach. Odczyt nazwy nie jest jeszcze sprawdzony na aucie
  (w logu: `profiles: …`).
- **Tryb jazdy** (`FES.statusFESVehicleDynamicSwitchHMI`): żeglowanie liczy się tylko w ECO PRO; bez tego sygnału w
  każdym trybie.
- **Widżet multimediów na zegarach** bez Waze znika, gdy wskaźnik jest widoczny, i wraca ok. 3 s po nim: tak robią same zegary,
  gdy usługa cluster-render coś pokazuje (README cluster-render).
- **Moc odzysku przy pełnej wskazówce** (60 kW) to oszacowanie do liczenia kWh i kwoty.
- **Wyświetlacz HUD:** pozycja wskaźnika na HUD (`config.js` → `hud`) i jego czytelność do sprawdzenia na aucie.

W logu aplikacji (`szs_ecoquest.log` w folderze danych) co 5 minut jest linia `status:` z prędkością, wskazówką,
biegiem i kierowcą, a przy każdej trasie `session: trip …`. Przy każdym hamowaniu i ruszaniu jest linia z tym, co
zmierzono (`session: smooth, stop from 52 km/h, peak 0.14 g`).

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
`apps/szs_ecoquest/NOTICE`. Czcionka Manrope: SIL OFL 1.1. Logo M (`mlogo_px.js`) pochodzi z M Logo Overlay; to znak towarowy BMW AG, użyty tylko do własnego
auta.
