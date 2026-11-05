# Audyt bezpieczeństwa przed wdrożeniem produkcyjnym

Data audytu: 25.10.2026

Gałąź: `fix/interface-readability-and-availability-feedback`

HEAD: `39d9968317f6590c0d9f3807046817c80f59cbc1`

## Zakres i ograniczenia

Audyt objął kod klienta, reguły Firestore, Cloud Functions, model kont i
członkostw, aktywację urządzeń, lokalny PIN, powiadomienia, kopie zapasowe,
konfigurację PWA/Hostingu, zależności oraz pliki repozytorium. Testy zapisu
wykonano wyłącznie w Emulatorach z identyfikatorem
`demo-gastromanager`. Nie wykonano zapisu, wdrożenia ani odczytu danych z
projektu produkcyjnego `gastromanager-ddcc9`.

To nie jest certyfikat pełnego bezpieczeństwa. Bez dostępu do konfiguracji
Google Cloud/Firebase nie da się potwierdzić m.in. IAM, wdrożonej wersji reguł,
App Check, polityki Firebase Auth, dostępu do sekretów, alertów kosztowych ani
retencji logów. Elementy te są wymienione osobno jako niezweryfikowane.

## Wniosek wykonawczy

Stan nie jest gotowy do bezpiecznego wdrożenia produkcyjnego. Najważniejsza
potwierdzona luka umożliwia managerowi zespołu nadanie innemu kontu silniejszego
profilu uprawnień z pominięciem ograniczenia widocznego w interfejsie. Ponadto
manager grafiku może odczytać całe dokumenty pracowników, w tym dane, których
nie potrzebuje do grafiku, a repozytorium korzysta z zależności z aktywnymi
ostrzeżeniami bezpieczeństwa.

Pozytywny wynik testów reguł nie przeczy pierwszej luce: dotychczasowe testy
sprawdzają zakaz zmiany własnego członkostwa, ale jednocześnie uznają za
poprawną zmianę profilu innego pracownika przez managera zespołu. Brakowało
testu, który próbuje przypisać profil silniejszy od profilu wykonawcy.

## Mapa dróg dostępu

### Tożsamość i kontekst

1. Firebase Auth ustala `uid`, zweryfikowany e-mail i `auth_time`.
2. `accounts/{uid}` jest dokumentem własnego konta, ale nie nadaje dostępu do
   restauracji.
3. `restaurants/{restaurantId}/members/{uid}` wiąże konto z jedną restauracją,
   pracownikiem, rolą i profilem uprawnień. Jedno UID może mieć niezależne
   członkostwa w kilku restauracjach.
4. Pracownik dodatkowo potrzebuje aktywnego dokumentu pracownika, zgodnego
   `permissionProfileId` oraz aktywnego
   `deviceSessions/{auth_time}`. Owner nie ma profilu pracownika ani tego
   wymagania sesji urządzenia.
5. Uprawnienia są odczytywane z
   `users/{restaurantId}/permissionProfiles/{permissionProfileId}`. Każdy
   odczyt/zapis danych restauracji powinien przechodzić przez ten sam kontekst.

### Główne ścieżki Firestore

