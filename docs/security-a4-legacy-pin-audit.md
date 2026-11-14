# A4 — wyłączenie starego PIN-u i `pairing_codes`

Data audytu: 6 listopada 2026 r.
Aktualizacja implementacji lokalnej: 7 listopada 2026 r.
Status: naprawa istnieje lokalnie; nie została wdrożona ani użyta do zmiany
danych w Firebase.

## Co pozostaje bez zmian

A4 nie dotyczy PIN-u ustawianego lokalnie dla zatwierdzonej instalacji PWA.
Pozostają Firebase Authentication, aktualne zaproszenia link/QR, aktywacja
urządzenia, członkostwo restauracji, odbieranie dostępu urządzeniu oraz lokalny
PIN używany po ponownym otwarciu aplikacji.

## Co usunięto lokalnie

- `/logowanie` i `/terminal` kierują do aktualnego `/login`. Usunięto stary
  ekran parowania, ekran terminala i możliwość odtworzenia sesji `legacy_pin`.
- Kontekst pracownika działa wyłącznie na podstawie zalogowanego konta Firebase,
  aktywnego członkostwa i zatwierdzonej sesji urządzenia. Pozostałości kluczy
  `gm_emp_id`, `gm_rest_id` oraz `gm_saved_*` są tylko usuwane przy czyszczeniu
  kontekstu; nie są źródłem dostępu.
- Formularz pracownika nie generuje, nie wymaga i nie zapisuje `employee.pin`.
  Normalizacja pełnego dokumentu również nie przenosi tego pola.
- Reguły odrzucają utworzenie lub zmianę `pin`, `pinHash`, `pinSalt` i
  `localPin`. Starszy dokument można nadal zwyczajnie edytować, jeżeli stare
  pole pozostaje dokładnie niezmienione; można je również usunąć. Dzięki temu
  oczyszczenie danych nie jest warunkiem edycji każdego pracownika.
- `pairing_codes` ma w regułach `allow read, write: if false`. Klient nie
  tworzy, nie odczytuje ani nie sprząta tych dokumentów. Hard delete pracownika
  również nie odwołuje się do starej kolekcji.
- Backup nie eksportuje pól dostępu, walidator odrzuca próbę umieszczenia ich
  w pliku, a restore i rollback nie dodają ich do oczyszczonego dokumentu.

## Jednorazowe oczyszczenie

Skrypt `scripts/cleanupLegacyEmployeeAccess.mjs`:

- wymaga jawnych `--project` i `--restaurant`;
- blokuje projekt `gastromanager-ddcc9`;
- bez `--apply` wykonuje tylko dry-run;
- zapis wymaga dodatkowo `--confirm-project` zgodnego z projektem;
- `--verify` sprawdza brak pozostałości bez wykonywania zapisu;
- raportuje wyłącznie liczby oraz nazwy rodzajów usuwanych pól. Nie wypisuje
  identyfikatorów pracowników, PIN-ów, hashy ani kodów parowania.

Skrypt korzysta z Admin SDK, dlatego klient nie potrzebuje nawet przejściowego
uprawnienia do usuwania `pairing_codes`.

Przykładowe polecenia dla projektu testowego (nie wykonano ich w tym etapie):

```powershell
npm.cmd run cleanup:legacy-access -- --project gasteomanager---test --restaurant RESTAURANT_ID
npm.cmd run cleanup:legacy-access -- --project gasteomanager---test --restaurant RESTAURANT_ID --apply --confirm-project gasteomanager---test
npm.cmd run cleanup:legacy-access -- --project gasteomanager---test --restaurant RESTAURANT_ID --verify
```

## Kolejność przyszłego wdrożenia testowego

1. Wdrożyć Hosting z klientem, który nie zapisuje starego PIN-u i nie używa
   `pairing_codes`.
2. Wdrożyć końcowe `firestore.rules`. Od tego momentu starszy klient nie
   utworzy kodu ani nowego sekretu, natomiast zwykła edycja istniejącego
   pracownika nadal działa.
3. Wykonać dry-run skryptu dla jawnego projektu i restauracji; zachować tylko
   podsumowanie liczbowe.
4. Po osobnej zgodzie uruchomić `--apply`, a następnie osobne `--verify`.
5. Sprawdzić logowanie kontem, aktualne zaproszenie, aktywację nowej instalacji,
   lokalny PIN, odebranie dostępu urządzeniu i zwykłą edycję starszego
   pracownika.

Zmiana nie wymaga wdrożenia Functions ani tymczasowego rozszerzenia reguł.

## Dowody automatyczne i warunek zakończenia

Testy lokalne sprawdzają przekierowanie starego adresu, brak starego ekranu i
sesji, brak PIN-u w formularzu, blokadę pól przez reguły, całkowitą blokadę
`pairing_codes`, bezpieczną edycję starszego rekordu, dry-run skryptu oraz
wyłączenie pól dostępu z kopii. Osobne regresje obejmują aktualne zaproszenia,
sesje urządzeń i lokalny PIN.

A4 można oznaczyć jako zakończone dopiero po wdrożeniu testowym, `--verify`
potwierdzającym brak starych pól i kodów oraz ręcznym przejściu aktualnego
logowania i cyklu urządzenia. Lokalny kod nie oznacza jeszcze naprawionej
produkcji.
