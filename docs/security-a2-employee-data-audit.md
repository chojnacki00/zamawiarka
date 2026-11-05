# A2 — audyt danych pracowników używanych przez Grafik

Data: 30.10.2026

Gałąź implementacji: `fix/security-schedule-employee-data`

Zakres tego etapu jest wyłącznie diagnostyczny. Nie zmieniono modelu danych,
reguł, funkcji aplikacji ani danych Firebase. Testy zapisu wykonano tylko na
Emulatorach `demo-gastromanager`.

## Wniosek

Luka A2 jest potwierdzona. Konto z `can_manage_schedule` pobiera obecnie cały
dokument każdego pracownika z `users/{restaurantId}/employees`, chociaż do
Grafiku potrzebuje tylko nazwy, statusu, stanowisk i kompetencji, grupy,
profilu zatrudnienia, wymiaru pracy oraz ustawień dotyczących Grafiku.

Pełny dokument może zawierać między innymi telefon, e-mail, dane
wynagrodzenia, stawkę przypisaną do stanowiska, profil uprawnień i stary PIN.
Firestore nie potrafi ukryć pojedynczych pól dokumentu. Jeżeli reguła pozwala
odczytać dokument, klient otrzymuje wszystkie jego pola. Usunięcie pól dopiero
po pobraniu nie jest zabezpieczeniem.

Zwykły pracownik nie uruchamia przy starcie globalnego listenera listy
pracowników. Może jednak bezpośrednio odczytać swój pełny dokument. Manager
grafiku może bezpośrednio odczytać pełne dokumenty całego zespołu. Manager
zespołu i właściciel mają taki dostęp zgodnie ze swoim zakresem obowiązków.

Istniejące kopie danych w grafiku są w większości prawidłowo ograniczone:
zamrożone dane generatora oraz publiczny kalendarz nie zawierają telefonu,
e-maila, wynagrodzenia ani PIN-u. Główna luka leży w źródłowym dokumencie
pracownika i wspólnym store, a nie w opublikowanym grafiku.

## Rzeczywiste role i dostęp

| Rola | Pełny `employees` | Grafik roboczy i generator | Opublikowany grafik | Dyspozycje |
|---|---|---|---|---|
| Zwykły pracownik | tylko własny pełny dokument | brak | pełna opublikowana obsada, jeśli ma `can_view_schedule` | tylko własne wpisy; zapis przez zaufaną funkcję |
| `can_manage_schedule`, bez `can_manage_employees` | **pełna kolekcja i wszystkie pola** | pełny dostęp | pełny dostęp | wszystkie wpisy |
| `can_manage_employees`, bez `can_manage_schedule` | pełna kolekcja | brak prywatnych grafików | tylko jeśli osobno ma dostęp do Grafiku | brak cudzych wpisów bez uprawnienia Grafiku |
| Właściciel | pełna kolekcja | pełny dostęp | pełny dostęp | pełny dostęp |

Uprawnienia są sprawdzane według bieżącego członkostwa i bieżącego profilu w
Firestore. Nie są brane wyłącznie ze starego tokena Firebase Auth.

## Co zawiera bieżący dokument pracownika

Store normalizuje i przechowuje co najmniej:

- `imie`, `nazwisko`, `telefon`, `email`;
- `aktywny`, `archived` i pola cyklu usunięcia;
- `positionAssignments`, w tym `positionId`, `competencyStars` oraz
  `hourlyRateOverride`;
- `employeeGroupIds`;
- `employmentProfileId` i `employmentPercentage`;
- `compensation`;
- `permissionProfileId`;
- legacy `pin`.

Dokument może też zawierać starsze pola zgodności. Reguły odczytu nie mają
listy dozwolonych pól, więc również takie pola są przesyłane do przeglądarki.
Normalizer może je później pominąć, ale nie cofa to wcześniejszego odczytu.

## Mapa odczytów i kopii