| Ścieżka | Odczyt | Zapis | Uwagi audytowe |
|---|---|---|---|
| `accounts/{uid}` | wyłącznie własne konto | własne, ściśle dozwolone pola | nie można zapisać roli ani restaurantId |
| `restaurants/{rid}` | aktywny członek | owner | tworzenie ownera wymaga atomowych dokumentów towarzyszących |
| `restaurants/{rid}/members/{uid}` | własne lub manager zespołu | owner albo manager innego członka | luka A1 dotyczy zmiany profilu innego członka |
| `.../deviceSessions/{auth_time}` | własne lub manager zespołu | aktywacja z ważnego zaproszenia; odłączenie własne lub przez managera | to jest zatwierdzenie sesji logowania, nie kryptograficzne związanie ze sprzętem |
| `activationInvitations/{hash}` | publiczny `get`; brak `list` | atomowo przez uprawnionego managera | zawiera tylko bezpieczny podgląd; identyfikator pochodzi z 256-bitowego tokenu |
| `identityInvitations/{hash}` i sloty | docelowy zweryfikowany e-mail lub manager | manager zespołu, atomowe utworzenie/usunięcie | token jednorazowy, termin 7 dni |
| subskrypcje push | tylko bieżąca własna instalacja | tylko ta instalacja; owner ma osobny wariant | listowanie subskrypcji przez klienta zabronione |
| historia powiadomień | tylko odbiorca | odbiorca zmienia `readAt`/usuwa własną historię | wspólne zdarzenie nie jest usuwane |
| `notificationEvents` | brak zwykłego odczytu klienta | tylko atomowo ze zmianą publikacji/okresu przez managera grafiku | dostawa przez trigger Admin SDK |
| `pairing_codes` | każdy aktywny członek danej restauracji | manager zespołu | stary mechanizm, ryzyko A4 |
| `employees` | własny dokument albo manager grafiku/zespołu | manager zespołu | nadmiarowy odczyt A2 |
| profile uprawnień | własny profil lub manager zespołu/ról | manager ról | profil nie może być tworzony przez zwykłego pracownika, poza skutkiem A1 |
| stanowiska i grupy | role grafik/zespoł/ról według potrzeby | stanowiska: role; grupy: zespół | separacja restaurantId jest egzekwowana |
| dyspozycje | manager grafiku lub pracownik tylko swoje | manager bezpośrednio; pracownik przez callable | backend pracownika ponownie ocenia obsadę |
| okresy, potrzeby dni, modele | aktywny członek lub manager grafiku zależnie od kolekcji | manager grafiku | otwarcie okresu wymaga atomowego zdarzenia powiadomienia |
| profile zatrudnienia i ustawienia generatora | manager zespołu/grafiku | manager zespołu/grafiku | nie są dostępne zwykłemu pracownikowi |
| grafiki robocze, dni i dane cofania | manager grafiku | manager grafiku | blokada podczas restore; publikacja ma atomowe zdarzenie |
| grafiki opublikowane | `can_view_schedule` | manager grafiku | publiczny tu znaczy opublikowany dla załogi, nie niezalogowany |
| towary, koszyk, zamówienia | odpowiednie uprawnienia Zamawiarki | osobne uprawnienia tworzenia/edycji | restaurantId wynika ze ścieżki i aktywnego kontekstu |
| `app/state` | każdy aktywny członek | owner lub ograniczone aktualizacje modułowe | zalecenie C5 |
| menu/receptury | `can_view_foodcost` lub `can_edit_menu` | `can_edit_menu` | poza zakresem backupu aplikacji |
| backup control/operations | brak bezpośredniego dostępu klienta | Functions z Admin SDK | owner korzysta wyłącznie przez callable |

### Udostępnione Cloud Functions

| Funkcja | Wyzwalacz | Kontrola dostępu i zakres |
|---|---|---|
| `createRestaurantBackup` | callable | aktywny owner, zweryfikowany e-mail, Auth nie starsze niż 5 minut |
| `previewRestaurantBackup` | callable | jak wyżej; walidacja pliku, relacji, rozmiaru i podgląd bez importu |
| `restoreRestaurantBackup` | callable | jak wyżej; zgodny `operationId`, digest, fingerprint, potwierdzenie usunięć i lease |
| `recoverRestaurantBackup` | callable | jak wyżej; token przejęcia, idempotentny postęp rollbacku |
| `getRestaurantBackupOperation` / `getActiveRestaurantBackupOperation` | callable | jak wyżej; tylko operacje wskazanej restauracji ownera |
| `cleanupCompletedBackupOperations` | Scheduler | Admin SDK; tylko terminalne operacje po retencji, z usunięciem podkolekcji |
| `saveEmployeeAvailability` | callable | zalogowany, aktywny pracownik, zgodne członkostwo/sesja/restauracja i zakres; kontrola obsady po stronie backendu |
| `deliverNotificationEvent` | Firestore create | restaurantId ze ścieżki; sprawdza odbiorcę, preferencje, członkostwo i sesję |
| funkcje czyszczenia powiadomień | delete/update członkostwa lub sesji | usuwają subskrypcje po odłączeniu, usunięciu albo blokadzie |

Firebase Storage nie ma wywołań w kodzie aplikacji. Samo pole
`storageBucket` w publicznej konfiguracji klienta nie oznacza użycia Storage.
Stan istniejącego bucketa i jego IAM wymaga sprawdzenia w chmurze.

## A. Potwierdzone podatności i ryzyka

### A1. Eskalacja uprawnień przez przypisanie profilu innemu kontu — krytyczne

**Scenariusz i wymagany dostęp:** pracownik posiadający
`can_manage_employees`, ale bez `can_manage_roles`, wysyła bezpośredni zapis do
Firestore. Zmienia jednocześnie `permissionProfileId` w dokumencie innego
pracownika i jego członkostwie na identyfikator istniejącego, silniejszego
profilu. Może do tego użyć drugiego kontrolowanego konta albo współpracującego
użytkownika.

**Wpływ:** konto docelowe otrzymuje uprawnienia silniejszego profilu, np.
`can_manage_roles`, a następnie może tworzyć i zmieniać profile uprawnień.
Zależnie od istniejących profili może to prowadzić do przejęcia zarządzania
danymi restauracji.

**Dowód:**

- interfejs prawidłowo filtruje profile do uprawnień posiadanych przez
  managera (`src/views/UstawieniaZespoluView.vue`, obliczenie
  `availablePermissionProfiles`), ale jest to wyłącznie kontrola klienta;
