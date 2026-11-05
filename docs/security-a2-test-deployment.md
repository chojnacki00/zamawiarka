# A2 — procedura wdrożenia na projekt testowy

Ta procedura dotyczy wyłącznie:

- projektu `gasteomanager---test`;
- restauracji `dSkcrwEiuzd81VwbS0d8B4ZItnn1`;
- lokalnej gałęzi z implementacją A2.

Nie wolno użyć aliasu domyślnego z `.firebaserc`, ponieważ wskazuje on
produkcję. Każde polecenie chmurowe poniżej wskazuje projekt testowy jawnie.

## Artefakty reguł

- `firestore.rules` zawiera reguły **końcowe** A2.
- `firestore.a2-transition.rules` zawiera reguły **przejściowe**.
- `firebase.a2-transition.json` jest osobną konfiguracją, która wskazuje
  wyłącznie plik reguł przejściowych. Celowo nie zawiera Functions,
  Hostingu ani indeksów, więc nie może być użyta do ich przypadkowego
  wdrożenia.
- `scripts/buildA2TransitionRules.mjs` buduje plik przejściowy z aktualnych
  reguł końcowych i zatrzymuje się, jeżeli nie rozpoznaje dokładnie miejsc,
  które wolno zmienić.

Reguły przejściowe dziedziczą całą ochronę A1 z reguł końcowych. Różnią
się tylko dwiema rzeczami:

1. manager Grafiku może jeszcze odczytać pełny dokument pracownika, aby
   otwarty starszy klient nie przestał natychmiast działać;
2. starszy klient może utworzyć pracownika bez projekcji tylko wtedy, gdy
   pracownik nie ma jeszcze technicznych pól A2, a projekcja nie istnieje.

Nowy klient od początku zapisuje pełnego pracownika i `scheduleEmployees`
atomowo. Starsza edycja rekordu, który nie został jeszcze przygotowany, jest
przejściowo dopuszczona. Po backfillu zmiana pól Grafiku bez zgodnej projekcji
jest odrzucana. Zmiana prywatnego pola, które nie wpływa na projekcję, nadal
może przejść. Usunięcie przygotowanego pracownika bez usunięcia projekcji
jest odrzucane.

To nie jest pełna zgodność zapisu starego klienta. Na czas od pierwszego
backfillu do wdrożenia klienta i końcowej weryfikacji trzeba wstrzymać
tworzenie, edycję, archiwizację i usuwanie pracowników. Otwarte stare karty
trzeba zamknąć albo zaktualizować przed regułami końcowymi.

## 1. Lokalne kontrole przed oknem wdrożenia

Polecenia uruchamiane w PowerShell:

```powershell
Set-Location 'D:\Projekty\zamawiarka'
git branch --show-current
git status --short --branch

npm.cmd run prepare:a2-transition-rules
npm.cmd run check:a2-transition-rules
npm.cmd run test:a2-transition-rules
npm.cmd run test:firestore-rules
npm.cmd run build:test:hosting
git diff --check
```

Nie przechodzić dalej, jeżeli reguły przejściowe są nieaktualne albo
którakolwiek kontrola nie przechodzi.

## 2. Wdrożenie reguł przejściowych

Skrypt przed wdrożeniem sprawdza projekt aplikacji testowej, nazwę pliku reguł,
zgodność wygenerowanego artefaktu i dostęp Firebase CLI. Wdraża wyłącznie
`firestore:rules`:

```powershell
Set-Location 'D:\Projekty\zamawiarka'
node .\scripts\deployTestA2TransitionRules.mjs --confirm-project=gasteomanager---test
```

Nie używać na tym etapie `npm.cmd run deploy:test:rules`, bo to polecenie
wdraża reguły końcowe.

Po wdrożeniu rozpocząć kontrolowane okno bez zmian danych pracowników.

## 3. Dry-run, backfill i weryfikacja projekcji

Skrypt korzysta z Application Default Credentials. Sprawdzenie dostępu nie
powinno wypisywać tokena:

```powershell
Set-Location 'D:\Projekty\zamawiarka'
npm.cmd run test:schedule-employees-admin
gcloud auth application-default print-access-token --project=gasteomanager---test | Out-Null

npm.cmd run prepare:schedule-employees -- --project gasteomanager---test --restaurant dSkcrwEiuzd81VwbS0d8B4ZItnn1
```

Dry-run nie zapisuje danych i nie wypisuje danych osobowych. Trzeba sprawdzić
`recordsToPrepare` oraz `orphanProjectionCount`. Sieroca projekcja wymaga
osobnego wyjaśnienia; skrypt nie usuwa jej automatycznie.

Właściwy zapis:

```powershell
npm.cmd run prepare:schedule-employees -- --project gasteomanager---test --restaurant dSkcrwEiuzd81VwbS0d8B4ZItnn1 --apply --confirm-project gasteomanager---test
```

Niezależna weryfikacja tylko do odczytu:

```powershell
npm.cmd run prepare:schedule-employees -- --project gasteomanager---test --restaurant dSkcrwEiuzd81VwbS0d8B4ZItnn1 --verify
```

`--verify` kończy się błędem, jeżeli brakuje projekcji, zawartość projekcji
różni się od pełnego pracownika, liczby rekordów są różne albo istnieje
sieroca projekcja. Nie wolno przechodzić dalej bez poprawnego wyniku.

## 4. Wdrożenie wyłącznie Functions zmienionych przez A2

A2 zmienia następujące istniejące Functions:

- `createRestaurantBackup`;
- `previewRestaurantBackup`;
- `restoreRestaurantBackup`;
- `recoverRestaurantBackup`;
- `saveEmployeeAvailability`;
- `deliverNotificationEvent`.

Pierwsze cztery zachowują spójność projekcji podczas eksportu, podglądu,
restore i rollbacku. `saveEmployeeAvailability` sprawdza obsadę na podstawie
projekcji, a `deliverNotificationEvent` kwalifikuje odbiorców z projekcji.

Nie wdrażać zbiorczo `functions`. W szczególności nie wdrażać
`getRestaurantBackupOperation`: jego runtime to `gm-backup-runtime`, a ostatni
sprawdzony build używa `gm-functions-build`. Firebase CLI nie utrwala konta
build tego pilota.

```powershell
Set-Location 'D:\Projekty\zamawiarka'
$FirebaseCli = '.\node_modules\firebase-tools\lib\bin\firebase.js'
$A2Functions = 'functions:createRestaurantBackup,functions:previewRestaurantBackup,functions:restoreRestaurantBackup,functions:recoverRestaurantBackup,functions:saveEmployeeAvailability,functions:deliverNotificationEvent'

node $FirebaseCli deploy --only $A2Functions --project gasteomanager---test --non-interactive
```

Po wdrożeniu sprawdzić, że pilot IAM nie został zmieniony:

```powershell
gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format="yaml(name,state,serviceConfig.serviceAccountEmail,buildConfig.serviceAccount,buildConfig.build)"
$BuildName = gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format="value(buildConfig.build)"
$BuildId = Split-Path $BuildName -Leaf
gcloud builds describe $BuildId --region=europe-west1 --project=gasteomanager---test --format="yaml(id,status,serviceAccount)"
```

Oczekiwane są odpowiednio `gm-backup-runtime@...` i
`gm-functions-build@...`. Niezgodność zatrzymuje wdrożenie.

## 5. Build i Hosting testowy

```powershell
Set-Location 'D:\Projekty\zamawiarka'
npm.cmd run build:test:hosting
$FirebaseCli = '.\node_modules\firebase-tools\lib\bin\firebase.js'
node $FirebaseCli deploy --only hosting --project gasteomanager---test --non-interactive
```

To polecenie wdraża tylko Hosting. Nie wdraża reguł, Functions, indeksów ani
Storage.

## 6. Testy przejściowe i ostateczna kontrola danych

Wykonać testy ręczne opisane na końcu dokumentu. Następnie upewnić się,
że wszystkie stare karty aplikacji są zamknięte albo mają nową wersję.
Powtórzyć dry-run i rygorystyczną weryfikację:

```powershell
Set-Location 'D:\Projekty\zamawiarka'
npm.cmd run prepare:schedule-employees -- --project gasteomanager---test --restaurant dSkcrwEiuzd81VwbS0d8B4ZItnn1
npm.cmd run prepare:schedule-employees -- --project gasteomanager---test --restaurant dSkcrwEiuzd81VwbS0d8B4ZItnn1 --verify
```

Oczekiwane: `recordsToPrepare: 0`, `orphanProjectionCount: 0`, równe liczby
pracowników i projekcji oraz poprawny kod zakończenia.

## 7. Wdrożenie reguł końcowych i zakończenie A2

Najpierw ostatni lokalny test reguł końcowych, potem bezpieczne polecenie
wdrażające wyłącznie `firestore.rules` do jawnie sprawdzonego projektu:

```powershell
Set-Location 'D:\Projekty\zamawiarka'
npm.cmd run test:firestore-rules
node .\scripts\deployTestFirestoreRules.mjs --confirm-project=gasteomanager---test
```

Po wdrożeniu ponownie wykonać:

```powershell
npm.cmd run prepare:schedule-employees -- --project gasteomanager---test --restaurant dSkcrwEiuzd81VwbS0d8B4ZItnn1 --verify
```