| Miejsce danych | Rzeczywisty dostęp i pobierane pola | Problem | Najmniejsza poprawka |
|---|---|---|---|
| `users/{rid}/employees` | własny dokument albo pełna kolekcja dla managera Grafiku/zespołu; wszystkie pola dokumentu | dane kadrowe, wynagrodzenie i legacy PIN trafiają do klienta Grafiku | pozostawić pełny dokument tylko dla zespołu/właściciela; dodać bezpieczną projekcję dla Grafiku |
| `employeesStore` | `onSnapshot` całej kolekcji; po normalizacji nadal przechowuje telefon, e-mail, PIN, wynagrodzenie i profil uprawnień | listener pozostaje globalny po wyjściu z części widoków; po błędzie uprawnień nie czyści wcześniejszej listy | osobny store projekcji Grafiku; przy utracie prawa odpiąć listener i wyczyścić stan niezależnie od aktywnego widoku |
| tworzenie grafiku | pobiera pełne `employees`, profile zatrudnienia, stanowiska, ustawienia, dyspozycje i zapotrzebowanie | pełne dokumenty są pobrane, zanim powstanie bezpieczna kopia | budować kontekst z projekcji Grafiku |
| `grafik_aktualizacje` — kontekst generatora | imię, nazwisko, aktywność, stanowisko i gwiazdki, profil i wymiar, indywidualne ustawienia Grafiku, obliczone reguły | brak prywatnych pól; dane reguł zatrudnienia są potrzebne solverowi | zachować format; nie dodawać pól prywatnych |
| `grafik_dni` | identyfikator i nazwa pracownika, stanowisko, godziny, źródło przydziału, decyzje i ostrzeżenia | brak danych kadrowych; ostrzeżenia są dostępne tylko managerowi Grafiku | zachować obecne ograniczenie |
| cofnięcie generatora w `grafik_aktualizacje` | poprzednie automatyczne przydziały i ich dane zmian | brak pełnych dokumentów pracowników | zachować obecny zakres |
| publikacja: `grafiki_opublikowane*` | nagłówek oraz zmiany: ID i nazwa pracownika, stanowisko, rzeczywiste godziny, typ i dane podziału | każdy pracownik z `can_view_schedule` może odczytać pełną opublikowaną obsadę; jest to potrzebne funkcji „Pełna obsada dnia” | pozostawić jawny, zamknięty format publiczny; nadal testować listę dozwolonych pól |
| kalendarz pracownika | zwykły pracownik czyta publiczne dni i tylko własną dyspozycję; manager dodatkowo uruchamia pełny `employeesStore` | manager kalendarza pobiera dane prywatne wyłącznie po to, by wybrać osobę | selektor zasilać projekcją Grafiku |
| dyspozycje | zwykły pracownik pobiera własne wpisy; manager Grafiku wszystkie; notatki i warstwy managera pozostają prywatne dla tych ról | prawidłowy zakres samych wpisów; pełna lista pracowników managera nadal pochodzi z `employees` | backend i widok managera mają korzystać z projekcji Grafiku |
| `grafik_okresy_dyspozycji` i `dyspozycje_dni` | każdy aktywny członek może czytać całe dokumenty; dni mogą zawierać `demandModelSnapshot` | zwykły pracownik może bezpośrednio odczytać wewnętrzne zapotrzebowanie, choć klient nie pobiera go jako listy zespołu | w osobnym, małym rozszerzeniu A2 wystawić pracownikowi tylko status, zakres, termin i blokady; prywatne zapotrzebowanie zostawić managerowi/backendowi |
| PDF grafiku | przy otwarciu eksportu pobiera pełny `employeesStore`; z bieżących dokumentów wykorzystuje grupy i status usunięcia, a resztę bierze z kontekstu grafiku | niepotrzebny odczyt danych prywatnych | grupy i status brać z projekcji Grafiku; resztę pozostawić z zamrożonych danych |
| backend kontroli obsady | Admin SDK czyta pełną kolekcję pracowników; potrzebuje aktywności, stanowisk i kompetencji oraz danych bieżącego członkostwa | nie ujawnia listy klientowi, ale wewnętrznie ma nadmiarowe źródło | po utworzeniu projekcji czytać ją do obliczeń; autoryzację nadal sprawdzać na członkostwie, sesji i aktualnym profilu |
| backend powiadomień | czyta dokumenty pracowników, aby sprawdzić aktualność odbiorcy; klient nie otrzymuje tych dokumentów | nadmiarowy odczyt backendowy, nie bezpośredni wyciek klienta | status odbiorcy czytać z projekcji albo członkostwa |
| backup/restore/rollback | owner-only callable; eksport pracownika zachowuje dane biznesowe, ale usuwa pola dostępu, m.in. PIN i `permissionProfileId`; rollback zachowuje wyłączone pola bieżącego środowiska | po podziale trzeba utrzymać spójność pełnego dokumentu i projekcji | dodać projekcję jako pochodną danych pracownika; restore ma ją odbudować i zweryfikować, nie importować sekretów |
| członkostwo, sesje, zaproszenia | osobne ścieżki `restaurants/...`; dostęp według właściciela, własnego konta i managera zespołu | nie powinny trafić do projekcji Grafiku ani backupu danych biznesowych | pozostawić osobno; nie duplikować tokenów, sesji ani danych urządzeń |