- `firestore.rules` pozwala `canManageEmployees` modyfikować każdy dokument
  innego członkostwa, jeżeli nie zmienia się tożsamość, rola i identyfikator
  pracownika. Funkcja `membershipIdentityIsUnchanged()` nie ogranicza nowego
  `permissionProfileId`;
- ta sama rola może zmienić dokument pracownika;
- jednorazowy test na Emulatorze potwierdził pełny łańcuch: manager z samym
  `can_manage_employees` przypisał innemu kontu profil z
  `can_manage_roles`, a konto docelowe utworzyło nowy profil uprawnień. Test
  przeszedł, co w tym przypadku potwierdza lukę. Tymczasowej próby nie
  pozostawiono w repozytorium.

**Naprawa i wpływ:** reguły muszą samodzielnie ograniczać zmianę
`permissionProfileId`. Najprostsza bezpieczna wersja wymaga
`can_manage_roles` lub roli owner przy każdej zmianie profilu uprawnień.
Jeżeli manager zespołu ma nadal przypisywać słabsze profile, potrzebna jest
walidacja po stronie reguł lub zaufanej funkcji, że profil docelowy nie zawiera
żadnego uprawnienia, którego wykonawca sam nie ma. Należy dodać testy:
zmiany własnego profilu, profilu drugiego konta, próby przypisania silniejszego
profilu oraz dozwolonego profilu równego lub słabszego.

**Stan lokalnej naprawy A1 (gałąź `fix/security-permission-assignment`):**

- reguły porównują rzeczywiste uprawnienia profili z aktywnymi uprawnieniami
  wykonawcy odczytanymi ze stanu sprzed operacji; zmiana własnego przypisania
  oraz edycja lub usunięcie profilu przypisanego wykonawcy są blokowane;
- prawo zarządzania profilami pozwala tworzyć, edytować i usuwać wyłącznie
  profile mieszczące się w uprawnieniach wykonawcy. Podczas edycji sprawdzany
  jest zarówno dotychczasowy, jak i wynikowy zakres profilu;
- manager zespołu może nadal przypisać innej osobie profil równy lub węższy,
  ale obecny i docelowy profil tej osoby muszą mieścić się w jego zakresie.
  Zwykła edycja danych osoby z silniejszym profilem pozostaje dozwolona;
- właściciel restauracji zachowuje pełne zarządzanie profilami i
  przypisaniami;
- ta sama kontrola obejmuje utworzenie i aktualizację pracownika, zmianę
  członkostwa oraz utworzenie zaproszenia; członkostwo tworzone podczas
  aktywacji musi być zgodne z profilem pracownika i zaproszenia;
- nowe zaproszenia otrzymują wersję potwierdzającą, że przypisanie profilu
  zostało sprawdzone przez reguły podczas tworzenia. Zaproszenia utworzone
  przed tą zmianą trzeba po wdrożeniu utworzyć ponownie;
- żadna z obecnych Cloud Functions nie przypisuje profilu uprawnień przez
  Admin SDK; eksport i import kopii dodatkowo usuwają to pole, więc nie tworzą
  równoległej ścieżki obejścia reguł;
- trwałe testy Emulatora odtwarzają bezpośredni atak na pojedynczych zapisach,
  w batchu i transakcji oraz sprawdzają zmianę definicji profilu razem z
  przypisaniem, tworzenie pracownika, zaproszenie, aktywację, nieprawidłowe
  referencje, ochronę właściciela, separację restauracji i natychmiastowe
  odebranie uprawnienia;
- naprawa istnieje wyłącznie lokalnie. Projekt testowy i produkcyjny nie są
  oznaczone jako naprawione, dopóki nowe reguły i klient nie zostaną wdrożone
  i sprawdzone.

### A2. Manager grafiku odczytuje nadmiarowe dane pracowników — wysokie

**Scenariusz i wymagany dostęp:** konto z `can_manage_schedule` wykonuje odczyt
kolekcji `users/{restaurantId}/employees`.

**Wpływ:** reguły zwracają cały dokument pracownika. Dokumenty zawierają nie
tylko dane potrzebne do ułożenia grafiku, ale także dane osobowe, ustawienia
dostępu starego mechanizmu PIN oraz dane wynagrodzenia. Firestore nie filtruje
pól zwracanego dokumentu.

**Dowód:** `firestore.rules`, reguła `match /employees/{employeeId}`, zezwala
na pełny odczyt dla `canManageSchedule` lub `canManageEmployees`. Formularz
pracownika zapisuje w tym samym dokumencie m.in. `pin`, `compensation`, dane
kontaktowe, profile, grupy i kompetencje.

**Naprawa i wpływ:** rozdzielić dane na projekcję potrzebną grafikowi
(identyfikator, nazwa wyświetlana, aktywność, stanowiska, grupy, profil
zatrudnienia i wymiar) oraz prywatny dokument kadrowy/dostępowy. Alternatywnie
udostępniać grafikowi osobną kolekcję. Zmiana dotknie store pracowników,
formularz, generator, kopie zapasowe i reguły; wymaga testów braku dostępu do
wynagrodzeń i danych dostępowych przy zachowaniu działania grafiku.

