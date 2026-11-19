# Plan uruchomienia LaSpezii

Status: etap platformy wdrożony i częściowo sprawdzony w `gasteomanager---test`;
bieżące poprawki pozostają lokalne do następnego kontrolowanego wdrożenia
Data aktualizacji: 18 listopada 2026 r.

Aktualizacja środowisk: nowym, odseparowanym projektem rozwoju jest
`project-479adea6-3e19-4075-af7`. `gasteomanager---test` jest od teraz
chronionym projektem aplikacji głównej z witryną `gastromanager-app`, a
`gastromanager-ddcc9` pozostaje chronioną starą produkcją. Szczegółowa procedura
uruchomienia usług znajduje się w `docs/firebase-development-environment.md`.

## Cel

Uruchomić LaSpezię jako nową, pustą restaurację w nowej wersji
GastroManagera. Restauracja ma mieć stały `restaurantId`, niezależny od konta
właściciela i administratora aplikacji. Do produkcji nie przenosimy fikcyjnych
pracowników, grafików ani dyspozycji z projektu używanego do testów.

Minimalny podział odpowiedzialności:

- administrator aplikacji tworzy restaurację, zaprasza jej właściciela oraz
  blokuje lub odblokowuje całą restaurację;
- właściciel sam ustawia hasło i zarządza wyłącznie swoją restauracją;
- pracownicy korzystają wyłącznie ze swojej restauracji, zgodnie z nadanymi
  uprawnieniami i zatwierdzonym urządzeniem.

Administrator aplikacji nie jest pracownikiem restauracji. Jego uprawnienia nie
mogą być zapisane w profilu pracownika ani nadane przez właściciela lub managera
restauracji.

## Aktualny stan implementacji minimalnego podziału

Lokalnie, na gałęzi `feature/platform-admin-restaurants`, przygotowano:

- zaufaną rolę administratora aplikacji w `platformAdmins/{authUid}`, obsługiwaną
  wyłącznie przez Functions i skrypt administracyjny z domyślnym dry-run;
- panel listy restauracji, utworzenia restauracji, zaproszenia właściciela,
  ponowienia zaproszenia oraz blokady i odblokowania;
- stały `restaurantId` generowany niezależnie od UID;
- jednorazowe, wygasające zaproszenie właściciela dla konkretnego adresu e-mail;
- aktywację właściciela dla nowego i istniejącego konta Firebase Auth;
- serwerową blokadę restauracji w regułach, callable Functions, aktywacji
  zaproszeń i dostarczaniu powiadomień;
- listener statusu restauracji, który odłącza dane biznesowe w aktywnej sesji;
- transakcyjne rozstrzygnięcie wyścigu między blokadą restauracji a rozpoczęciem
  restore/recovery;
- dziennik utworzenia, blokady i odblokowania bez tokenów i danych pracowników.

Podstawowy etap platformy został wdrożony wyłącznie do
`gasteomanager---test`. W tym projekcie administrator utworzył Testową
Restaurację A, właściciel przyjął zaproszenie i uzyskał dostęp. Brakujący
startowy `app/state` został rozpoznany i naprawiony bez usuwania restauracji.
Późniejsze poprawki pierwszego zapisu, aktywacji, blokady/odblokowania i
bezpieczeństwa spóźnionych odpowiedzi są nadal zmianami lokalnymi; nie wolno
traktować ich jako wdrożonych tylko dlatego, że wcześniejsza wersja platformy
działa w projekcie testowym.

### Wyniki kontroli lokalnej

Po implementacji potwierdzono:

- pełny zestaw testów jednostkowych: 983/983;
- pełne reguły Firestore: 105/105 testów;
- przepływ administratora, dwóch restauracji i właścicieli: 5/5 testów;
- zapis dyspozycji przez backend: 6/6 testów;
- backup v3, restore, rollback, recovery i retencję: 28/28 testów;
- proces Emulatora Functions działał na Node 22 (`Using node@22 from host`);
- build testowego Hostingu zakończył się poprawnie.

Test zmiany użytkownika w tej samej restauracji potwierdza, że spóźniona
odpowiedź poprzedniego konta jest odrzucana zarówno przez rewizję ładowania, jak
i UID bieżącej sesji. Testy reguł zaproszeń i profili obejmują legalne oraz
niedozwolone operacje. Dodatkowa kontrola kończy się błędem, jeżeli Emulator
zgłosi limit 1000 wyrażeń; po uproszczeniu rozgałęzień zaproszeń i przypisań
zestaw 10/10 przeszedł bez tego komunikatu.

