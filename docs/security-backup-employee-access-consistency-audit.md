# Spójność pracowników i dostępu podczas przywracania kopii

## Docelowe zachowanie formatu v3 — 13 listopada 2026 r.

Ta sekcja zastępuje wcześniejsze ustalenie o zachowywaniu bieżącego przypisania
profilu. Pełna kopia w formacie v3 zapisuje i odtwarza jako jeden spójny zestaw:

- pełne dane pracowników objęte kopią, bez pól logowania i urządzeń;
- pełne definicje profili uprawnień;
- `permissionProfileId` każdego pracownika, również jego świadomy brak.

Plik zawierający pracowników musi zawierać także moduł profili. Każde niepuste
przypisanie musi wskazywać profil z tego samego pliku. Format v2 jest świadomie
odrzucany przed utworzeniem operacji i przed zmianą danych. Nie ma migracji
wcześniejszych, testowych kopii.

Przywracanie zastępuje obecnych pracowników i profile stanem z kopii. Działa
również w pustej restauracji. Zagnieżdżone mapy uprawnień są zastępowane, a nie
łączone z obecnym profilem. Podgląd pokazuje profile jako zwykły, automatycznie
przywracany moduł. Częściowy import samych towarów i ustawień Zamawiarki nie
zawiera obu modułów pracowniczych i dlatego nie dotyka pracowników ani dostępu.

Dostęp pozostaje oddzielony od danych. Restore zawierający pracowników trwale
blokuje wszystkie członkostwa pracowników, usuwa ich sesje urządzeń,
subskrypcje push oraz zaproszenia. Nie usuwa kont Firebase Authentication ani
haseł i nie obejmuje właściciela. Rollback odtwarza dane pracowników, profile
i przypisania, ale po trwałym punkcie resetu nie reaktywuje starego dostępu.

Po sprawdzeniu odtworzonego przypisania właściciel może wysłać nowe zaproszenie
do istniejącego konta Auth. Atomowa operacja uzgadnia zablokowane członkostwo z
profilem zapisanym przy pracowniku; stare członkostwo nie może zmienić
pracownika. Samo odblokowanie nie przywraca starej sesji — dostęp zaczyna działać
dopiero po przyjęciu nowego zaproszenia na nowym urządzeniu lub nowej instalacji.

### Dowody lokalne

- walidacja formatu sprawdza parę modułów, referencje profili, `null` i odrzuca
  v2 przed zapisem;
- Emulator backendu na rzeczywistym Node `v22.23.5`: 28/28 testów;
- test pełnego restore do pustej restauracji oraz zastąpienia innych profili;
- test pracownika bez przypisania;
- test przerwania po zapisaniu profili i pełnego rollbacku ich definicji oraz
  przypisań;
- test trwałego resetu dostępu, ochrony właściciela i częściowego importu
  Zamawiarki bez resetu;
- reguły Firestore i powiadomień: 105/105, w tym odmowa starej sesji oraz nowa
  aktywacja istniejącego konta dopiero po zaproszeniu z odtworzonym profilem;
- wymagane indeksy grup kolekcji `deviceSessions.restaurantId` i
  `notificationSubscriptions.restaurantId` są zadeklarowane i sprawdzane
  osobnym testem. Zmiana formatu v3 nie wymaga nowego indeksu.

### Potwierdzony test ręczny formatu v3 — 14 listopada 2026 r.

Użytkownik wykonał test na projekcie testowym po wdrożeniu aktualnej wersji:

- świeża pełna kopia zawierała 835 rekordów, a podgląd pokazał brak zmian;
- po celowej zmianie nazwy profilu uprawnień i przypisania profilu Marzeny
  podgląd wskazał dokładnie dwa zmieniane rekordy;
- przywracanie zakończyło się sukcesem;
- pierwotna nazwa profilu i przypisanie pracownika zostały odtworzone;
- nowe zaproszenie oraz aktywacja istniejącego konta Firebase Auth zadziałały;
- Marzena odzyskała dostęp wynikający z pierwotnego, odtworzonego profilu.

Test potwierdza pełny przepływ kopii v3 dla profilu, przypisania i ponownej
aktywacji. Nie jest dowodem wykonania wszystkich scenariuszy awaryjnych w
chmurze; rollback i recovery po sztucznie przerwanych fazach pozostają
potwierdzone testami Emulatorów.