## Inicjalne pobieranie danych zwykłego pracownika

Poniższa mapa dotyczy bieżącego procesu Firebase Auth z zatwierdzoną instalacją.
Stara ścieżka PIN jest opisana osobno.

### 1. Przed zalogowaniem

- uruchamia się Firebase Auth i Service Worker;
- nie jest uruchamiany listener zespołu ani Grafiku;
- publiczna aktywacja może odczytać wyłącznie wskazane tokenem zaproszenie;
- nie ma danych do czyszczenia w store’ach biznesowych.

### 2. Przywrócenie sesji Firebase przed odblokowaniem lokalnym PIN-em

Klient odczytuje własne `accounts/{uid}`, własne członkostwa przez zapytanie
`collectionGroup('members')`, wybrane własne członkostwo i dokładną sesję
`deviceSessions/{auth_time}`. Nie pobiera wtedy całej listy pracowników,
profili zatrudnienia, cudzych dyspozycji ani danych generatora.

Odczyty korzystają z domyślnego zachowania SDK: lokalny cache może dostarczyć
pierwszy stan, a serwer potwierdza bieżący dostęp. W projekcie testowym i w
Emulatorach skonfigurowano cache pamięciowy.

### 3. Odblokowanie i pozostanie na ekranie głównym

Po poprawnym PIN-ie klient odczytuje i obserwuje:

- restaurację;
- własne członkostwo i własną sesję urządzenia;
- własny **pełny** dokument pracownika;
- własny profil uprawnień;
- własną historię powiadomień i stan subskrypcji bieżącej instalacji.

Pełny własny dokument trafia do `accountSessionStore` i zgodnościowego
`employeeAuthStore`. Lista całego zespołu nie jest pobierana. Dane Zamawiarki
lub Rentowności są inicjalizowane tylko wtedy, gdy profil ma odpowiednie
uprawnienia; sam dostęp do Grafiku ich nie uruchamia.

### 4. Dostępne moduły

- Ekran główny, Pomoc i Check lista nie pobierają listy pracowników.
- Wejście do menu Grafik nie pobiera pełnej listy.
- Kalendarz zmian pobiera nagłówki i publiczne dni. Zwykły pracownik dostaje
  opublikowane nazwiska, stanowiska i godziny całej obsady dnia, ale nie
  prywatne profile ani cudze dyspozycje.
- Własny kalendarz dyspozycji uruchamia listener okresów i zapytania własnych
  wpisów. Nie uruchamia `employeesStore`, stanowisk ani modeli. Reguły pozwalają
  jednak bezpośrednio odczytać pełne dokumenty okresów i dni zapotrzebowania.
- Widoki tworzenia, generatora, edycji grafiku, modeli i ustawień są
  niedostępne bez `can_manage_schedule`.
- Widok zespołu jest niedostępny bez `can_manage_employees`.

### 5. Wyjście, blokada, wylogowanie i zmiana użytkownika

Samo wyjście z części widoków zatrzymuje ich lokalne listenery, ale store’y
globalne nie zawsze są czyszczone. Lokalna blokada PIN, pełne wylogowanie,
zmiana restauracji i reakcja na usunięcie urządzenia uruchamiają centralne
czyszczenie store’ów zespołu i Grafiku.

W testowym projekcie cache Firestore jest pamięciowy, więc odświeżenie strony
usuwa jego zawartość. Konfiguracja produkcyjna używa trwałego cache IndexedDB.
Już pobranych danych nie można zdalnie „cofnąć” z nieufnego urządzenia. Po
odebraniu uprawnienia reguły chronią następne odczyty serwerowe, ale wcześniej
autoryzowane dane mogą pozostać w cache lub kopii wykonanej przez użytkownika.
Najważniejszym zabezpieczeniem A2 jest więc niedostarczanie danych prywatnych
managerowi Grafiku od początku.

### Stara ścieżka PIN

`employeeAuthStore.initSession()` nadal zawiera zgodnościową próbę odczytu
pełnego dokumentu pracownika na podstawie `gm_emp_id` i `gm_rest_id` przed
logowaniem starym PIN-em. Obecne reguły wymagają Firebase Auth i aktywnego
członkostwa, więc sam lokalny identyfikator nie nadaje dostępu. Ta ścieżka oraz
jawny legacy PIN należą do A4; A2 nie może ich naprawiać przez obejście reguł.