Testy platformy korzystają z klienckiego SDK Firebase dla sprawdzanych operacji.
Admin SDK jest używane wyłącznie do przygotowania fikcyjnych danych i ich
odczytowej kontroli. Odmowy wynikają z reguł i warunków handlerów, a nie z
limitu 1000 wyrażeń reguł.

### Faktycznie wykonane wdrożenia i testy

W `gasteomanager---test` działają już wcześniej wdrożone A1, A2, A3, A4,
backup v3 oraz pierwszy wariant panelu platformy. Potwierdzono między innymi
izolowany odczyt `scheduleEmployees`, odmowę pełnego `employees` dla managera
Grafiku, cykl Grafiku i PDF, systemowy push, backup/restore v3 oraz aktywację
istniejącego konta po nowym zaproszeniu. Pilotowana funkcja
`getRestaurantBackupOperation` zachowuje dedykowane konta runtime i build.

Ręcznie sprawdzono utworzenie i aktywację Testowej Restauracji A. Test ujawnił
dwa rzeczywiste braki: początkowo nie powstał `app/state`, a pierwszy zapis
towaru był odrzucany przez osłonę pustego stanu. Poprawki obu ścieżek powstały
lokalnie i mają testy rzeczywistej ścieżki klienta, ale wymagają ponownego,
celowanego wdrożenia przed użyciem danych LaSpezii. Nie ma jeszcze dowodu
pełnego testu wszystkich aktualnych lokalnych zmian na docelowej witrynie
`gastromanager-app.web.app`.

## Potwierdzony stan obecny

### Identyfikator restauracji i członkostwa

Dane firmowe są przechowywane pod `users/{restaurantId}/...`, natomiast dane
dostępu pod `restaurants/{restaurantId}` i jego podkolekcjami. Członkostwo
`restaurants/{restaurantId}/members/{authUid}` łączy konto Firebase Auth z
restauracją. To już pozwala używać `restaurantId` niezależnego od UID.

Wyjątkiem jest stary start pierwszego właściciela. Obecny bootstrap rozpoznaje
istniejący `users/{uid}/app/state` i tworzy restaurację o identyfikatorze równym
UID właściciela. Ten wyjątek należy zachować tylko dla istniejących danych, a
nie używać przy tworzeniu LaSpezii ani kolejnych restauracji.

Store sesji potrafi odczytać członkostwa jednego konta w kilku restauracjach i
zapamiętać aktywną restaurację. Nie ma jednak kompletnego, użytkowego ekranu
przełączania restauracji ani roli administratora aplikacji.

### Rola właściciela i profile pracowników

Właściciel jest oznaczony przez członkostwo `role: owner`. Nie jest profilem
uprawnień pracownika. Pracownik ma `role: employee`, wskazanie pracownika,
profil uprawnień oraz zatwierdzoną sesję urządzenia.

Naprawy A1 i A2 chronią przypisywanie profili oraz oddzielają ograniczone dane
Grafiku od pełnych danych pracownika. Nowy model administratora nie może
omijać ani zastępować tych zabezpieczeń.

### Status restauracji

Dokument restauracji ma pole `status`. Zaufana Function zmienia je atomowo ze
znacznikiem `restaurantAccessBlocks/{restaurantId}`. Reguły odrzucają dostęp,
gdy znacznik istnieje; klient nadal odczytuje status, aby pokazać czytelny ekran
blokady. Znacznik nie jest dostępny do bezpośredniego zapisu ani odczytu przez
klienta.

Callable Functions kopii i dyspozycji sprawdzają aktywny status restauracji.
Aktywacja właściciela i pracownika jest blokowana, a trigger powiadomień
oznacza zdarzenie jako niewysłane dla zablokowanej restauracji. Funkcje
sprzątające pozostają dostępne, ponieważ nie przywracają dostępu ani nie
tworzą nowych danych biznesowych.

### Dane i cache klienta

Firestore klienta używa pamięciowego cache. Przy uruchomieniu aplikacja próbuje
również usunąć pozostałości wcześniejszego trwałego cache Firestore. Firebase
Auth, lokalna aktywacja urządzenia, PIN i preferencje instalacji pozostają w
pamięci przeglądarki zgodnie z ich przeznaczeniem.