**Stan naprawy testowej (05.11.2026):** na gałęzi
`fix/security-schedule-employee-data` przygotowano ograniczoną kolekcję
`scheduleEmployees`, atomowe utrzymywanie jej razem z pełnym pracownikiem,
odczyty Grafiku i backendu z projekcji, odbudowę przy restore/rollback oraz
końcowe reguły odbierające `can_manage_schedule` odczyt pełnego `employees`.
Naprawa przeszła lokalne testy jednostkowe i Emulatory, a następnie została
wdrożona w `gasteomanager---test` zgodnie z procedurą przejściową. Końcowa
weryfikacja wykazała 13 pracowników, 13 zgodnych projekcji i zero rekordów do
przygotowania lub osieroconych. Użytkownik potwierdził pełny cykl Grafiku oraz
bezpośrednio: dozwolony odczyt `scheduleEmployees` i odmowę
`permission-denied` dla dokumentu innego pracownika oraz całej kolekcji
`employees`. Produkcja nie otrzymała tej zmiany i nie jest oznaczona jako
naprawiona. Szczegóły oraz jawnie pozostawione ryzyka opisuje
`docs/security-a2-employee-data-audit.md`.

### A3. Zależności z aktywnymi ostrzeżeniami bezpieczeństwa — wysokie

**Scenariusz:** wykorzystanie podatnej ścieżki biblioteki przez spreparowane
dane, żądanie HTTP albo zawartość przetwarzaną po stronie klienta. Faktyczna
osiągalność każdej podatności zależy od sposobu bundlowania i użycia, ale
same podatne wersje są potwierdzone przez lockfile i rejestr npm.

**Wpływ:** możliwe XSS, odmowa usługi, ujawnienie plików map źródłowych
albo nieprawidłowa obsługa certyfikatów/komunikatów gRPC. Backendowy
`body-parser` ma ostrzeżenie DoS dotyczące skompresowanych żądań.

**Dowód:** odczytowe `npm audit --omit=dev` wykazało:

- aplikacja główna: 11 ostrzeżeń (10 wysokich, 1 umiarkowane) w łańcuchach
  `@grpc/grpc-js`, `@vue/server-renderer`, `dompurify`, `fflate`, `nanoid`,
  `postcss` i `source-map-js`;
- Functions: 3 ostrzeżenia (1 wysokie, 2 umiarkowane) w `body-parser` i
  `uuid`;
- zainstalowane wersje obejmują m.in. `firebase@12.17.1`, `vue@3.5.31`,
  `jspdf@4.2.1`, `firebase-functions@7.4.0` i `firebase-admin@14.5.0`.

Część zgłoszeń dotyczy narzędzi developerskich lub kodu nieużywanego
w przeglądarce. Nie wolno jednak uznać ich automatycznie za nieistotne bez
sprawdzenia drzewa bundla i wywoływanych funkcji.

**Naprawa i wpływ:** aktualizować zależności osobno, bez automatycznego
`npm audit fix --force`. Po każdej grupie aktualizacji uruchomić testy,
Emulatory, generowanie PDF, PWA/push i build produkcyjny. Dla każdego
pozostawionego ostrzeżenia udokumentować brak osiągalnej ścieżki.

### A4. Pozostawiony stary PIN i kod parowania — średnie

**Scenariusz i wymagany dostęp:** osoba mająca odczyt dokumentów pracowników
poznaje czterocyfrowy stary PIN. Aktywny członek restauracji może odczytywać
stare `pairing_codes`; manager tworzy sześciocyfrowy kod przez `Math.random()`.

**Wpływ:** ujawnienie krótkiego sekretu i danych starego procesu parowania,
możliwość podszywania się w starej warstwie interfejsu lub wykorzystania
tych danych po przypadkowym ponownym uruchomieniu starego przepływu. Aktualne
reguły nadal wymagają Firebase Auth i aktywnego członkostwa, dlatego sam PIN
nie daje bezpośredniego dostępu do Firestore.

**Dowód:**

- `src/views/UstawieniaZespoluView.vue` nadal wymaga czterocyfrowego `pin` i
  zapisuje go w pełnym dokumencie pracownika;
- `src/stores/employeeAuthStore.js` porównuje PIN jawnym porównaniem tekstu;
- stary kod parowania to sześć cyfr z `Math.random()` i trafia do
  `pairing_codes`;
- reguła `match /pairing_codes/{codeId}` pozwala czytać rekord każdemu
  aktywnemu członkowi tej restauracji;
- `docs/data-retention.md` już oznacza ten mechanizm jako przejściowy i
  przeznaczony do usunięcia.