Następnie powtórzyć odmowę bezpośredniego odczytu pełnego `employees`
przez managera tylko Grafiku oraz pełny cykl Grafiku. Dopiero reguły końcowe,
zgodne projekcje i zaliczony cykl Grafiku zamykają A2. Same reguły przejściowe
nie zamykają zadania.

## Limit 16 stanowisk i 16 grup

Limit dotyczy osobno jednego pracownika:

- najwyżej 16 unikalnych przypisań stanowisk;
- najwyżej 16 unikalnych grup pracowniczych.

Nie jest to limit liczby stanowisk ani grup w restauracji. Kompetencja jest
drugą, równoległą wartością każdego przypisanego stanowiska i nie tworzy
osobnego limitu.

Formularz zatrzymuje zapis przed wysłaniem do Firestore i wskazuje, który limit
został przekroczony. Wspólny builder klienta oraz backendu również odrzuca dane
z czytelnym błędem. Backfill oblicza komplet zmian przed pierwszym zapisem i
kończy się błędem, jeżeli któryś pracownik przekracza limit. Żadna ze ścieżek
nie obcina listy.

Reguły sprawdzają listy bez liniowego rozwijania warunku dla każdej pozycji:
identyfikatory stanowisk i grup muszą być listami tekstów, a kompetencje mogą
zawierać wyłącznie poziomy 0–5. Test Emulatora wykonuje tworzenie i edycję
rekordu z pełnymi 16 stanowiskami oraz 16 grupami osobno dla ownera i managera
zespołu, na regułach przejściowych i końcowych. Osobne przypadki odrzucają
17 przypisań, niezgodną projekcję, identyfikator o złym typie i profil spoza
zakresu managera; odmowa nie jest zaliczana, jeżeli Emulator zgłosi limit 1000
wyrażeń. Próba atomowej eskalacji przez pracownika, projekcję i członkostwo
jest sprawdzana przy pełnych 16 stanowiskach i 16 grupach.

## Cache i praca offline

Nowy klient używa cache Firestore w pamięci. Po pełnym zamknięciu lub
odświeżeniu nie zachowuje danych Grafiku do pracy offline i musi połączyć się
z serwerem. Przy starcie próbuje usunąć wyłącznie stary cache Firestore
IndexedDB. Jeżeli stara karta nadal go blokuje, trzeba zamknąć wszystkie karty
i instalacje PWA tej aplikacji, a następnie uruchomić nową wersję ponownie.

Nie zaleca się domyślnie czyszczenia wszystkich danych witryny. Taka operacja
może usunąć identyfikator lokalnej instalacji, aktywację urządzenia i lokalny
PIN. Jeżeli jest konieczna jako ostatnia metoda, manager musi być przygotowany
na wygenerowanie nowego zaproszenia „Dodaj urządzenie”, ponowną aktywację tej
instalacji i ustawienie PIN-u. Samo zwykłe odświeżenie nowego klienta nie powinno
usuwać aktywacji ani PIN-u.

## Krótki test ręczny

1. **Manager tylko Grafiku** — otwiera listę grafików, tworzy grafik, wykonuje
   ręczny przydział, uruchamia generator, stosuje i cofa propozycję, otwiera
   dyspozycje managera i kalendarz, generuje PDF oraz publikuje. W narzędziach
   sieciowych nie otrzymuje pełnych dokumentów pracowników. Bezpośredni odczyt
   `employees` jest odrzucony po regułach końcowych.
2. **Manager zespołu** — odczytuje i edytuje pełny profil, stanowiska, grupy,
   status oraz wykonuje hard delete. Każda operacja utrzymuje projekcję; limity
   16 są wyjaśniane przed zapisem.
3. **Zwykły pracownik** — po starcie nie pobiera listy zespołu, zapisuje własną
   dyspozycję i widzi wyłącznie dane potrzebne w opublikowanym kalendarzu.
4. **Odebranie uprawnienia podczas aktywnej sesji** — manager ma otwarty widok,
   owner odbiera ostatnie prawo do Grafiku/zespołu; listener zostaje odłączony,
   store i otwarty formularz są czyszczone, ponowne wejście pod adres jest
   odrzucone, a spóźniona odpowiedź nie przywraca danych.
5. **Backup/restore** — owner tworzy kopię, zmienia testowego pracownika i
   Grafik, wykonuje podgląd oraz restore, a następnie sprawdza pracownika,
   projekcję i Grafik. Sprawdzić również status operacji oraz rollback po
   kontrolowanej próbie w środowisku testowym. Częściowy import samych towarów
   i ustawień Zamawiarki nie może zmienić pracowników ani grafików.