Przy zmianie konta, restauracji, utracie uprawnień albo `permission-denied`
aplikacja odłącza listenery i czyści dane biznesowe ze store'ów. Odpowiedzi
starego kontekstu są odrzucane przez porównanie `restaurantId` i rewizji
ładowania.

Ładowanie głównego `app/state` ma stany `loading`, `ready`, `missing` i `error`.
Zapis jest dozwolony tylko po poprawnym wczytaniu dokładnie tej restauracji.
Brak dokumentu lub błąd odczytu nie powinien więc zostać zapisany jako pusty
stan. To zabezpieczenie trzeba zachować i objąć testami dwóch restauracji.

### Profile zatrudnienia a manager Grafiku

Obecnie osoba z `can_manage_schedule` może wyświetlać i edytować profile
zatrudnienia. Jest to spójne w regułach Firestore, routingu, store i pomocy.
Generator korzysta z tych profili do celów i ograniczeń grafiku. Na potrzeby
uruchomienia przyjmujemy to jako zamierzone zachowanie: manager Grafiku ma
widzieć i edytować profile zatrudnienia. Ewentualne odebranie tego prawa jest
osobną decyzją produktową i wymagałoby rozdzielenia uprawnień.

## Minimalny model docelowy

### Dane dostępu

Proponowany podział:

| Miejsce | Zawartość | Kto zapisuje |
| --- | --- | --- |
| `platformAdmins/{authUid}` | zaufane oznaczenie administratora aplikacji | wyłącznie zaufany proces administracyjny |
| `restaurants/{restaurantId}` | nazwa, stały identyfikator, `status`, UID właściciela | zaufany backend; właściciel tylko dozwolone pola własnej restauracji |
| `restaurants/{restaurantId}/members/{authUid}` | członkostwo właściciela lub pracownika | istniejące bezpieczne przepływy i zaufany backend |
| `accounts/{authUid}` | dane konta wspólne dla restauracji | istniejący przepływ konta |
| `users/{restaurantId}/...` | dane biznesowe restauracji | członkowie zgodnie z regułami |

`platformAdmins` nie może być odczytywane ani zapisywane przez managera
restauracji. Najmniejszym bezpiecznym rozwiązaniem jest weryfikowanie tej roli
w zaufanych Functions. Alternatywą jest zarządzany poza aplikacją custom claim,
ale nie powinien być on jedynym źródłem listy restauracji i ich statusu.

### Panel administratora aplikacji

Panel udostępnia tylko trzy operacje:

1. lista restauracji z podstawowym statusem;
2. utworzenie restauracji i zaproszenia właściciela;
3. blokada lub odblokowanie restauracji.

Operacje wykonują callable Functions. Nie otwieramy administratorowi
bezpośredniego, szerokiego zapisu wszystkich danych restauracji. Administrator
nie otrzymuje profilu pracownika i nie musi być członkiem restauracji.

### Utworzenie restauracji i właściciela

1. Backend generuje nowy, stały `restaurantId` niezależny od UID.
2. Backend tworzy dokument restauracji w stanie przygotowania oraz jednorazowe
   zaproszenie właściciela przypisane do `restaurantId` i adresu e-mail.
3. Właściciel otwiera zaproszenie, tworzy konto Firebase Auth albo loguje się do
   istniejącego konta i sam ustawia hasło.
4. Zaufany backend tworzy członkostwo `owner`, aktywuje restaurację i zużywa
   zaproszenie atomowo.
5. Administrator nigdy nie otrzymuje hasła właściciela.

Najmniejsza zmiana może wykorzystać obecne zasady jednorazowych zaproszeń,
zużywania tokenu i izolacji restauracji, ale zaproszenie właściciela musi mieć
osobny cel i osobną kontrolę backendową. Nie może przechodzić ścieżką profilu
pracownika ani wymagać utworzenia fikcyjnego pracownika.

### Blokada całej restauracji

Autorytatywne stany restauracji: co najmniej `active` i `suspended`. Stan
`preparing` może być użyty wyłącznie podczas bezpiecznego tworzenia.

Blokada musi działać w kilku miejscach jednocześnie:

- reguły Firestore: centralne sprawdzenie aktywnej restauracji w dostępie do
  danych biznesowych;
- Functions: sprawdzenie statusu przed operacją właściciela, zapisem
  dyspozycji, backupem, restore, subskrypcją oraz aktywacją zaproszenia;
- powiadomienia: brak nowych historii i wysyłek dla zablokowanej restauracji;
- klient: listener dokumentu restauracji odłącza listenery, czyści store'y i
  pokazuje informację o blokadzie;