**Naprawa i wpływ:** usunąć stary ekran/parowanie oraz wymóg i zapis pola
`pin`; zablokować nowe `pairing_codes`; przygotować osobną, kontrolowaną
migrację usuwającą stare PIN-y i wygasłe kody po potwierdzeniu, że nie ma
aktywnych klientów legacy. Nie usuwać lokalnego PIN-u PWA — to inny,
poprawnie haszowany mechanizm.

### A5. Domyślny alias Firebase wskazuje produkcję — wysokie ryzyko operacyjne

**Scenariusz:** operator uruchamia zwykłe `firebase deploy` bez jawnego
`--project`.

**Wpływ:** niezamierzone wdrożenie reguł, Functions lub Hostingu do używanej
produkcji.

**Dowód:** `.firebaserc` ustawia `default` na `gastromanager-ddcc9`. Skrypty
testowe są bezpieczniejsze i weryfikują jawny projekt, ale nie chroni to przed
ręcznym poleceniem CLI.

**Naprawa i wpływ:** usunąć produkcję z aliasu `default` albo ustawić alias
nieprodukcyjny i dopuścić produkcyjne wdrożenie wyłącznie przez osobny,
potwierdzany skrypt/CI z kontrolą gałęzi, projektu i zakresu. Nie zmienia to
działania aplikacji.

## B. Konfiguracja chmurowa wymagająca sprawdzenia

Poniższe punkty są **niezweryfikowane**, a nie uznane za poprawne:

1. **Wdrożona wersja reguł Firestore.** Porównać aktywny release reguł z
   repozytorium po usunięciu A1. Sprawdzić również indeksy.
2. **IAM.** Spisać wszystkich użytkowników, grupy i konta usługowe projektu.
   Functions nie deklarują dedykowanego `serviceAccountEmail`, więc należy
   sprawdzić rzeczywiste konto wykonawcze i odebrać mu role szersze niż
   potrzebne. Szczególnie skontrolować role Owner/Editor, tworzenie kluczy kont
   usługowych i dostęp do Firebase Admin.
3. **Secret Manager.** Dostęp do `WEB_PUSH_PUBLIC_KEY`,
   `WEB_PUSH_PRIVATE_KEY` i `WEB_PUSH_SUBJECT` ma mieć tylko wykonujące je konto
   Functions i administratorzy, którzy faktycznie tego potrzebują. Sprawdzić
   rotację oraz brak starych wersji dostępnych zbędnym kontom.
4. **Firebase Auth.** Zweryfikować dostawców logowania, listę autoryzowanych
   domen, politykę haseł, ochronę przed enumeracją e-maili, obsługę
   zablokowanych kont i MFA. MFA lub klucz sprzętowy jest szczególnie wskazany
   dla ownera, ponieważ owner nie przechodzi pracowniczego zatwierdzania
   `deviceSessions`.
5. **App Check.** W repozytorium nie ma inicjalizacji App Check ani
   `enforceAppCheck` w callable Functions. Sprawdzić stan egzekwowania w
   konsoli dla Firestore i innych obsługiwanych usług. Wdrażać etapowo:
   rejestracja aplikacji webowej, tryb monitorowania, analiza poprawnych PWA,
   dopiero potem enforcement. App Check ogranicza automatyczne nadużycia, ale
   nie zastępuje Auth ani reguł.
6. **Cloud Functions/Cloud Run, Eventarc i Scheduler.** Potwierdzić region,
   publicznego invokera wymaganego przez callable, brak dodatkowych endpointów,
   retry i limity instancji. Kod ustawia `minInstances: 0`, niskie
   `maxInstances`, ograniczoną współbieżność i brak retry dla triggerów;
   konfigurację wdrożoną trzeba porównać z kodem.
7. **Budżet, alerty i limity.** Skonfigurować alerty budżetowe oraz alerty na
   nagły wzrost wywołań Functions, zapisów/odczytów Firestore, Eventarc,
   Scheduler, Secret Manager, logów i transferu. Budżet nie jest twardym
   limitem wydatków.
8. **Logi i audyt.** Sprawdzić retencję, dostęp do Cloud Logging/Audit Logs,
   alerty dla błędów backupu i powtarzanych odmów oraz brak danych osobowych,
   tokenów i pełnych endpointów push. Kod aplikacji nie loguje pełnej kopii,
   ale polityka chmurowa pozostaje do sprawdzenia.
9. **Storage.** Kod nie korzysta z Firebase Storage i repozytorium nie zawiera
   reguł Storage. Jeżeli bucket istnieje, powinien być wyłączony albo mieć
   reguły domyślnie odmawiające dostępu. Zweryfikować IAM bucketa.
10. **Artifact Registry.** Ustawić politykę usuwania starych obrazów Functions,
    zachowując kilka ostatnich wersji potrzebnych do rollbacku.
11. **Dane produkcyjne.** Sprawdzić osierocone członkostwa, stare dokumenty
    `archived: true`, stare PIN-y i `pairing_codes`, rozłączone sesje, wygasłe
    zaproszenia oraz niespójne profile. Audyt nie odczytywał produkcji.

