# GastroManager

Aplikacja Vue 3 + Vite korzystająca z Firebase. Teksty interfejsu i
dokumentacja użytkowa są prowadzone po polsku.

## Lokalny start na Emulatorach

Wymagane są Node.js, Java oraz zależności zainstalowane przez `npm.cmd ci`.
Emulatory zawsze pracują na lokalnym projekcie `demo-gastromanager`.

W pierwszym terminalu:

```powershell
npm.cmd run emulators
```

W drugim terminalu:

```powershell
npm.cmd run dev:emulators
```

Interfejs Emulatorów jest dostępny pod `http://127.0.0.1:4000`. Pełna
instrukcja testów kont i zaproszeń znajduje się w
[`docs/firebase-emulator-testing.md`](docs/firebase-emulator-testing.md).

Najważniejsze kontrole lokalne:

```powershell
npm.cmd run test
npm.cmd run test:emulators
npm.cmd run build:test:hosting
git diff --check
```

## Zasady współpracy

- Każde zadanie realizuj na własnej gałęzi utworzonej z aktualnej gałęzi
  zespołu.
- Zmiany przekazuj przez pull request. Nie wykonuj merge bez przeglądu drugiej
  osoby.
- Nie używaj danych, kont ani sekretów z projektów produkcyjnych.
- Nie wykonuj wdrożeń Firebase bez osobnego, wyraźnego uzgodnienia zakresu i
  projektu docelowego.
- Do zwykłej pracy i testów używaj Emulatorów. Prawdziwy projekt developmentu
  służy wyłącznie do uzgodnionych testów integracyjnych.
- Nie commituj `.env.*.local`, certyfikatów, kluczy, cache Firebase, backupów,
  `output/`, `dev-dist/`, `dist/`, logów ani `node_modules/`.
- Przed pull requestem uruchom testy dotyczące zmiany, build oraz
  `git diff --check`.

Konfiguracja środowisk i bezpieczne polecenia wdrożeniowe są opisane w
[`docs/firebase-development-environment.md`](docs/firebase-development-environment.md).