- zaproszenia i urządzenia: istniejące sesje nie dają dostępu, a nowe
  aktywacje są odrzucane.

Blokada nie usuwa danych, kont Auth, członkostw, urządzeń ani historii. Po
odblokowaniu nadal obowiązują dotychczasowe zasady aktywnego członkostwa i
zatwierdzonego urządzenia.

### Restore i recovery podczas blokowania

Najmniejsza bezpieczna zasada: nie pozwalać zawiesić restauracji, gdy trwa
restore lub recovery. Operacja blokady i rozpoczęcie restore muszą w transakcji
sprawdzić zarówno status restauracji, jak i blokadę backupu. Dzięki temu nie
powstaje stan, w którym zablokowany właściciel nie może dokończyć wymaganej
naprawy danych.

Jeżeli operacja backupu jest niedokończona, administrator widzi tylko informację
o konieczności dokończenia recovery przez właściciela; nie otrzymuje dostępu do
danych restauracji. Po potwierdzonym zakończeniu lub recovery można wykonać
blokadę. Sprzątające Functions mogą nadal działać, o ile nie przywracają dostępu
użytkownikom ani nie tworzą powiadomień biznesowych.

## Zależności poszczególnych obszarów

| Obszar | Stan obecny | Minimalna zmiana |
| --- | --- | --- |
| Auth | konta właściciela i pracowników już korzystają z Firebase Auth | dodać zaufany przepływ zaproszenia właściciela; bez haseł administratora |
| Restauracje | stały kontekst istnieje, ale legacy bootstrap wiąże pierwszy ID z UID | nowe restauracje tworzyć wyłącznie z niezależnym ID przez backend |
| Członkostwa | obsługują owner/employee i wiele restauracji | owner tworzyć z zaproszenia administratora; zachować A1 |
| Urządzenia i lokalny PIN | przypisane do UID, restauracji i sesji Auth | blokada restauracji unieważnia dostęp serwerowo, bez usuwania urządzeń |
| Zaproszenia | obecny przepływ jest pracowniczy | dodać osobny typ właściciela i blokadę aktywacji przy `suspended` |
| Reguły | izolują dane według `restaurantId` i sprawdzają znacznik blokady | przed wdrożeniem zachować test 105/105 i wdrożyć reguły razem z przygotowanymi Functions |
| Functions | operacje biznesowe znają status restauracji | wdrożyć wyłącznie wskazane nowe i zmienione Functions |
| Backup | owner i świeże uwierzytelnienie; restore blokuje zapisy i koliduje transakcyjnie z zawieszeniem | zachować osobną tożsamość runtime/build `getRestaurantBackupOperation` |
| Push | zablokowana restauracja nie dostaje nowego push | zachować obecne sekrety VAPID i trigger Eventarc |
| Cache i store'y | listener statusu odłącza kontekst i czyści store'y | potwierdzić ręcznie aktywną sesję po wdrożeniu testowym |

## Środowiska przed uruchomieniem

### Kolejność przygotowania środowisk

- `gastromanager-ddcc9` pozostaje starą, nietkniętą produkcją do osobnej
  decyzji o zakończeniu jej używania;
- `project-479adea6-3e19-4075-af7` jest jedynym projektem rozwoju i testów;
- `gasteomanager---test` jest chronionym projektem aplikacji głównej;
- Firestore w development ma zachować `europe-central2`, a Functions
  `europe-west1`; triggery Eventarc Firestore muszą być utworzone w regionie
  bazy `europe-central2`;
- przed wprowadzeniem danych LaSpezii cały cykl dwóch fikcyjnych restauracji
  musi przejść w nowym projekcie rozwojowym;
- kont, sesji, danych restauracji i sekretów nie kopiujemy między projektami.

### Jawny cel Hostingu aplikacji głównej

W `gasteomanager---test` istnieje osobna witryna
`gastromanager-app.web.app`; domena jest również dodana do autoryzowanych domen
Firebase Authentication. Repozytorium ma dla niej osobny target
`gastromanager-app` w `.firebaserc` i osobną konfigurację
`firebase.hosting.gastromanager-app.json`. Dzięki temu nie trzeba korzystać z
domyślnego projektu ani domyślnej witryny.

Publikacja tej witryny ma od teraz osobny, jawny przebieg:

```powershell
npm.cmd run deploy:main:hosting
```