## C. Zalecane usprawnienia obronne

### C1. Nagłówki bezpieczeństwa Hostingu — średnie

`firebase.json` ustawia tylko `Cache-Control` dla `index.html` i `sw.js`.
Brakuje jawnych nagłówków m.in. `Content-Security-Policy`,
`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy` i ochrony
przed osadzaniem. Zwiększa to skutek ewentualnego XSS, złej interpretacji typu
zasobu lub osadzenia aplikacji w obcej stronie. Dodać nagłówki po
zinwentaryzowaniu połączeń Firebase, Functions,
push i zasobów PWA. CSP najpierw uruchomić w trybie raportowania, ponieważ
aplikacja zawiera dużo stylów inline.

### C2. Trwała pamięć Firestore i skopiowany profil przeglądarki — średnie

Produkcja korzysta z `browserLocalPersistence` dla Auth i trwałego cache
Firestore. Odebranie członkostwa lub sesji blokuje nowe odczyty i zapisy po
stronie serwera; klient ma też listenery czyszczące aktywny stan. Nie da się
jednak zdalnie wymazać danych już zapisanych na całkowicie offline urządzeniu.
Skopiowany pełny profil przeglądarki wraz z ważnym refresh tokenem nie jest
kryptograficznie wiązany ze sprzętem.

Udokumentować ten model zagrożeń, czyścić lokalne dane przy wylogowaniu i
wykryciu odłączenia tam, gdzie przeglądarka na to pozwala, oraz nie traktować
lokalnego PIN-u jako zabezpieczenia backendu. Jeżeli wymagane jest silne
wiązanie z urządzeniem, potrzebny jest mechanizm proof-of-possession po stronie
backendu; obecne `deviceSessions/{auth_time}` zatwierdza sesję logowania, nie
fizyczny telefon.

### C3. Kopie zapasowe: autentyczność pliku i semantyka danych — średnie

Mechanizm kopii ma dobre zabezpieczenia: tylko aktywny owner, zweryfikowany
e-mail, uwierzytelnienie nie starsze niż 5 minut, limit 24 MiB UTF-8, limit
pojedynczego rekordu, allowlista modułów, wycinanie pól dostępowych, podgląd,
blokada, token przejęcia, weryfikacja i wznawialny rollback. Stan sprzed importu
jest przechowywany w
`restaurants/{restaurantId}/backupOperations/{operationId}/beforeDocuments`;
klient nie ma do niego bezpośredniej reguły odczytu, a dostęp realizują
funkcje po ponownej autoryzacji ownera. Zakończone operacje mają retencję 30
dni i sprzątanie zaplanowane codziennie; operacje wymagające odzyskania nie są
usuwane.

SHA-256 wykrywa przypadkową zmianę tylko wtedy, gdy atakujący nie może
przeliczyć manifestu. Plik nie jest podpisany, więc hash nie dowodzi jego
pochodzenia. Owner może też zaimportować poprawny strukturalnie, ale złośliwie
zmodyfikowany plik z przeliczonym hashem. Import nie przywraca kont,
członkostw, sesji, zaproszeń ani profili uprawnień, co ogranicza eskalację.
Zalecane jest podpisywanie eksportu kluczem backendowym lub wyraźne oznaczenie,
że tylko pliki z zaufanego źródła powinny być importowane. Należy też
ograniczyć zakodowane `DocumentReference` do dozwolonych ścieżek restauracji,
zamiast akceptować dowolną poprawnie zapisaną ścieżkę.

### C4. Ograniczanie masowych odczytów i nadużyć — średnie

Reguły poprawnie separują restauracje, ale uprawnione konto może wykonywać
liczne odczyty wszystkich kolekcji dozwolonych dla swojej roli. Reguły nie
wymuszają limitu paginacji dla wszystkich zapytań. Dodać paginację w kliencie,
monitoring liczby odczytów na użytkownika/restaurację, alerty anomalii oraz App
Check. Dla szczególnie drogich operacji rozważyć callable z limitem i
idempotencją.

### C5. Minimalizacja wspólnego `app/state` — niskie/średnie

`users/{restaurantId}/app/state` jest czytelny dla każdego aktywnego członka
restauracji, niezależnie od jego uprawnień modułowych. Nie znaleziono tam
sekretów, ale dokument łączy ustawienia kilku modułów. Rozdzielić ustawienia
na dokumenty modułowe i nadać odczyt według realnej potrzeby.

### C6. Higiena repozytorium i artefaktów — wysokie ryzyko operacyjne

Nie znaleziono śledzonych kluczy prywatnych, certyfikatów, plików kont
usługowych ani typowych tokenów dostępowych w bieżących plikach i historii
Git. `.env.test.example` jest szablonem, `.env.emulator` zawiera tylko wybór
Emulatorów. Konfiguracja klienta Firebase w `src/firebase.js` jest publiczną
konfiguracją aplikacji webowej, a nie sekretem; musi być chroniona regułami,
Auth, ograniczeniami klucza API i App Check.