## Odebranie uprawnienia podczas aktywnej sesji

### Potwierdzone w Emulatorach

- Zmiana profilu działa w tej samej sesji i bez odświeżania tokena.
- Po usunięciu `can_manage_schedule` następne odczyty pełnej listy
  `employees`, modeli i cudzych dyspozycji otrzymują `permission-denied`.
- Własna dyspozycja i opublikowany grafik pozostają dostępne zgodnie z
  `can_view_schedule`.
- Kolejny zapis po odebraniu `can_manage_employees` jest odrzucany, mimo że
  klient zachowuje starą sesję Auth.
- Widok dyspozycji odpina managerskie listenery, przełącza się na własne dane i
  czyści pracowników, stanowiska oraz modele.
- Centralna blokada PIN i wylogowanie czyszczą store’y danych wrażliwych.

### Luka klienta potwierdzona odczytem kodu

`employeesStore` po błędzie `permission-denied` kończy listener, ale nie
wykonuje `employees.value = []`. Nie ma też jednego centralnego obserwatora,
który przy każdej zmianie uprawnień usuwa dane wszystkich store’ów zależnych od
odebranego prawa. Widok dyspozycji robi to prawidłowo lokalnie, lecz np.
opublikowany kalendarz może pozostawić wcześniej pobraną listę w globalnym
store.

Ukryta trasa i zniknięcie ikony nie są zabezpieczeniem. Router przekierowuje
po utracie prawa, ale już otwarty formularz może nadal zawierać stare dane.
Jego kolejny zapis powinien zostać odrzucony przez reguły. Po A2 UI musi także
zamknąć formularz i usunąć jego stan, aby nie sugerować, że zapis jest możliwy.

W trybie offline aplikacja nie może dowiedzieć się o zmianie uprawnienia, która
nastąpiła na serwerze. Zapis oczekujący na połączenie zostanie ostatecznie
odrzucony przez reguły, ale wcześniej dostarczone dane mogą być nadal widoczne.
Nie da się technicznie unieważnić kopii, którą uprawniony użytkownik już
zapisał. Można natomiast ograniczyć przyszłe pobieranie i czyścić zwykły stan
aplikacji natychmiast po otrzymaniu zmiany profilu.

## Proponowany podział danych

### 1. Projekcja pracownika dla Grafiku

Nowa kolekcja, np. `users/{restaurantId}/scheduleEmployees/{employeeId}`:

- trwałe `id`/`employeeId`;
- imię, nazwisko i gotowa nazwa wyświetlana;
- status aktywny oraz informacja zgodnościowa potrzebna do pominięcia
  technicznie usuniętego rekordu;
- `positionAssignments` ograniczone do `positionId` i `competencyStars`;
- `employeeGroupIds`;
- `employmentProfileId` i `employmentPercentage`;
- jawnie zatwierdzone indywidualne ustawienia Grafiku;
- wersja schematu i znacznik aktualizacji.

Nie trafiają tam telefon, e-mail, `compensation`, `hourlyRateOverride`, PIN,
profil uprawnień, identyfikatory Auth, urządzenia, sesje ani zaproszenia.

### 2. Dane pracownika dla zespołu

Obecne `employees/{employeeId}` pozostaje dokumentem dla właściciela i osób z
`can_manage_employees`. Zawiera dane kontaktowe, zatrudnienie, wynagrodzenie i
pełne dane formularza. `can_manage_schedule` przestaje dawać do niego odczyt.

W minimalnym A2 własny kontekst pracownika nadal korzysta z dotychczasowego
pełnego dokumentu. Usunięcie tego dostępu wymaga osobnego etapu, ponieważ dane
tożsamości i blokady konta są używane przez aktywację oraz bieżącą sesję.

### 3. Dane dostępu i bezpieczeństwa

`accounts`, `members`, `deviceSessions`, zaproszenia i subskrypcje pozostają
osobno. Profil uprawnień jest ustalany z członkostwa i chronionej definicji
profilu. Legacy PIN pozostaje problemem A4 i nie powinien być kopiowany do
projekcji Grafiku.

Podział nie powinien tworzyć osobnego dokumentu dla każdej zakładki. Trzy
granice odpowiadają rzeczywistym prawom: Grafik, zespół/kadry oraz dostęp.

## Spójność projekcji