### Wdrożenie testowe

Na czas przejścia trzeba wstrzymać przywracanie kopii zawierających pracowników.
Kolejność:

1. zweryfikować gotowość istniejących indeksów resetu dostępu i, jeżeli nie są
   jeszcze gotowe, wdrożyć `firestore.indexes.json` oraz zaczekać na stan
   `READY`;
2. wdrożyć tylko `createRestaurantBackup`, `previewRestaurantBackup`,
   `restoreRestaurantBackup` i `recoverRestaurantBackup` z aktualnego katalogu
   `functions`;
3. wdrożyć `firestore.rules`;
4. zbudować i wdrożyć Hosting;
5. utworzyć świeżą kopię v3 i wykonać pełny test restore, recovery oraz nowego
   zaproszenia.

`getRestaurantBackupOperation` nie wymaga zmiany kodu w tym etapie i nie powinno
być objęte zbiorczym wdrożeniem Firebase CLI. Pozostaje na dedykowanych kontach
`gm-backup-runtime` i `gm-functions-build`.

> Dalsze sekcje zachowują historię wcześniejszych ustaleń. Opisy zachowywania
> bieżącego profilu pracownika są historyczne i nie opisują formatu v3.

Data audytu: 8 listopada 2026 r.
Zakres: obecny kod lokalny, reguły Firestore i testy Emulatorów
`demo-gastromanager`. Bez zapisów w zdalnym Firebase.

## Stan po lokalnej implementacji — 9 listopada 2026 r.

Poniższe zachowanie jest zaimplementowane lokalnie, ale nie zostało jeszcze
wdrożone do żadnego projektu Firebase:

- przywracanie pliku zawierającego moduł pracowników wymaga osobnego, jawnego
  potwierdzenia skutków dla dostępu;
- dane pracowników są odtwarzane dokładnie według trwałych `employeeId`, a
  pracownicy nieobecni w pliku są usuwani razem z projekcją Grafiku;
- bieżący dostęp **wszystkich** pracowników restauracji zostaje unieważniony:
  członkostwa są blokowane, sesje urządzeń i subskrypcje push usuwane, a
  zaproszenia oraz ich indeksy unieważniane;
- konto i hasło Firebase Authentication nie są usuwane. Po przywróceniu
  właściciel wysyła nowe zaproszenie, które może zostać przyjęte także przez
  istniejące konto logowania;
- właściciel nie jest objęty resetem i zachowuje możliwość sprawdzenia oraz
  odzyskania operacji;
- plik bez modułu pracowników, w tym częściowa kopia samych towarów i ustawień
  Zamawiarki, nie zmienia pracowników ani ich dostępu;
- kopia, migawka cofania i rollback nie zawierają ani nie przywracają pól
  dostępu, członkostw, sesji, PIN-ów, urządzeń lub zaproszeń.

Reset ma dwie fazy. Najpierw backend tymczasowo blokuje wszystkich pracowników
i sprawdza kompletność tej blokady. Przerwanie w tej fazie jest odwracalne:
odzyskiwanie przywraca wcześniejsze statusy członkostw. Dopiero po potwierdzeniu,
że wszyscy pracownicy są zablokowani, zapisywany jest trwały moment resetu.
Od tego momentu rollback odtwarza dane biznesowe, ale nigdy nie przywraca
ważności starego dostępu. Operacja jest dzielona na partie i może zostać
bezpiecznie wznowiona po przerwaniu.

Reguły blokują aktywację zaproszenia, reaktywację urządzenia i zapis subskrypcji
push w trakcie resetu. Sprawdzanie aktywności subskrypcji w backendzie także
odrzuca wysyłkę podczas resetu. Reguły zwykłego dostępu odrzucają ponadto
pracownika oznaczonego jako archiwalny lub usunięty.

Trwałe testy Emulatorów potwierdzają między innymi: jawne potwierdzenie nowego
klienta, usunięcie pracownika z kopii, odtworzenie tego samego `employeeId` bez
reaktywacji, różne identyfikatory przy tej samej nazwie, izolację restauracji,
zachowanie właściciela, przerwanie przed i po trwałym momencie resetu,
idempotentne odzyskanie, rollback bez przywrócenia dostępu oraz odmowę aktywacji
w czasie resetu. Bieżące uruchomienie: backend kopii 23/23 oraz pełny zestaw
reguł Firestore i powiadomień 105/105. Emulator Functions użył lokalnego
Node.js 24, ponieważ środowisko nie miało dostępnego Node.js 22; zgodność z
deklarowanym Node.js 22 pozostaje do potwierdzenia w środowisku wdrożeniowym.