W katalogu roboczym są nieśledzone `.firebase-backup-*`, `dev-dist/` i
`output/`, a cache Hostingu jest śledzony. Mogą zawierać dane lub artefakty,
których nie wolno przypadkowo dodać do commita. Dodać odpowiednie wzorce do
`.gitignore`, odśledzić cache generatora i w CI blokować certyfikaty, pliki
środowiskowe, backupy oraz duże wygenerowane pliki.

## Ocena mechanizmów dostępu

### Firestore i separacja restauracji

- Domyślna reguła końcowa odmawia odczytu i zapisu.
- Dostęp pracownika wymaga zweryfikowanego e-maila, aktywnego członkostwa,
  aktywnego pracownika, zgodności profilu pracownika z członkostwem oraz
  aktywnej sesji o identyfikatorze bieżącego `auth_time`.
- Owner jest rozpoznawany przez aktywne członkostwo z rolą `owner` i nie
  korzysta z pracowniczego zatwierdzania urządzeń.
- Testy potwierdzają odmowę dla niezalogowanego użytkownika, obcego konta,
  innej restauracji, zablokowanego członkostwa oraz odłączonej sesji.
- Wyjątkiem wymagającym naprawy jest A1; dodatkowo A2 narusza zasadę
  minimalnego dostępu do pól.

### Aktywacja, urządzenia i PIN

- Nowe zaproszenie używa 32 losowych bajtów z Web Crypto, w bazie zapisuje
  SHA-256 tokenu, jest przypisane do restauracji, pracownika, celu i e-maila,
  ma termin ważności i jest konsumowane atomowo z publicznym podglądem oraz
  slotem.
- Publiczny dokument zaproszenia pokazuje tylko maskowany e-mail i nazwę
  restauracji; odczyt listy jest zabroniony. Bezpieczeństwo identyfikatora
  opiera się na niezgadywalnym tokenie.
- Nowe zatwierdzenie urządzenia tworzy sesję odpowiadającą `auth_time`.
  Odłączenie sesji lub członkostwa natychmiast blokuje nowe operacje w
  Firestore; triggery usuwają subskrypcje push tej instalacji.
- Lokalny PIN jest weryfikatorem PBKDF2-SHA-256 z losową solą i 210 000
  iteracji, przechowywanym w `localStorage` dla pary konto/instalacja. Ma
  narastające opóźnienie po błędach. Nie jest wysyłany do backendu.
- Lokalny PIN blokuje interfejs, nie Firebase Auth. Zamknięta aplikacja może
  odbierać push, a backend zawsze opiera się na Auth, członkostwie i sesji.
- Stary PIN i `pairing_codes` są osobnym, przejściowym mechanizmem opisanym w
  A4.

### Cloud Functions

- Wszystkie callable z kopii wykonują `assertFreshOwner`; funkcja dyspozycji
  pracownika ponownie sprawdza tożsamość, członkostwo, sesję, zakres i regułę
  obsady.
- Funkcje push nie ufają restaurantId z klienta przy dostawie; trigger bierze
  go ze ścieżki zdarzenia i dobiera odbiorców w tej restauracji. Subskrypcje są
  sprawdzane względem członkostwa i sesji.
- Admin SDK zgodnie z przeznaczeniem omija reguły Firestore. Każda taka
  funkcja musi więc utrzymać własną autoryzację. W sprawdzonych funkcjach taka
  kontrola istnieje; rzeczywiste uprawnienia konta usługowego pozostają do
  audytu IAM.
- Limity instancji i retry ograniczają skutki pętli/kosztów. Nie znaleziono
  triggera zapisującego ponownie do tej samej kolekcji zdarzeń i tworzącego
  nieskończoną pętlę.

### Service Worker i PWA

- Worker precache'uje statyczne zasoby, obsługuje push przez `event.waitUntil`
  i zawsze wywołuje `showNotification`; widoczny klient nie tłumi
  powiadomienia systemowego.
- Cel kliknięcia jest ograniczony do dwóch znanych tras tego samego originu;
  obcy URL jest zamieniany na `/`.
- `sw.js` i `index.html` mają `no-cache`, co zmniejsza ryzyko pozostania starej
  wersji logiki. Dane Firestore są jednak osobnym cache IndexedDB opisanym w
  C2.

## Wyniki testów

Wszystkie testy uruchomiono lokalnie na `demo-gastromanager`:

- reguły Firestore i powiadomienia: **96/96 zaliczone**;
- przepływ Auth/urządzeń: **23/23 zaliczone**;
- backend dyspozycji: **6/6 zaliczone**;
- kopie zapasowe i odzyskiwanie: **16/16 zaliczone**.

