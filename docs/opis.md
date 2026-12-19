# Hangar: opis funkcjonalny

Stan: propozycja z 2026-12-19, przed implementacją.

## Czym jest Hangar

Hangar to aplikacja desktopowa do ogarniania wszystkich własnych projektów: serwisów internetowych, aplikacji i narzędzi. Dla każdego projektu trzyma najważniejsze informacje (co to jest, gdzie leży, na czym działa, jaki ma rytm publikacji) oraz **Shiplog**, czyli dziennik tego, co i kiedy zrobiono, razem z tym, co jest zaplanowane. Z obu tych rzeczy wynika widok „Co dalej”: do którego projektu warto teraz wrócić.

Interfejs jest po angielsku. Projekt jest open source, ale powstaje przede wszystkim pod potrzeby autora: jedna osoba, kilkadziesiąt projektów, praca ręczna i z agentami AI.

Inspiracja: [OpenBoard](https://igorsyrbu.github.io/openboard/) (lokalny, natywny, ⌘K, dostęp dla agentów przez CLI i MCP). Różnica: OpenBoard trzyma dane w SQLite, Hangar trzyma je w plikach JSON, które da się zmieniać zwykłą edycją i wersjonować w gicie.

## Najważniejsza zasada: łatwa edycja przez agentów AI

1. **Źródłem prawdy jest katalog z plikami JSON**, najlepiej w repozytorium git. Jeden dokument to jeden plik, sformatowany (wcięcia 2 spacje, stała kolejność kluczy), żeby diffy były małe, a równoległa praca z kilku miejsc rzadko dawała konflikty.
2. **Agent nie potrzebuje aplikacji.** Może pracować tak jak z każdym repo: `git pull --rebase`, edycja plików, walidacja, commit i push. Aplikacja nie może wymagać niczego, czego agent nie zrobi edytorem tekstu.
3. **Aplikacja obserwuje katalog** i od razu pokazuje zmiany zrobione przez agenta albo przez git. Nie ma własnej bazy danych. Ewentualny cache (np. indeks wyszukiwania) można w każdej chwili usunąć i odtworzyć z plików.
4. **Aplikacja zapisuje w tym samym formacie** co agent i zachowuje pola, których nie zna.
5. **Jedna walidacja dla wszystkich**: schematy JSON Schema w repo. Korzysta z nich aplikacja, CLI i agent. Katalog danych ma `README.md` z opisem modelu danych dla agentów.
6. **CLI `hangar`** dla agentów i do pracy w terminalu: `hangar log <projekt> --new 1 --note "..."` tworzy albo aktualizuje dzisiejszy wpis, `hangar next` pokazuje „Co dalej”, `hangar check` waliduje dane. Później serwer MCP z tymi samymi poleceniami. Ręczna edycja plików zawsze pozostaje dozwolona.
7. **Git zostaje w rękach użytkownika i agenta.** Aplikacja pokazuje stan (niezapisane zmiany, commity do pobrania) i ma przyciski „Pull” i „Commit & push”, ale nic nie robi w tle bez pytania.

## Model danych

Wersja 1 czyta format istniejącego dziennika autora bez migracji. Katalog danych zawiera:

- `sites/<id>.json`: karta projektu. Obecnie `{name, cadence, tier, note}`.
  - `cadence`: rytm nowych treści w tygodniach, 0 = bez rytmu.
  - `tier`: `core`, `growth`, `new`, `maint`, `hold` (taka też kolejność przy planowaniu; `hold` pomijamy).
- `entries/<id>.json`: wpis w dzienniku: `{site, date, new, fix, tech, sponsored, note, source, createdAt}`. Liczniki: nowa treść, poprawka treści lub SEO, zmiana techniczna, artykuł sponsorowany. Data w przyszłości oznacza wpis zaplanowany. Jeden wpis na projekt na dzień.
- `history/<id>.json`: zaimportowana historia tygodniowa (tylko do odczytu).
- `seo/<id>.json`: stan SEO: ostatni i następny audyt, lista kontroli z datami i znacznikiem wykonania.

Rozszerzenia karty projektu (wszystkie pola opcjonalne, więc stare pliki pozostają poprawne):

- `kind`: `site` | `app` | `tool` (domyślnie `site`)
- `url`, `repo` (ścieżka lokalna), `github`
- `stack`, `hosting`, `analytics` (`{gsc, ga4, gtm}`)
- `schedule`: ścieżka do pliku z harmonogramem publikacji w repo projektu
- `tags`, `startedAt`, `note` (dłuższy opis w Markdown)
- dla aplikacji: `stores` (App Store, Google Play), a we wpisach wydania (`kind: "release"`, `version`)
- we wpisach opcjonalnie `links` (commity, adresy opublikowanych stron)

Nazwy katalogów i pole `site` zostają w wersji 1, żeby nie psuć pracy agentów na obecnych danych. Ewentualna zmiana nazw (np. `projects/`) to osobna, świadoma migracja.

## Funkcje

### Wersja 1: przeniesienie tego, co już działa

- **Lista projektów** w pasku bocznym, grupowana po `tier`, z filtrem i wyszukiwaniem.
- **Karta projektu**: informacje z karty (edytowalne w formularzu), ostatnia i następna nowa treść, rytm, stan SEO (ostatni i następny audyt, otwarte kontrole), linki (strona, repo, Search Console).
- **Shiplog**: oś czasu wpisów projektu oraz widok wszystkich projektów tygodniami (tygodnie ISO 8601, symbole ⭐ nowa treść, ❇️ poprawka, 🔷 technika, 🤑 sponsorowany), razem z historią. Przyszłe daty jako „planned”.
- **Dodawanie i edycja wpisu** w formularzu, z zasadą „jeden wpis na projekt na dzień”.
- **Dodawanie projektu** z domyślnymi `cadence: 4` i `tier: maint`.
- **Co dalej**: ostatnia lub zaplanowana nowa treść porównana z rytmem projektu, plus zaległe kontrole SEO.
- **⌘K**: skok do projektu, nowy wpis, wyszukiwanie w notatkach.
- **Błędy danych na widoku**: gdy plik jest niepoprawny, aplikacja pokazuje nazwę pliku i błąd, zamiast go po cichu pominąć.

### Później

- Zadania i pomysły per projekt, też jako pliki.
- Odczyt harmonogramów z repo projektów (`schedule`) i porównanie z zaplanowanymi wpisami.
- Dane z Search Console i GA4 na karcie projektu (ruch, trend).
- Ikona w pasku menu z „Co dalej” i przypomnieniami o kontrolach SEO.
- Serwer MCP.

## Platformy

Najpierw macOS. Linux i Windows mają dać się zbudować później bez przepisywania aplikacji, dlatego:

- cała logika (wczytywanie i zapis plików, walidacja, tygodnie ISO, „Co dalej”) siedzi w jednym rdzeniu niezależnym od systemu, z którego korzystają aplikacja i CLI;
- kod zależny od systemu (obserwowanie plików, ścieżki, menu, skróty, pasek menu) jest wydzielony za małym interfejsem;
- nie ma zależności dostępnych tylko na jednym systemie w rdzeniu.

Wstępna propozycja stosu: rdzeń i CLI w Rust, aplikacja w Tauri 2 z interfejsem webowym. Daje to jeden kod UI na trzy systemy i małe paczki. Decyzja zapada na początku implementacji i trafia do `docs/`.

## Etapy

1. Rdzeń: model danych, schematy JSON, walidacja, „Co dalej”, testy na kopii prawdziwych danych.
2. CLI `hangar`: `check`, `next`, `log`.
3. Aplikacja tylko do odczytu: projekty, Shiplog, „Co dalej”, odświeżanie po zmianie plików.
4. Edycja: formularze wpisu i projektu, zapis z zachowaniem nieznanych pól, przyciski git.
5. Nowe pola projektu, potem MCP, zadania i dane z Search Console.