Pozostała część dokumentu opisuje stan zastany przed implementacją i uzasadnia
przyjętą zmianę. Nie jest opisem obecnego zachowania lokalnego kodu.

## Ustalenie historyczne przed naprawą

Kopia nie zawiera członkostw, profili przypisanych do kont, sesji urządzeń ani
zaproszeń. Samo ich pominięcie nie rozwiązuje jednak wszystkich zależności.
Aktualny restore chroni istniejący dostęp pracownika obecnego zarówno w bazie,
jak i w kopii oraz blokuje usunięcie pracownika mającego członkostwo. Nie
sprząta natomiast starych danych dostępu, gdy kopia odtwarza wcześniej usunięty
`employeeId`.

## Jak jest obecnie

| Przypadek | Employees i projekcja Grafiku | Dostęp i wynik |
| --- | --- | --- |
| Ten sam `employeeId` istnieje obecnie i w kopii | Dane służbowe wracają z kopii. Bieżące `permissionProfileId`, `aktywny`, `archived` i `deletionPending` są zachowane, a `scheduleEmployees` jest odbudowywane z wyniku | Członkostwo, urządzenia i zaproszenia nie są zmieniane. Działająca sesja nadal działa. Nowe logowanie wymaga zatwierdzonej sesji urządzenia |
| Obecny pracownik nie występuje w kopii i ma dowolne członkostwo | Podgląd zgłasza konflikt przed importem. Pracownik i projekcja nie są usuwane | Operacja nie rozpoczyna się, więc aktywny dostęp nie pozostaje przy usuniętym profilu. Import trzeba najpierw świadomie uporządkować |
| Obecny pracownik nie występuje w kopii i nie ma członkostwa | Profil i projekcja są usuwane razem | Bez profilu pracownika reguły odrzucają dostęp. Restore nie sprząta jednak ewentualnych osieroconych zaproszeń lub podkolekcji pod nieistniejącym członkostwem |
| Kopia odtwarza wcześniej usunięty `employeeId` | Powstaje pełny profil i projekcja Grafiku. Pole przypisanego profilu uprawnień nie wraca z kopii | Stare członkostwo, urządzenia, subskrypcje i zaproszenia pozostają. Początkowo reguły odrzucają dostęp, jeśli profil członkostwa nie zgadza się z profilem pracownika. Późniejsze przypisanie zgodnego profilu może jednak ponownie uruchomić stare członkostwo i sesję |
| Dostęp jest obecnie zablokowany albo urządzenie odłączone | Dla istniejącego pracownika restore zachowuje bieżący stan aktywności i archiwizacji oraz odbudowuje zgodną projekcję | Status członkostwa i urządzenia nie jest cofany. Już zalogowana sesja oraz ponowne logowanie bez nowego zatwierdzenia pozostają odrzucone |
| Kopia ma inny status `aktywny` / `archived` | Przy istniejącym członkostwie wygrywa bieżący status. Bez członkostwa stosowany jest status z kopii | Sam status z kopii nie tworzy konta ani członkostwa. Dla odtwarzanego pracownika ze starymi artefaktami pozostaje jednak ryzyko opisane wyżej |
| Imię i nazwisko są takie same, ale `employeeId` jest inny | To dwie różne osoby. Stary identyfikator jest usuwany, a nowy tworzony, o ile stary nie ma członkostwa. Przy członkostwie starego ID import jest blokowany | Nazwa nie łączy kont, członkostw, urządzeń ani historii |

## Co egzekwuje dostęp

Reguły Firestore wymagają jednocześnie:

- aktywnego członkostwa właściwego konta i restauracji;
- istniejącego dokumentu pracownika, w którym `aktywny` nie ma wartości
  `false`;
- zgodnego `employeeId` i `permissionProfileId`;
- aktywnej sesji urządzenia odpowiadającej `auth_time` bieżącego logowania.