Nie należy zastępować tego polecenia ogólnym `--only hosting`. Przykład
środowiska zawiera
`VITE_PUBLIC_APP_URL=https://gastromanager-app.web.app`. Generator zaproszeń
pracowniczych, zaproszeń właściciela, resetu hasła i powrotu po zmianie e-maila
buduje adres z tej konfiguracji albo z bieżącego originu. W kodzie tych linków
nie ma na stałe wpisanego starego adresu Hostingu. Wiadomości weryfikacyjne
wysyłane bez własnego `actionCodeSettings` korzystają jednak z ustawień szablonu
Firebase Authentication, dlatego przed startem trzeba odczytowo potwierdzić w
konsoli ich domenę i adres akcji.

### Konieczne zabezpieczenie skryptów

Kod ma centralną listę projektów: development, aplikacja główna, stara
produkcja i Emulator. `.firebaserc` domyślnie wskazuje development. Skrypty
wdrażania reguł, Hostingu i Functions, backfill A2 oraz cleanup A4 akceptują
wyłącznie `project-479adea6-3e19-4075-af7` i odrzucają oba projekty chronione.

Przed uruchomieniem LaSpezii trzeba:

1. ręcznie uruchomić wymagane usługi w nowym projekcie;
2. utworzyć jego własną aplikację Web, Hosting, sekrety VAPID i konta IAM;
3. wdrożyć reguły, indeksy, Functions i Hosting tylko do development;
4. sprawdzić izolację dwóch restauracji, blokady aktywnych sesji i restore;
5. wykonać A4 dry-run/cleanup/verify wyłącznie w development;
6. dopiero po zaliczeniu kryteriów startu przygotować pustą LaSpezię w projekcie
   głównym.

Przepięto lokalnie runtime testowy, skrypty reguł, Hostingu i Functions,
backfill A2, cleanup A4, przykłady konfiguracji oraz testy ochronne. Emulatory
pozostają przy `demo-gastromanager` i sprawdzają wspólną listę projektów
chronionych. Narzędzia administracyjne, które z założenia mogą działać na
projekcie głównym, nadal wymagają osobnego jawnego potwierdzenia; nie są
częścią zwykłej ścieżki development.

Samo ustawienie aliasów nie konfiguruje usług Firebase i nie tworzy danych.

### Pilot IAM

W nowym projekcie rozwojowym trzeba utworzyć bez kluczy odpowiedniki kont
`gm-backup-runtime` i `gm-functions-build`, nadać im wyłącznie sprawdzone role
i zachować osobny proces wdrożenia `getRestaurantBackupOperation`. W projekcie
głównym
projekcie konto runtime/build pilota nie może zostać cofnięte przez zbiorczy
deploy Functions. Kont IAM, sekretów, Scheduler, Eventarc ani konfiguracji
VAPID nie przenosimy do development — tworzymy osobne zasoby.

## Celowany audyt ryzyka znikania danych

Przed danymi LaSpezii wymagane są testy, które sprawdzają działanie funkcji, a
nie tylko liczbę dokumentów:

1. **Pusty wynik a błąd odczytu.** Brak dokumentu, `permission-denied`, błąd
   sieci i prawidłowo pusta lista muszą mieć różne stany. Żaden błąd nie może
   uruchomić zapisu pustych danych.
2. **Watchery i spóźnione odpowiedzi.** Po zmianie konta lub restauracji wynik
   starego zapytania nie może wejść do store'a ani zostać zapisany w nowej
   restauracji.
3. **Masowe zapisy i usuwanie.** Restore, usuwanie grafiku, pracownika, okresu i
   cleanup muszą być ograniczone do jawnego `restaurantId`, mieć potwierdzenie
   i test przerwania/ponowienia.
4. **Równoległa edycja.** Rewizje grafiku, backup lock i transakcje muszą
   odrzucać nieaktualny zapis, bez częściowego wyniku.
5. **Zmiana uprawnień w otwartej sesji.** Reguły odrzucają kolejne operacje, a
   klient odłącza listenery, czyści store'y i otwarte formularze.
6. **Zmiana restauracji.** Dane A nigdy nie pojawiają się w B; test obejmuje
   Zamawiarkę, Grafik, PDF, dyspozycje, powiadomienia, backup oraz lokalne
   preferencje instalacji.
7. **Dwie restauracje równocześnie.** Konta właścicieli i pracowników mają
   bezpośrednio odrzucony odczyt i zapis cudzych dokumentów oraz Functions.