Tworzenie, edycja, dezaktywacja i fizyczne usunięcie pracownika powinny
zapisywać pełny dokument, projekcję i — gdy zmienia się profil uprawnień —
członkostwo w jednej operacji. Reguły powinny przez `getAfter()` sprawdzać, że
projekcja zawiera dokładnie dozwolone pola i odpowiada źródłowemu pracownikowi.
Manager Grafiku ma tylko odczyt projekcji i nie może jej samodzielnie fałszować.

Nie trzeba tworzyć nowej Function do podstawowego A2. Atomowy batch klienta i
reguły wystarczą, ponieważ pracownika już edytuje uprawniony manager zespołu.
Nowa Function byłaby potrzebna dopiero wtedy, gdy prywatne dane kadrowe mają w
ogóle nie przechodzić przez Firestore SDK przeglądarki, np. ze względu na
zakaz trwałego cache po późniejszym odebraniu praw managerowi zespołu.

## Wpływ i kolejność wdrożenia

1. Dodać projekcję, reguły jej ścisłej struktury oraz dual-write przy
   tworzeniu/edycji/usuwaniu pracownika. Na tym etapie stare odczyty działają.
2. Dodać kontrolowany, jednorazowy backfill **wyłącznie danych środowiska
   testowego**, z trybem podglądu, weryfikacją liczby rekordów i relacji. Nie
   kopiować danych testowych do produkcji.
3. Przełączyć tworzenie grafiku, generator, kalendarz managera, dyspozycje,
   PDF, profile zatrudnienia i backend kontroli obsady na projekcję.
4. Dostosować backup/restore/rollback tak, aby projekcja była odbudowywana z
   danych biznesowych i weryfikowana, bez danych dostępu.
5. Dodać centralne reagowanie na odebranie uprawnień: odpięcie listenerów,
   wyczyszczenie store’ów i formularzy oraz ignorowanie spóźnionych callbacków.
6. Dopiero po wdrożeniu zgodnego klienta i sprawdzeniu testów usunąć
   `can_manage_schedule` z odczytu pełnego `employees`. Własny pełny dokument
   pozostaje jawnym ryzykiem do osobnego etapu.

Stary klient Grafiku przestanie działać po ostatnim kroku, bo nadal czyta
`employees`. Dlatego nie wolno wdrożyć samych zaostrzonych reguł przed nowym
klientem i przygotowaniem projekcji. Istniejące grafiki i ich zamrożone dane
nie wymagają migracji: już mają bezpieczny zestaw pól i powinny pozostać
niezmienne.

Produkcja ma starą Zamawiarkę bez pracowników i grafików. Przetestowany plik
towarów i ustawień Zamawiarki nie tworzy kont, członkostw, profili uprawnień,
projekcji pracowników ani konfiguracji Grafiku. Start nowych modułów w
produkcji wymaga osobnego, pustego przygotowania konfiguracji. Nie wolno
przenosić pracowników ani grafików z projektu testowego.

## Testy wymagane przy implementacji

1. `can_manage_schedule` bez `can_manage_employees` może czytać projekcję, ale
   bezpośredni `get` i `list` pełnego `employees` otrzymują
   `permission-denied`.
2. Zwykły pracownik nie pobiera przy starcie ani bezpośrednim żądaniem pełnych
   dokumentów innych osób. Dotychczasowy odczyt własnego pełnego dokumentu jest
   osobno raportowany jako ryzyko i nie jest oznaczony jako naprawiony.
3. Manager zespołu i właściciel zachowują pełny, uzasadniony dostęp.
4. Projekcja odrzuca dodatkowe pole, np. `telefon`, `compensation`, `pin`,
   `hourlyRateOverride` lub `permissionProfileId`, także w batchu i
   transakcji.
5. Utworzenie, edycja, profil, wymiar, grupy, kompetencje, dezaktywacja i hard
   delete aktualizują lub usuwają projekcję atomowo.
6. Tworzenie, generator, ręczna edycja, cofnięcie, publikacja, pełna obsada,
   dyspozycje i PDF działają wyłącznie na projekcji i zamrożonych danych.
7. Prywatne znaczniki testowe umieszczone w pełnym pracowniku nie pojawiają się
   w `grafiki`, `grafik_dni`, `grafik_aktualizacje`, publicznych dniach,
   powiadomieniach ani PDF.
8. Odebranie uprawnienia podczas aktywnej sesji odrzuca kolejne odczyty i
   zapisy, odłącza listenery, czyści store oraz otwarty formularz. Spóźniony
   callback starego listenera nie może ponownie wstawić danych.
9. Bezpośrednie wejście pod ukryty adres jest odrzucane przez router, a
   bezpośredni odczyt bazy niezależnie przez reguły.