Dlatego samo pozostawienie członkostwa po usunięciu profilu nie daje dostępu do
bazy. Odtworzenie profilu może jednak ponownie domknąć te warunki. Funkcja
zapisu dyspozycji sprawdza dodatkowo brak archiwizacji, zgodność profilu i sesję
urządzenia.

Reguły zwykłego dostępu do Firestore nie sprawdzają natomiast pola `archived`.
Emulator potwierdził, że profil z `aktywny: true` i `archived: true` nadal może
czytać dane po spełnieniu pozostałych warunków. Funkcje dyspozycji i
powiadomień odrzucają osobę archiwalną, więc obecne kontrole nie są spójne.
Przyszła korekta dostępu przy restore powinna też uniemożliwić pozostawienie
aktywnego członkostwa przy archiwalnym profilu.

Backend powiadomień ma słabsze powiązanie: wybiera aktywne członkostwo oraz
aktywną projekcję `scheduleEmployees`, ale nie porównuje profilu uprawnień
pracownika z członkostwem. Test potwierdził, że po odtworzeniu pracownika stare
aktywne członkostwo znów spełnia kryteria odbiorcy historii i push, mimo że
reguły Firestore nadal odrzucają mu zwykły odczyt danych. Nie uruchamiano w tym
teście rzeczywistej dostawy push.

## Rollback

Migawka cofania nie zawiera członkostw, profili przypisanych do kont, urządzeń,
zaproszeń ani sekretów. Rollback zachowuje aktualne `permissionProfileId` i
inne wyłączone pola pełnego profilu. Nie cofa też blokady członkostwa ani
odłączenia urządzenia wykonanych po utworzeniu migawki.

Potwierdzony niuans: rollback może odtworzyć wcześniejsze pole `aktywny` z
profilu pracownika. W teście członkostwo pozostało zablokowane, a urządzenie
odłączone, więc dostęp nie wrócił. Mimo to profil pracownika ponownie wyglądał
na aktywny. Normalny interfejs nie pozwala wykonać takiej równoległej zmiany
pracownika podczas blokady restore, ale mechanizm powinien mieć jednoznaczną
zasadę również dla awarii i działań administracyjnych.

## Triggery i opóźnienie

Restore zapisuje `employees` i `scheduleEmployees`, ale nie zmienia członkostw
ani sesji. Nie uruchamia więc triggerów sprzątających po usunięciu lub
zablokowaniu członkostwa i po usunięciu urządzenia.

Jeżeli przyszła poprawka najpierw zablokuje członkostwo albo odłączy urządzenie,
odmowa dostępu będzie natychmiastowa. Asynchroniczny trigger może później
usunąć subskrypcje. Opóźnienie triggera nie powinno przywrócić dostępu, ponieważ
wysyłka ponownie sprawdza bieżące członkostwo i sesję. Ten przyszły przepływ nie
został jeszcze zaimplementowany ani przetestowany jako całość.

## Potwierdzone testy Emulatorów

Testy używają trwałych `employeeId`, a nie nazw. Potwierdzono:

- zachowanie bieżącego profilu, statusu, członkostwa i urządzenia dla tego
  samego pracownika;
- działanie już zatwierdzonej sesji oraz odmowę nowego `auth_time` bez nowej
  sesji urządzenia;
- zachowanie blokady członkostwa, odłączenia urządzenia i nieaktywności;
- konflikt przed importem, gdy kopia miałaby usunąć pracownika z członkostwem;
- brak częściowego dodania innego pracownika po takim konflikcie;
- oddzielne traktowanie dwóch identycznych nazw z różnymi `employeeId`;
- odtworzenie profilu i projekcji przy pozostawieniu starego członkostwa,
  urządzenia, subskrypcji i zaproszenia;
- możliwość ponownego uzyskania dostępu przez starą sesję po późniejszym
  dopasowaniu profilu uprawnień;
- możliwość bezpośredniego odczytu Firestore przy `aktywny: true` i
  `archived: true`, jeśli pozostałe warunki starego dostępu znów są spełnione;
- wybór takiego odtworzonego pracownika przez logikę odbiorców powiadomień;
- zachowanie blokady członkostwa i urządzenia przez rollback, ale także powrót
  wcześniejszego pola `aktywny` profilu.