Obecny kod ma ważne zabezpieczenia: zapis `app/state` jest blokowany przed
pełnym wczytaniem właściwej restauracji, listenery porównują kontekst, a zmiana
sesji centralnie czyści store'y. Nie zastępuje to powyższych testów regresji.

Aktualnie potwierdzone testami są: blokada zapisu w stanach `loading`, `error`
i po zmianie `restaurantId`; brak nadpisania rozpoznawalnych danych restauracji
B podczas aktywacji właściciela; pierwszy zapis towaru przez rzeczywistą ścieżkę
klienta i jego ponowny odczyt; oraz odrzucenie opóźnionej odpowiedzi poprzedniego
konta przy przełączeniu użytkownika w tej samej restauracji. Nadal osobno trzeba
sprawdzić w docelowej PWA przejścia tło/pierwszy plan i długotrwałe listenery po
zmianie konta.

## Status A4 przed uruchomieniem

Kod A4 usuwa użycie starego `employee.pin`, `pairing_codes` i sesji
`legacy_pin`, blokuje stary przepływ w regułach oraz zawiera skrypt czyszczący
z domyślnym dry-run. Aktualne zaproszenia, zatwierdzone urządzenie i lokalny PIN
pozostają właściwym mechanizmem.

Nie ma jednak w lokalnym audycie dowodu, że cleanup A4 został wykonany w
`gasteomanager---test`. Przed promocją trzeba uruchomić odczytowe `--verify`, a
jeżeli wykaże stare pola lub `pairing_codes`, przeprowadzić uzgodnione dry-run,
cleanup i ponowne `--verify` jawnie na tym projekcie. Nie wolno zakładać
wykonania czyszczenia na podstawie samego wdrożenia klienta, Functions lub
reguł.

Dla istniejącej restauracji testowej odczytowa weryfikacja A4 ma dokładnie tę
postać (bez `--apply`):

```powershell
npm.cmd run cleanup:legacy-access -- `
  --project gasteomanager---test `
  --restaurant dSkcrwEiuzd81VwbS0d8B4ZItnn1 `
  --verify