10. Backup, podgląd, restore i rollback odtwarzają relację pełny
    pracownik–projekcja, nie przywracając danych dostępu.
11. Test cache sprawdza co najmniej: online po odebraniu prawa, offline przed i
    po odebraniu, powrót online, odświeżenie, blokadę PIN, wylogowanie i zmianę
    użytkownika. Wynik musi jawnie uwzględniać różnicę między cache pamięciowym
    testu a trwałym cache konfiguracji produkcyjnej.

## Wykonane kontrole diagnostyczne

Potwierdzone testami lokalnymi:

- 106 testów kontekstu planowania, publicznej projekcji, cyklu listenerów,
  czyszczenia po PIN-ie i tras — wszystkie zaliczone;
- 23 testy Auth/Firestore Emulatora — wszystkie zaliczone, w tym odrzucenie
  kolejnych odczytów pełnej listy pracowników po odebraniu
  `can_manage_schedule` w tej samej sesji;
- 103 testy reguł Firestore i powiadomień — wszystkie zaliczone, w tym
  rozdzielenie własnej i cudzej dyspozycji, publicznego oraz prywatnego grafiku
  i natychmiastowe odebranie uprawnienia.

Testy potwierdzają bieżące reguły, ale nie naprawiają A2. Emulator potwierdził
również, że przed odebraniem `can_manage_schedule` bezpośredni odczyt pełnej
kolekcji pracowników jest dozwolony.

Nie wykonano testu przeglądarkowego trwałego cache IndexedDB. Projekt testowy
celowo używa cache pamięciowego, dlatego zachowanie produkcyjnego cache zostało
ustalone z konfiguracji, a nie z symulacji iPhone’a.

## Warunek zakończenia A2

A2 można uznać za zakończone dopiero, gdy konto z `can_manage_schedule`, ale
bez `can_manage_employees`, przechodzi cały cykl Grafiku i PDF na projekcji, a
bezpośredni odczyt pełnego dokumentu pracownika — również przez stare trasy,
cache po ponownym połączeniu i kopie zapisane w grafiku — nie ujawnia telefonu,
e-maila, wynagrodzenia, stawek, profilu uprawnień, legacy PIN-u ani innych pól
spoza jawnej listy Grafiku. Odebranie prawa musi przerwać subskrypcje i usunąć
dane ze zwykłego stanu aplikacji. Manager zespołu i właściciel zachowują
działające zarządzanie pracownikami.

Minimalny zakres implementacji to: nowa projekcja, ścisłe reguły, atomowy
dual-write, przełączenie wszystkich odczytów Grafiku i backendu obsady,
obsługa backup/restore oraz centralne czyszczenie po zmianie uprawnień. Nowe
Functions nie są wymagane dla tego zakresu.

## Lokalna implementacja minimalnego A2 — 31.10.2026

Na gałęzi `fix/security-schedule-employee-data` przygotowano lokalnie kolekcję
`users/{restaurantId}/scheduleEmployees/{employeeId}`. Projekcja ma zamkniętą
listę pól: identyfikator, imię, nazwisko, status, grupy, profil i wymiar pracy
oraz dwie równoległe listy identyfikatorów stanowisk i kompetencji. Nie zawiera
stawek przypisań, kontaktu, wynagrodzenia, profilu uprawnień, UID, PIN-u,
urządzeń, sesji ani zaproszeń.

Listy stanowisk, kompetencji i grup mają jawny limit 16 pozycji. Wynika on z
limitu złożoności jednej oceny reguł Firestore: każdy element jest sprawdzany
po stronie serwera, a większy limit przekraczałby bezpieczny budżet reguł
połączonych z ochroną A1. Skrypt przygotowania zatrzymuje dry-run przed
jakimkolwiek zapisem, jeżeli istniejący pracownik przekracza ten limit. Takiego
przypadku nie wolno obcinać; wymaga osobnej decyzji o schemacie przed
wdrożeniem końcowych reguł.

Pełny dokument pracownika pozostaje źródłem danych biznesowych. Przy zapisie
klient wylicza z niego techniczne listy stanowisk i kompetencji, a reguły
porównują je z projekcją przez `getAfter()`. Utworzenie nowego pracownika zawsze
wymaga atomowego utworzenia projekcji. Dla istniejących rekordów przejściowo
dopuszczono aktualizację bez projekcji tylko wtedy, gdy rekord nie ma jeszcze
pól technicznych A2. Po wykonaniu przygotowania danych każdy kolejny zapis musi
utrzymać projekcję, a jej osobne sfałszowanie jest odrzucane.

