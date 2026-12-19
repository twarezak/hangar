# Hangar: wytyczne dla agentów

Hangar to aplikacja desktopowa do ogarniania własnych projektów (serwisy, aplikacje, narzędzia): karta każdego projektu, dziennik prac (Shiplog) i widok „Co dalej”. Opis funkcjonalny: `docs/spec.md`. Przeczytaj go przed większą zmianą.

Projekt jest open source, ale powstaje głównie pod potrzeby autora. Przy decyzjach liczy się to, co pomaga mu ogarnąć wszystkie projekty, a nie ogólność dla hipotetycznych użytkowników.

## Język

- Interfejs, komunikaty, nazwy w kodzie, komentarze i commity po angielsku.
- Dokumentacja (`docs/`, `README.md`) po angielsku, bo repo jest dla międzynarodowej publiczności. Wyjątek: ten plik.

## Skille

- **UI i UX**: każdą pracę nad interfejsem (ekrany, komponenty, układ, kolory, typografia, ruch, stany puste i błędów) rób skillem `impeccable`.
- **Teksty**: każdy tekst dla ludzi (napisy w UI, komunikaty, README, dokumentacja, opisy PR, notatki wydań) przepuść przez skill `humanizer`.

## Dane i agenci (zasada nadrzędna)

- Źródłem prawdy są pliki JSON w katalogu danych użytkownika (jeden dokument = jeden plik). Aplikacja nie ma własnej bazy; cache musi dać się odtworzyć z plików.
- Wszystko, co robi aplikacja, agent musi móc zrobić edycją plików. Nie dodawaj funkcji, które działają tylko przez UI.
- Zapis zachowuje nieznane pola, ma stałe formatowanie (2 spacje, stała kolejność kluczy) i jest atomowy (zapis do pliku tymczasowego i rename).
- Zmiana formatu danych wymaga: aktualizacji schematów JSON, opisu w `docs/`, zgodności wstecznej albo jawnej migracji z testem.
- Git robi tylko użytkownik albo agent, aplikacja nic nie commituje w tle.

## Platformy

- Najpierw macOS. Linux i Windows mają dać się zbudować później bez przepisywania.
- Logika domenowa (model, walidacja, tygodnie ISO, „Co dalej”) w rdzeniu bez zależności od systemu, wspólnym dla aplikacji i CLI.
- Kod zależny od systemu (ścieżki, obserwowanie plików, menu, skróty, pasek menu) za małym interfejsem, w osobnym module. Ścieżki zawsze przez API do ścieżek, nigdy sklejane z `/`.
- Wybór stosu (wstępnie Rust + Tauri 2) zapisz w `docs/decisions.md` przy pierwszym kodzie. Kolejne ważne decyzje architektoniczne też tam, krótko: kontekst, decyzja, konsekwencje.

## Dobre praktyki

- Małe, czytelne moduły z jedną odpowiedzialnością. Proste rozwiązania zamiast abstrakcji na zapas.
- Testy dla logiki domenowej (szczególnie „Co dalej”, tygodnie ISO, walidacja, zapis z zachowaniem pól). Testy na fixture'ach w repo, nie na prawdziwych danych autora.
- Przed commitem: formatowanie, linter i testy muszą przechodzić:
  - `cargo fmt --all && cargo clippy --workspace --all-targets -- -D warnings && cargo test --workspace`
  - `cd app && npm run typecheck`
  - po zmianie UI: detektor skilla `impeccable` (`impeccable detect --json <pliki>`).
- Uruchomienie: `cd app && npm run tauri dev` (aplikacja), `cargo run -p hangar -- --data fixtures check` (CLI). Podgląd UI w przeglądarce na danych z `fixtures/`: `cd app && npm run mock && npm run dev`.
- `app/ui/public/mock-snapshot.json` jest w `.gitignore`; jeśli generujesz go z prawdziwych danych do podglądu, nigdy go nie commituj.
- Błędy obsługuj jawnie i pokazuj użytkownikowi z kontekstem (który plik, co jest nie tak). Bez cichego pomijania.
- Zależności tylko gdy realnie oszczędzają pracę; wolimy dojrzałe i utrzymywane biblioteki.
- Małe commity z opisem co i dlaczego. Praca na gałęziach, `main` zawsze działa.
- Dostępność: obsługa klawiaturą, kontrast, tryb jasny i ciemny.

## Prywatność

Repo jest publiczne. Nie commituj prawdziwych danych autora (listy projektów, wpisów, identyfikatorów analityki), ścieżek z jego komputera ani tokenów. Do testów i przykładów używaj wymyślonych projektów (np. `example.com`).