```

Skrypt sprawdza stare pola dostępu w pracownikach tej restauracji oraz jej
`pairing_codes`, wypisując wyłącznie liczby i rodzaje zmian. W środowisku z
kilkoma restauracjami polecenie trzeba wykonać osobno dla każdego trwałego
`restaurantId`; wynik jednej restauracji nie jest dowodem dla pozostałych.

## Utworzenie danych LaSpezii

Po zakończeniu blokad startu:

1. administrator tworzy pustą restaurację LaSpezia i zaproszenie właściciela;
2. właściciel aktywuje własne konto i ustawia hasło;
3. właściciel importuje wyłącznie przygotowaną kopię towarów i ustawień
   Zamawiarki;
4. konta, uprawnienia, urządzenia, sekrety i konfiguracja nowych modułów są
   przygotowywane osobno;
5. pracownicy, profile, modele, okresy i grafiki są tworzone dla LaSpezii od
   początku.

Import towarów nie jest sposobem konfiguracji właściciela ani nowych modułów.
Nie wolno kopiować fikcyjnych danych testowej restauracji do LaSpezii.

## Blokady startu

Poniższe warunki muszą być spełnione przed wprowadzeniem danych LaSpezii:

- osobny projekt testowy i bezpieczne aliasy/skrypty chroniące oba projekty
  produkcyjne;
- zaufana rola administratora aplikacji poza profilami pracowników — wdrożona
  do testu, nadal wymaga końcowego testu na jawnej witrynie;
- tworzenie niezależnego `restaurantId` i zaproszenie właściciela bez znajomości
  jego hasła — potwierdzone na Testowej Restauracji A;
- serwerowa blokada restauracji w regułach, Functions, aktywacji i push —
  wdrożona częściowo sprawdzona, aktualny powrót po odblokowaniu pozostaje do
  testu po następnym wdrożeniu;
- bezpieczna kolizja blokady z restore/recovery — potwierdzona w Emulatorze;
- test izolacji dwóch restauracji i zmiany restauracji w jednej sesji;
- testy ryzyka pustych danych, spóźnionych watcherów, masowych operacji i
  równoległych zapisów;
- potwierdzone `--verify` A4 oraz wykonanie cleanup, jeśli będzie potrzebny;
- odtworzenie konfiguracji IAM, sekretów, Scheduler, Eventarc, VAPID i indeksów
  w nowym projekcie testowym;
- pełny test nowego właściciela, pracownika, Grafiku, Zamawiarki, backupu i
  blokady restauracji na nowym projekcie testowym.

## Usprawnienia możliwe później

Nie blokują pierwszej restauracji, o ile powyższe warunki są spełnione:

- płatności, faktury i abonamenty;
- wielu właścicieli jednej restauracji;
- przenoszenie własności między kontami;
- rozbudowany panel wsparcia i podgląd danych biznesowych przez administratora;
- automatyczny provisioning wszystkich usług chmurowych;
- rozbudowany dziennik operacji administratora i alerty bezpieczeństwa;
- osobne uprawnienie tylko do profili zatrudnienia, jeśli zmieni się decyzja
  produktowa dotycząca managera Grafiku.

## Etapy implementacji i warunki zakończenia

## Zakres przyszłego wdrożenia testowego

Wdrożenie wymaga:

- końcowego `firestore.rules`; nie powstał nowy indeks złożony;
- Hostingu z panelem administratora i ekranem aktywacji właściciela;
- nowych Functions:
  `getPlatformAdminContext`, `listPlatformRestaurants`,
  `createPlatformRestaurant`, `resendRestaurantOwnerInvitation`,
  `getRestaurantOwnerInvitation`, `acceptRestaurantOwnerInvitation` oraz
  `setPlatformRestaurantStatus`;
- zaktualizowanych Functions:
  `createRestaurantBackup`, `previewRestaurantBackup`,
  `restoreRestaurantBackup`, `recoverRestaurantBackup`,
  `getActiveRestaurantBackupOperation`, `getRestaurantBackupOperation`,
  `saveEmployeeAvailability` i `deliverNotificationEvent`.

`getRestaurantBackupOperation` trzeba nadal wdrażać osobną, sprawdzoną
ścieżką, aby zachować runtime `gm-backup-runtime` i build
`gm-functions-build`. Nie należy wykonywać zbiorczego deploy wszystkich
Functions przez Firebase CLI. Pozostałe funkcje sprzątające nie wymagają
zmiany logiki w tym etapie i nie wolno ich blokować statusem restauracji.

Nie dochodzą nowe sekrety. `deliverNotificationEvent` nadal wymaga istniejących
sekretów VAPID, triggera Eventarc i uprawnień jego obecnego konta runtime.
Konfiguracja Auth musi mieć włączone logowanie e-mail/hasło oraz autoryzowaną
domenę Hostingu, z której właściciel otwiera zaproszenie.

Pierwszego administratora przygotowuje się dopiero po utworzeniu jego konta
Firebase Auth. Skrypt domyślnie wykonuje tylko dry-run i wymaga jawnego projektu
oraz UID:

```powershell
npm.cmd run platform-admin -- --project <PROJECT_ID> --uid <AUTH_UID>
npm.cmd run platform-admin -- --project <PROJECT_ID> --uid <AUTH_UID> --apply --confirm-project <PROJECT_ID> --allow-protected-project
```

Druga komenda jest zapisem administracyjnym i przed przyszłym uruchomieniem
musi zostać poprzedzona kontrolą dry-run. Skrypt nie zapisuje e-maila ani UID
w kodzie i nie tworzy kluczy kont usługowych.

Bezpieczna kolejność przyszłego wdrożenia:

1. zapisać odczytowo bieżące konfiguracje Functions, runtime/build, IAM,
   Eventarc, Scheduler i sekrety;
2. wdrożyć końcowe reguły Firestore; przy braku znacznika blokady są zgodne
   z dotychczasowymi aktywnymi restauracjami i klientem;
3. wdrożyć nowe i zmienione Functions, z wyjątkiem pilotowanej funkcji
   odczytu operacji kopii;
4. wdrożyć aktualny kod `getRestaurantBackupOperation` osobną ścieżką i
   potwierdzić jej oba dedykowane konta;
5. zbudować i wdrożyć Hosting;
6. przygotować pierwszego administratora dopiero po sprawdzeniu jego konta;
7. wykonać test dwóch fikcyjnych restauracji i dopiero potem uznać etap za
   gotowy do dalszych prac.

### Krótki test ręczny dwóch restauracji

1. Z konta administratora utworzyć restauracje A i B oraz osobne zaproszenia
   właścicieli.
2. Przyjąć jedno zaproszenie nowym kontem Auth, a drugie istniejącym kontem.
3. W każdej restauracji utworzyć pracownika i po jednym rozpoznawalnym rekordzie
   Zamawiarki lub Grafiku. Sprawdzić, że żaden właściciel nie widzi danych drugiej
   restauracji także po bezpośrednim wejściu pod jej adres.
4. Zablokować restaurację A przy otwartej sesji właściciela i pracownika.
   Obie sesje mają przejść na ekran blokady, nowe zaproszenie nie może zostać
   aktywowane, a restauracja B ma działać bez zmian.
5. Odblokować restaurację A i potwierdzić, że wraca wyłącznie wcześniej ważny
   dostęp; nie tworzy się nowe członkostwo ani urządzenie.
6. Rozpocząć podgląd lub restore kopii w A i potwierdzić, że równoczesna próba
   blokady zwraca czytelny komunikat bez zmiany statusu i bez częściowego zapisu.

Szczegółowe polecenia wdrożenia należy przygotować osobno po przeglądzie
zmian i odczytowym potwierdzeniu bieżących tożsamości chmurowych. Ten etap
lokalny nie zmieniał chmury.

### Etap 1 — minimalny administrator, właściciel i blokada restauracji

Najpierw lokalnie i na Emulatorach wdrażamy zaufanego administratora, niezależne
ID restauracji, zaproszenie właściciela, minimalny panel i serwerową blokadę.

**Warunek zakończenia:** tylko zaufany administrator tworzy restaurację; nowy i
istniejący użytkownik Auth mogą przyjąć właściwe zaproszenie; dwie restauracje
są od siebie odizolowane; blokada odcina stare sesje i aktywacje, ale nie ściga
się z restore/recovery. Podstawowy etap został wdrożony do
`gasteomanager---test`, a Testowa Restauracja A przeszła utworzenie i aktywację
właściciela. Aktualne poprawki startowego stanu, pierwszego towaru, powrotu po
odblokowaniu i wyścigu kont pozostają do ponownego wdrożenia i ręcznego testu.

### Etap 2 — test obecnego projektu testowego

Po przeglądzie zmian wdrażamy aktualny przyrost wyłącznie do jawnej witryny i
usług `gasteomanager---test`, a następnie kończymy test dwóch fikcyjnych
restauracji, właścicieli, pracownika, Grafiku, Zamawiarki, powiadomień oraz
backupu v3.

**Warunek zakończenia:** reguły i Functions odrzucają wszystkie próby dostępu
krzyżowego, aktywna sesja reaguje na blokadę, a pełny cykl danych nie powoduje
zapisu pustego stanu ani zmieszania restauracji.

### Etap 3 — oddzielne środowisko przed rzeczywistą LaSpezią

Dopiero przed rozpoczęciem rzeczywistej pracy i przed wprowadzeniem danych
LaSpezii tworzymy oddzielny projekt rozwoju. Wtedy aktualizujemy aliasy,
skrypty, zabezpieczenia projektów, IAM, sekrety, Scheduler, Eventarc, VAPID i
indeksy.

**Warunek zakończenia:** żaden testowy deploy, cleanup ani backfill nie może
trafić do starej produkcji ani do projektu promowanego do obsługi nowej
aplikacji; wszystkie polecenia wymagają jawnego projektu.

### Etap 4 — przygotowanie LaSpezii

Administrator tworzy pustą restaurację i zaproszenie właściciela. Właściciel
aktywuje własne konto, a następnie importuje wyłącznie przygotowane towary i
ustawienia Zamawiarki. Pracownicy i dane Grafiku powstają od początku.

**Warunek zakończenia:** właściciel i pracownik przechodzą pełny przepływ,
blokada i odblokowanie działają, backup/recovery są sprawdzone, A4 jest
zweryfikowane, a import towarów nie dotyka dostępu ani innych modułów.

## Braki wymagające późniejszego odczytu chmury

W tym audycie nie wykonywano odczytów projektu Firebase. Przed startem trzeba
odczytowo potwierdzić:

- czy cleanup A4 usunął stare pola `employee.pin` i dokumenty `pairing_codes`;
- rzeczywiste konta runtime/build wszystkich Functions, nie tylko pilota;
- Scheduler, Eventarc, sekrety, indeksy, VAPID i retencję;
- brak aktywnej lub wymagającej recovery operacji backupu;
- konfigurację Auth i autoryzowane domeny nowego projektu testowego;
- role IAM potrzebne do wdrożeń bez przywracania szerokiej roli Editor.

Żadnego z tych punktów nie należy oznaczać jako potwierdzonego wyłącznie na
podstawie lokalnego kodu.