Na projekcję przełączono tworzenie Grafiku, generator, widoki dyspozycji
managera, kalendarz managera, eksport PDF, kontrolę obsady w backendzie i
kwalifikowanie odbiorców powiadomień. Nie ma awaryjnego odczytu pełnego
`employees`. Brak danych przy tworzeniu Grafiku lub otwieraniu okresu zwraca
czytelny komunikat o konieczności ich przygotowania.

Backup w wersji 2 nadal zapisuje pełne dane biznesowe pracownika bez danych
dostępu. Nie eksportuje technicznych pól projekcji. Restore i rollback budują
projekcję od nowa z przywracanego pracownika oraz weryfikują jej kompletność.
Częściowy import samych towarów i ustawień Zamawiarki nie zawiera modułu
pracowników, więc nie dotyka ani pełnych pracowników, ani projekcji.

Dodano skrypt `scripts/backfillScheduleEmployees.mjs`. Wymaga jawnego projektu
i restauracji, domyślnie działa jako dry-run, nie wypisuje danych osobowych, a
zapis wymaga dodatkowego `--apply` i zgodnego `--confirm-project`. Skrypt nie
może działać dla `gastromanager-ddcc9`. Po zapisie ponownie odczytuje oba zbiory
i sprawdza liczby oraz zgodność każdej projekcji.

Klient używa teraz wyłącznie cache Firestore w pamięci. Przy uruchomieniu próbuje
usunąć wcześniejszy cache IndexedDB przed pierwszym odczytem. Oznacza to utratę
pracy offline po pełnym zamknięciu lub odświeżeniu aplikacji. Jeżeli starsza
karta nadal blokuje usunięcie IndexedDB, nowy klient nie odczyta tego cache, ale
fizyczna kopia może pozostać w danych witryny do zamknięcia starych kart albo
wyczyszczenia danych aplikacji. Nie da się zdalnie unieważnić kopii, którą
uprawniony użytkownik wcześniej wyeksportował lub zapisał poza aplikacją.

### Kolejność przyszłego wdrożenia testowego

Kompletna, wykonywalna procedura z osobnym plikiem reguł przejściowych,
poleceniami dla restauracji testowej, listą Functions i testami ręcznymi jest w
`docs/security-a2-test-deployment.md`.

1. Najpierw wdrożyć przejściową wersję reguł. Ma ona dodać ścisłe reguły
   `scheduleEmployees`, ale jeszcze pozostawić managerowi Grafiku odczyt pełnego
   `employees` i tolerować zapis starego klienta bez pól technicznych A2.
2. Uruchomić skrypt najpierw w dry-run dla jawnego `gasteomanager---test` i
   konkretnej restauracji, następnie świadomie w trybie zapisu i ponownie w
   dry-run. Nie kopiować danych między projektami. Nie przechodzić dalej, jeśli
   liczba albo zawartość projekcji nie jest zgodna.
3. Wdrożyć wskazane Functions czytające `scheduleEmployees`, a następnie klienta
   z dual-write i odczytami projekcji. Dzięki regułom przejściowym nowy i starszy
   klient mogą się uruchomić podczas tego etapu, ale starszy klient nadal nie
   utrzymuje projekcji. Okno przejściowe musi być krótkie i nie może obejmować
   edycji pracowników bez późniejszego ponowienia przygotowania danych.
4. Sprawdzić tworzenie, edycję, status i hard delete pracownika, cały Grafik,
   dyspozycje, PDF, backup, restore i rollback. Zamknąć lub wymusić aktualizację
   wszystkich starszych kart, ponownie wykonać dry-run i w razie potrzeby
   backfill. Przed końcowymi regułami wynik ma wynosić zero braków i zero
   rozbieżności.
5. Dopiero wtedy wdrożyć końcowe `firestore.rules` z tej gałęzi, odbierające
   `can_manage_schedule` dostęp do pełnego `employees`. Ponownie wykonać test
   bezpośredniej odmowy odczytu i cały krótki test Grafiku.

Reguły przejściowe są wymagane, ponieważ stary zestaw reguł nie zna kolekcji
`scheduleEmployees`, a końcowy zestaw natychmiast odcina stary klient od
`employees`. Wdrożenie samego klienta albo samych końcowych reguł stworzyłoby
okno, w którym jedna z wersji nie działa. Przejściową wersję trzeba przygotować
i przejrzeć jako osobny artefakt wdrożeniowy; nie wolno uzyskać jej przez
chwilowe osłabienie pozostałych reguł.