Pełny test `test:backup-emulator` przechodzi. Nie wykonywano zdalnego restore,
rzeczywistego triggera push ani testu na wdrożonym środowisku.

## Najmniejsza potrzebna poprawka

1. Podgląd powinien budować plan wpływu na dostęp według `employeeId` i zawsze
   pokazywać go właścicielowi.
2. Dla tego samego istniejącego pracownika należy nadal zachowywać bieżące
   członkostwo, profil, blokadę i urządzenia.
3. Przed usunięciem pracownika przez import trzeba najpierw trwale zablokować
   dostęp, usunąć zaproszenia i odłączyć urządzenia. Konto Firebase Auth może
   pozostać. Operacja musi być idempotentnym etapem istniejącego restore.
4. Przed odtworzeniem nieobecnego pracownika trzeba usunąć lub unieważnić
   wszystkie stare członkostwa, urządzenia, subskrypcje, zaproszenia i sloty
   wskazujące ten `employeeId`. Odtworzony profil nie otrzymuje dostępu;
   manager nadaje go później świadomie aktualnym zaproszeniem.
5. Rollback może odtwarzać dane służbowe i projekcję, ale nie może odtwarzać
   usuniętego dostępu ani cofać późniejszej blokady. Gdy import usunął
   pracownika, rollback może przywrócić jego profil bez członkostwa i urządzeń.
6. Właściciel jest poza planem pracowniczym: restore nie może zmieniać ani
   usuwać członkostwa `role: owner`.

Nie jest potrzebna nowa publiczna Function. Zmiana powinna wejść do istniejącej
rodziny Functions backupu, z trwałym postępem i odzyskiwaniem tak jak obecne
partie restore. Samo dopisanie operacji po stronie klienta nie jest bezpieczne.

## Co pokazać przed przywróceniem

Poza liczbą dodawanych, zmienianych i usuwanych rekordów podsumowanie powinno
pokazać osobno:

- ilu istniejących pracowników zachowa bieżący dostęp;
- ilu pracowników zostanie usuniętych wraz z dostępem do restauracji;
- ilu pracowników zostanie odtworzonych bez dostępu;
- czy wykryto stare członkostwa, urządzenia lub zaproszenia wymagające
  unieważnienia;
- że konto Firebase Auth nie jest usuwane;
- że obecne blokady nie zostaną cofnięte;
- że właściciel zachowuje dostęp i możliwość odzyskania operacji.

Pomoc powinna wyjaśniać, że kopia odtwarza profil pracownika i dane Grafiku,
ale nie przywraca dostępu do konta. Odtworzony pracownik otrzymuje nowe
zaproszenie dopiero po świadomej decyzji managera.

## Wpływ na wdrożenie A4

A4 nie zmieniło wykonywanego kodu Functions. Filtrowanie pól dostępu w backup,
restore i rollback istniało już w kodzie wdrożonym w etapie A3; w A4 dodano
testy tej gwarancji, klient, reguły i lokalny skrypt Admin SDK. Dlatego dla
środowiska testowego z wdrożonym A3 A4 wymaga Hostingu, `firestore.rules`, a
następnie dry-run / apply / verify skryptu. Nie wymaga wdrożenia Functions i
nie narusza dedykowanych kont runtime/build `getRestaurantBackupOperation`.

Jeżeli nowe środowisko nie ma jeszcze aktualnych Functions A3, trzeba wdrożyć
je zgodnie z osobną procedurą A3. Nie jest to dodatkowy wymóg wynikający z A4.

## Weryfikacja odzyskiwania i kolejności wdrożenia

Celowany test Emulatorów potwierdza zachowanie po nagłym przerwaniu fazy
przygotowania resetu dostępu:

- aktywna blokada operacji odrzuca wykonywaną przez aplikację zmianę
  członkostwa oraz usunięcie sesji urządzenia;
- odzyskiwanie przywraca poprzedni status tylko tym członkostwom, które nadal
  mają znacznik tej konkretnej operacji;
- nowsza blokada zapisana przez zaufaną interwencję, która jawnie przejęła
  dokument i usunęła znacznik przygotowania, pozostaje zablokowana;
- urządzenie odłączone przez taką interwencję nie jest odtwarzane przez
  odzyskiwanie.