Łącznie: **141/141**, po uruchomieniu testów z gotowymi Functions.
Pierwsza zbiorcza próba wystartowała przed pełną rejestracją funkcji i 13
wywołań zwróciło `functions/not-found`; ponowienie tych zestawów po komunikacie
"All emulators ready" zakończyło się powodzeniem. To problem synchronizacji
runnera testowego, nie dowód poprawności ani błędu aplikacji. Emulator ostrzegł
też, że lokalny Node 24 różni się od deklarowanego runtime Node 22.

Dodatkowy test ofensywny A1 przeszedł w sensie technicznym, czyli wykazał, że
niepożądana eskalacja jest dozwolona. Test był jednorazowy i został usunięty
po zebraniu wyniku.

### Aktualizacja po lokalnej naprawie A1

Naprawę sprawdzono lokalnie, bez wdrożenia do projektu testowego ani
produkcyjnego:

- reguły Firestore, w tym trwałe testy bezpośredniego ataku A1: **103/103
  zaliczone** na Emulatorach `demo-gastromanager`;
- przepływ Auth, zaproszeń, aktywacji i urządzeń: **23/23 zaliczone** na
  Emulatorach `demo-gastromanager`;
- celowane testy zaproszeń, pomocy i kontroli dostępu: **54/54 zaliczone**;
- pełne testy jednostkowe: **952/952 zaliczone**;
- build testowego Hostingu: zaliczony.

Testy potwierdzają odmowę przypisania silniejszego profilu przez zapis samego
pracownika, samego członkostwa, obu dokumentów w jednym batchu, transakcję,
utworzenie pracownika, zaproszenie i aktywację starszego zaproszenia.
Potwierdzają też blokadę własnego profilu, ochronę przed zmianą definicji i
przypisania w jednej operacji, odrzucenie nieprawidłowej referencji, dozwolone
tworzenie, edycję i przypisanie profilu równego lub węższego, zwykłą edycję
danych osoby z silniejszym profilem, pełne możliwości właściciela, separację
restauracji oraz natychmiastowe działanie odebrania uprawnienia mimo starego
stanu w kliencie.

To są dowody dla kodu lokalnego. Środowisko `gasteomanager---test` i produkcja
nie są jeszcze oznaczone jako naprawione.

**Testy ręczne zgłoszone przez użytkownika:**

- zablokowana została edycja profilu przypisanego do własnego konta;
- zablokowana została edycja profilu wykraczającego poza własne uprawnienia;
- edycja słabszego profilu pozostała dostępna;
- nowe zaproszenie utworzone przez managera pozwoliło utworzyć konto i
  zalogować pracownika;
- ponowna aktywacja urządzenia po jego odłączeniu zakończyła się powodzeniem;
- poprawione komunikaty zaproszenia i błędnego hasła zostały potwierdzone.

Powyższe potwierdzenia nie stanowią akceptacji wdrożenia produkcyjnego.

## Przed wdrożeniem — wymagane

1. Wdrożyć lokalną naprawę A1 na projekt testowy, powtórzyć próbę ataku i
   dopiero po akceptacji wdrożyć reguły oraz klienta na produkcję.
2. Rozdzielić dane pracownika potrzebne grafikowi od danych prywatnych albo
   usunąć `can_manage_schedule` z pełnego odczytu dokumentów pracowników.
3. Wyłączyć stary PIN i `pairing_codes` dla nowych operacji; ustalić
   kontrolowane usunięcie istniejących sekretów legacy.
4. Zaktualizować podatne zależności lub udokumentować i zaakceptować brak
   osiągalności każdego pozostawionego ostrzeżenia. Ponowić `npm audit`.
5. Zabezpieczyć proces wdrożenia przed przypadkowym użyciem produkcyjnego
   aliasu `default`.
6. Wykonać checklistę chmurową B1–B11, szczególnie IAM, Secret Manager,
   Firebase Auth/MFA, wdrożone reguły, App Check, budżet i alerty.
7. Po poprawkach ponownie uruchomić całe 141 testów, testy nowych negatywnych
   przypadków, build produkcyjny oraz kontrolowany test na osobnym projekcie.

## Może poczekać po wdrożeniu tylko po świadomej akceptacji ryzyka

- podpisy kryptograficzne plików backupu i zawężenie `DocumentReference`;
- pełna przebudowa silnego wiązania sesji z fizycznym urządzeniem;
- rozdzielenie wspólnego `app/state`, jeżeli potwierdzono, że nie zawiera
  danych poufnych;
- rozszerzone limity per-użytkownik i analityka anomalii;
- zaostrzenie CSP po okresie raportowania;
- automatyzacja skanowania sekretów, zależności i artefaktów w CI.

Punkty dotyczące cache offline trzeba zaakceptować jako jawny model ryzyka lub
rozwiązać przed wdrożeniem, jeżeli urządzenia pracowników są traktowane jako
niezaufane i wymagane jest zdalne usunięcie już pobranych danych.