Powrót polega na przywróceniu poprzednich reguł i klienta. Kolekcji projekcji nie
trzeba usuwać: jest pochodna i nie zawiera danych dostępu. Jeżeli wraca także
stary backend kontroli obsady, trzeba przywrócić go w tym samym oknie zmian.

### Kontrole lokalnej implementacji

Po wykryciu limitu 1000 wyrażeń w pierwszej wersji reguł walidację list
projekcji uproszczono bez rozszerzania dozwolonych danych. Osobny test graniczny
potwierdza legalne utworzenie i edycję 16 stanowisk oraz 16 grup przez ownera i
uprawnionego managera na regułach przejściowych i końcowych. Celowe próby
eskalacji A1 przy pełnym limicie, rozjechania projekcji, użycia identyfikatora
o złym typie oraz przekroczenia limitu 16 są odrzucane. Test dodatkowo zabrania
uznania odmowy z komunikatem o limicie 1000 wyrażeń za wynik pozytywny. Dotyczy
to także atomowej próby zmiany pełnego pracownika, projekcji i członkostwa na
profil spoza zakresu managera.

- pełne testy jednostkowe: 964/964;
- reguły Firestore i powiadomień na Emulatorach `demo-gastromanager`: 105/105;
- Auth oraz cykl odebrania uprawnienia w aktywnej sesji: 23/23;
- backendowa kontrola obsady korzystająca z projekcji: 6/6;
- backup, restore, przerwane przywracanie i rollback: 16/16.

Testy potwierdzają odmowę bezpośredniego odczytu pełnego pracownika przez
managera posiadającego wyłącznie `can_manage_schedule`, odczyt projekcji,
atomowy zapis i usunięcie pary dokumentów, odrzucenie samodzielnego lub
niespójnego zapisu projekcji oraz odebranie dostępu w tej samej sesji. Nie
wykonano testu na rzeczywistym telefonie ani z trwałym cache starej wersji.

### Stan wdrożenia i testów projektu testowego — 5.11.2026

W projekcie `gasteomanager---test` wdrożono przygotowanie projekcji, wskazane
Functions, Hosting i końcowe reguły Firestore. Końcowa weryfikacja dla
restauracji testowej wykazała 13 pełnych pracowników, 13 projekcji, zero
rekordów do przygotowania i zero osieroconych projekcji.

Ręczny test konta testowego z włączonym `can_manage_schedule` oraz wyłączonym
zarządzaniem aplikacją i zespołem potwierdził tworzenie grafiku, pracę
generatora, zastosowanie i trwałość propozycji, publikację, kalendarz oraz PDF.
Po wdrożeniu końcowych reguł ponownie sprawdzono odczyt grafiku i PDF.

Użytkownik wykonał również bezpośredni test odczytowy na rzeczywiście
wdrożonym kliencie, w istniejącej sesji konta testowego. Odczyt
`scheduleEmployees` z serwera zakończył się wynikiem `PASS` (`ok`). Odczyt
pełnego dokumentu innego pracownika z `employees` oraz pobranie całej kolekcji
`employees` zakończyły się wynikiem `PASS` z oczekiwanym kodem
`permission-denied`. Test wykonano po wdrożeniu końcowych reguł; nie był to
błąd sieci ani brak zalogowanej sesji.

Te wyniki zamykają test wdrożzeniowy minimalnego zakresu A2, ale nie oznaczają
gotowości całej aplikacji do produkcji ani zaliczenia jawnie pozostawionych
ryzyk i pozostałych punktów audytu bezpieczeństwa.

### Jawnie pozostawione ryzyka

- Zwykły pracownik nadal może odczytać własny pełny dokument `employees`.
- Każdy aktywny członek nadal może odczytać pełne okresy dyspozycji oraz
  `dyspozycje_dni`, w tym zapotrzebowanie zapisane dla dnia.
- Te dwie ścieżki nie są naprawione przez `scheduleEmployees` i pozostają
  osobnymi blokadami bezpieczeństwa do następnego etapu.
- Manager zespołu i właściciel nadal otrzymują pełne dane pracowników zgodnie z
  ich uprawnieniami. Po późniejszym odebraniu tego prawa aplikacja czyści store,
  ale nie może cofnąć wcześniej legalnie pobranej kopii z nieufnego urządzenia.

Nowe Functions nie są potrzebne do minimalnego A2. Podział dokumentów, reguły,
atomowy zapis klienta, aktualizacja istniejących Functions i skrypt przygotowania
danych wystarczają dla opisanego zakresu.