Zestaw `test:backup-emulator` został uruchomiony przez rzeczywisty proces
Functions Emulatora na Node `v22.23.4`. Emulator zgłosił
`Using node@22 from host`, a wersję samego procesu Functions potwierdzono
diagnostycznym odczytem `process.version`. Wynik: 24/24 testy zaliczone.
Zestaw czeka teraz na rejestrację callable przed pierwszym wywołaniem, aby
zimny start Emulatora nie dawał fałszywego `functions/not-found`.

Celowany test reguł potwierdził też, że aktywacja zaproszenia urządzenia jest
odrzucana podczas resetu dostępu, a nowe zaproszenie może zostać przyjęte po
bezpiecznym zakończeniu operacji.

Bezpieczna kolejność wdrożenia to:

1. nowe Functions;
2. nowe reguły Firestore;
3. nowy Hosting.

Po pierwszym kroku stary klient nie wysyła jawnego potwierdzenia resetu
dostępu, więc nowy backend odrzuca operację przed założeniem blokady i przed
jakimkolwiek zapisem. Po drugim kroku reguły blokują aktywację zaproszenia,
zmiany członkostwa, urządzeń i subskrypcji na czas resetu. Dopiero wtedy nowy
klient może bezpiecznie udostępnić wymagane potwierdzenie.

Od rozpoczęcia wdrożenia Functions do zakończenia wdrożenia reguł należy
wstrzymać przywracanie kopii zawierających pracowników. Stary interfejs sam
nie rozpocznie takiej operacji, ale stare reguły nie potrafią jeszcze zamknąć
wyścigu aktywacji, gdyby ktoś wywołał nowy backend bezpośrednio i przekazał
jawne potwierdzenie. Tworzenie kopii i podgląd pliku nie uruchamiają resetu.

## Awaria testowego restore po wdrożeniu resetu dostępu

Odczyt metadanych operacji `yck3VmUo3OLk0Whn008Y` w projekcie testowym
potwierdził konkretną przyczynę awarii. Reset dostępu wykonuje zapytanie grupy
kolekcji `notificationSubscriptions` po polu `restaurantId`. Wdrożona
konfiguracja nie miała indeksu `COLLECTION_GROUP_ASC` dla tego pola. Firestore
zwrócił kod `9 FAILED_PRECONDITION`.

Odczyt rzeczywistej konfiguracji indeksów wykazał też brak analogicznego
indeksu `deviceSessions.restaurantId`. Oba zapytania są uruchamiane razem;
naprawa deklaruje więc jawne indeksy grup kolekcji dla obu pól, aby po
usunięciu pierwszej przeszkody odzyskiwanie nie zatrzymało się na drugiej.

Ten sam brak indeksu zatrzymał automatyczne cofanie i późniejsze ręczne
odzyskiwanie. Stan odczytany bez modyfikowania danych:

- operacja i blokada: `rollback_failed`;
- reset dostępu: rozpoczęty, status `running`;
- 821 dokumentów stanu sprzed operacji jest zachowanych;
- postęp rollbacku: 0, weryfikacja rollbacku: 0;
- lease odzyskiwania jest zwolniony, więc operację można ponowić;
- pierwotny błąd oraz błąd rollbacku mają ten sam kod i przyczynę.

Lokalna poprawka dodaje brakujący indeks do `firestore.indexes.json`. Nie
tworzy nowej operacji i nie zmienia identyfikatora istniejącej. Po utworzeniu
indeksu obecne odzyskiwanie może ponownie przejąć operację, idempotentnie
dokończyć reset dostępu, cofnąć dane z zachowanych `beforeDocuments`,
zweryfikować wynik i dopiero wtedy usunąć blokadę.

Regresja Emulatora symuluje dwa kolejne błędy braku indeksu: podczas restore
i podczas automatycznego rollbacku. Następnie nowa instancja backendu odzyskuje
ten sam identyfikator operacji. Testy backendu na Node 22: 25/25 zaliczone.
Oddzielny test konfiguracji sprawdza wymagane indeksy obu zapytań resetu
dostępu.

Logowanie restore i recovery zawiera teraz wyłącznie identyfikator operacji,
kod błędu, etap operacji i etap resetu dostępu. Nie zapisuje treści kopii,
danych pracowników, tokenów ani pełnego komunikatu mogącego zawierać dane
rekordu.
