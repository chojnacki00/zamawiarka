# Kopia danych aplikacji — zakres i zgodność

## Cel

Plik `gastromanager-data-backup` w wersji 2 odtwarza dane Zamawiarki i pełny
moduł Grafik w przygotowanej restauracji. Nie jest kopią Firebase Authentication,
konfiguracji projektu Firebase ani danych bezpieczeństwa urządzeń.

Restauracja docelowa musi wcześniej istnieć, a jej właściciel musi mieć aktywne,
zweryfikowane konto. Identyfikator restauracji z pliku jest informacyjny. Cel
operacji zawsze wynika z bieżącego, uwierzytelnionego kontekstu właściciela.

## Inwentaryzacja odczytów i zapisów

| Funkcja lub ustawienie | Miejsce danych | W kopii | Odtworzenie powiązań |
| --- | --- | --- | --- |
| Hurtownie, magazyny, jednostki, kategorie, „Kiedy zamawiane”, „Kto zamawia” | `users/{restaurantId}/app/state`, tylko pola `suppliers`, `warehouses`, `units`, `categories`, `orderTimings`, `whoOrders` | Tak, moduł `zamawiarkaSettings` | Identyfikatory i nazwy list pozostają bez zmian. Import scala tylko te pola; `fcSettings` i `dishCategories` nie są dotykane. |
| Towary, ceny, VAT, kolejność i przypisania | `users/{restaurantId}/towary` | Tak, `products` | Zachowane są ID dokumentów i wartości odwołujące się do list ustawień. Brak ceny/VAT pozostaje różny od zera. |
| Rejestr zamówień | `users/{restaurantId}/orders` | Tak, `orders` | Zachowane są ID, pozycje i utrwalone dane zamówienia. |
| Bieżący koszyk | `users/{restaurantId}/cartItems` | Nie | Import nie czyta, nie zapisuje i nie usuwa koszyka. |
| Rentowność menu i receptury | `users/{restaurantId}/menuItems`; pola `fcSettings`, `dishCategories` w `app/state` | Nie | Import nie czyta ani nie zmienia tych danych. |
| Pracownicy, kompetencje, wymiar pracy i przypisania | `users/{restaurantId}/employees` | Tak, `employees`, po usunięciu pól dostępu | Zachowane ID łączą pracowników z grupami, stanowiskami, profilami, dyspozycjami i grafikami. Istniejące powiązania konta w celu są zachowane i nie mogą zostać nadpisane przez plik. |
| Grupy pracownicze | `users/{restaurantId}/employeeGroups` | Tak, `employeeGroups` | Przypisania `employeeGroupIds`/`groupIds` są sprawdzane przed zapisem. |
| Stanowiska i kolory | `users/{restaurantId}/positions` | Tak, `positions` | `positionId` w kompetencjach, modelach, zmianach i zapisanych danych generatora pozostaje bez zmian. |
| Profile zatrudnienia | `users/{restaurantId}/grafik_profile_zatrudnienia` | Tak, `employmentProfiles` | `employmentProfileId` pracownika i zamrożone profile grafiku są zachowane. |
| Ustawienia generatora | `users/{restaurantId}/grafik_ustawienia` | Tak, `generatorSettings` | Bieżące ustawienia oraz ustawienia zamrożone w grafiku są odtwarzane niezależnie. |
| Modele zapotrzebowania | `users/{restaurantId}/scheduleDemandModels` | Tak, `demandModels` | Pozycje modelu są sprawdzane względem stanowisk. |
| Okresy dyspozycji | `users/{restaurantId}/grafik_okresy_dyspozycji` | Tak, `availabilityPeriods` | `demandModelId` jest sprawdzany; zachowane zostają terminy i stan okresu. |
| Zapotrzebowanie przypisane do dni | `users/{restaurantId}/dyspozycje_dni` | Tak, `demandDays` | Zachowany snapshot modelu i `sourcePeriodId` pozwalają utworzyć grafik bez ponownego przygotowania dni. |
| Wpisy pracowników i managera | `users/{restaurantId}/grafik_dyspozycyjnosc` | Tak, `availabilityEntries` | Zachowane są obie warstwy wpisu i wynik efektywny. Wpis po usuniętym okresie jest dozwolonym stanem. |
| Rewizje dyspozycji | `users/{restaurantId}/grafik_dyspozycyjnosc_wersje` | Tak, `availabilityVersions` | Timestamp jest odtwarzany jako Timestamp, a nie zwykły obiekt JSON. |
| Nagłówki grafików roboczych i kolejność pracowników | `users/{restaurantId}/grafiki` | Tak, `schedules` | Zachowane ID, rewizje, `employeeOrder` i stan publikacji łączą pozostałe dane grafiku. Pola UID autorów nie są przywracane. |
| Dni grafiku, wakaty, podziały, `workingShifts`, `publishedShifts` | `users/{restaurantId}/grafik_dni` | Tak, `scheduleDays` | Każdy dzień musi wskazywać istniejący grafik. ID pracownika w historii może wskazywać pracownika usuniętego, jeśli zmiana ma zapisane dane wyświetlania. |
| Zamrożone dane generatora i cofanie ostatniego zastosowania | `users/{restaurantId}/grafik_aktualizacje` | Tak, `scheduleUpdates` | `scheduleId`, typ rekordu i identyfikatory kontekstu pozostają bez zmian. Dzięki temu ponowne generowanie używa tych samych danych. |
| Publiczne nagłówki grafików | `users/{restaurantId}/grafiki_opublikowane` | Tak, `publishedSchedules` | Każdy nagłówek musi mieć odpowiadający grafik roboczy. |
| Publiczne dni i kalendarz pracownika | `users/{restaurantId}/grafik_opublikowane_dni` | Tak, `publishedScheduleDays` | Każdy dzień wskazuje publiczny nagłówek; zachowane są rzeczywiste godziny i snapshoty nazw/stanowisk. |
| Definicje profili uprawnień | `users/{restaurantId}/permissionProfiles` | Tak, `accessProfileDefinitions`, tylko informacyjnie | Moduł pojawia się w podsumowaniu, ale nie jest automatycznie stosowany. Członkostwa i przypisania kont trzeba skonfigurować osobno. |
| Konta, członkostwa, urządzenia, sesje, zaproszenia, PIN, push i powiadomienia | `accounts`, `restaurants/...`, `deviceSessions`, kolekcje zaproszeń i powiadomień, lokalna pamięć urządzenia | Nie | Przygotowanie konta właściciela i ewentualnych kont pracowników jest osobnym krokiem bezpieczeństwa. Import nie wysyła powiadomień. |
| Sekrety Functions i konfiguracja Firebase | Secret Manager i konfiguracja projektu | Nie | Przygotowuje je administrator projektu poza kopią danych aplikacji. |

## Format i kontrola

- Każdy moduł ma wersję, nazwę, politykę przywracania, liczbę rekordów i listę
  rekordów `{ id, data }`.
- `id` nie występuje w `data`, więc pole z pliku nie może zmienić ścieżki
  dokumentu. W kolekcjach, w których aplikacja przechowuje również pole `id`,
  jest ono odtwarzane z wcześniej zweryfikowanego identyfikatora rekordu.
- Timestamp, data, bajty, GeoPoint i referencja Firestore mają jawne znaczniki.
- SHA-256 wykrywa przypadkową zmianę pliku, ale nie potwierdza jego autora.
- Nieznany moduł, wersja, typ, powtórzone ID lub niespójne powiązanie blokują
  całą operację przed pierwszym zapisem.
- Brak modułu pozostawia dane bez zmian. Moduł pusty oznacza planowane usunięcie
  jego obecnych danych i wymaga jawnego potwierdzenia w podsumowaniu.

## Bezpieczne przywracanie

Backend ponownie weryfikuje aktywnego właściciela i czas ostatniego logowania.
Podsumowanie powstaje na podstawie aktualnych danych celu. Przed zapisem klient
pobiera dodatkowy plik, a backend zapisuje trwały stan każdego zmienianego
dokumentu pod numerem operacji.

Przywracanie używa wielu partii — nie jest przedstawiane jako jedna atomowa
transakcja. Dokument blokady zatrzymuje zapisy objętych modułów z klientów i
funkcji zapisującej dyspozycje. Jeśli dane zmieniły się po podsumowaniu, operacja
jest odrzucana. Po błędzie backend próbuje odtworzyć stan sprzed operacji. Stan,
postęp i dane do cofnięcia pozostają dostępne pod identyfikatorem operacji.

Po zakończeniu ponownie porównywane są rekordy oraz powiązania. Kolekcje
powiadomień i zaproszeń nigdy nie są częścią planu zapisu, dlatego import nie
uruchamia ich triggerów.

## Przygotowanie pustego środowiska i kontrola działania

Przed importem administrator projektu przygotowuje restaurację, zweryfikowane
konto jej właściciela oraz bieżącą wersję aplikacji, reguł i funkcji kopii.
Są to elementy bezpieczeństwa środowiska, a nie brakujące dane biznesowe kopii.
Konta pracowników, ich członkostwa, profile dostępu i urządzenia konfiguruje się
osobno dopiero wtedy, gdy osoby mają ponownie otrzymać dostęp.

Po poprawnym imporcie nie trzeba ręcznie uzupełniać danych Zamawiarki ani
Grafiku. Kontrola funkcjonalna obejmuje:

1. odczyt list ustawień, towarów i rejestru zamówień bez zmiany koszyka i menu;
2. otwarcie modeli, okresów i zachowanych dyspozycji;
3. otwarcie grafiku roboczego z właściwą kolejnością, zmianami i danymi
   generatora oraz utworzenie propozycji z zapamiętanych danych;
4. odczyt opublikowanego kalendarza pracownika z godzinami i nazwami zapisanymi
   w grafiku;
5. potwierdzenie, że powiadomienia, zaproszenia, sesje i urządzenia nie zostały
   utworzone ani zmienione.

Test Emulatorów wykonuje te kontrole na `demo-gastromanager`, w tym uruchamia
publiczny punkt generatora i odczyt publicznego kalendarza po przywróceniu, a
nie tylko porównuje liczbę dokumentów.

## Konwerter starego pliku

Konwerter nie jest częścią aplikacji i nie zmienia oryginału:

```powershell
npm.cmd run convert:legacy-backup -- "D:\bezpieczne\stara-kopia.json"
```

Obok pliku powstaje nowy plik z końcówką `.v2.json`. Można też podać jawnie
drugą ścieżkę wyniku. Konwerter przenosi tylko `collections.towary` oraz sześć
pól ustawień Zamawiarki z `state`. Koszyk i menu są pomijane. Wynik przechodzi
tę samą walidację i sumę kontrolną co kopia utworzona przez aplikację.

## Ograniczenia operacyjne

- Wspólny limit pliku wynosi **24 MiB (25 165 824 bajty UTF-8)**. Klient
  sprawdza rozmiar przed wysłaniem, a backend ponownie sprawdza import i eksport.
  Pierwszy bajt ponad limit odrzuca całą operację przed zapisem danych. Eksport
  nie usuwa rekordów ani pól, aby zmieścić plik. Pojedynczy rekord ma dodatkowy
  limit 900 KiB.
- 24 MiB pozostawia zapas na opakowanie żądania i odpowiedzi callable względem
  limitów platformy. Większe kopie będą wymagały w przyszłości osobnego,
  bezpiecznego transportu pliku, a nie podniesienia limitu bez pomiarów.
- Definicje profili uprawnień są archiwizowane informacyjnie, ale nie są
  automatycznie przywracane. To świadome zabezpieczenie przed nadaniem dostępu.
- Stan sprzed importu zawiera tylko pola, które import może zmienić. Nie zawiera
  koszyka, Rentowności menu, pól dostępu pracowników, kont, sesji ani urządzeń.
  Zmiany tych wyłączonych danych wykonane podczas operacji pozostają nienaruszone
  również po cofnięciu importu.
- Zakończone i zweryfikowane operacje (`completed` oraz `rolled_back`) są
  przechowywane przez 30 dni. Codzienne zadanie retencji usuwa najpierw wszystkie
  dokumenty `beforeDocuments`, a następnie dokument operacji. Samo pole daty nie
  usuwa danych — mechanizm zaczyna działać dopiero po wdrożeniu nazwanej funkcji
  harmonogramowej. Operacje niedokończone i `rollback_failed` nie dostają terminu
  usunięcia i nie są sprzątane, dopóki odzyskanie nie zakończy się oraz nie
  zostanie sprawdzone.
- Wygaśnięcie technicznego czasu blokady nie pozwala rozpocząć nowego importu.
  Odzyskiwanie przejmuje operację transakcyjnie, zapisuje trwały postęp i może
  zostać ponowione. Nieudany albo niesprawdzony rollback pozostawia blokadę.

## Kolejność przyszłego wdrożenia do projektu testowego

Poniższe polecenia są instrukcją na osobny, świadomie zatwierdzony etap. Nie są
wykonywane podczas lokalnej implementacji:

```powershell
npm.cmd run check:test-config
firebase deploy --only firestore:rules --project gasteomanager---test
firebase deploy --only functions:createRestaurantBackup,functions:previewRestaurantBackup,functions:restoreRestaurantBackup,functions:recoverRestaurantBackup,functions:getRestaurantBackupOperation,functions:getActiveRestaurantBackupOperation,functions:cleanupCompletedBackupOperations,functions:saveEmployeeAvailability --project gasteomanager---test
firebase deploy --only hosting --project gasteomanager---test
```

Najpierw wdrażane są reguły blokujące równoległe zapisy, następnie funkcje
tworzenia i przywracania kopii wraz z zapisem dyspozycji respektującym blokadę,
a na końcu interfejs. Etapowe wdrożenie nie zmienia danych. Po wdrożeniu samych
reguł dotychczasowy klient działa jak wcześniej, ponieważ blokada ma znaczenie
tylko podczas importu. Wdrożenie funkcji dodaje nowe punkty callable i zadanie
retencji, ale dotychczasowy klient ich nie wywołuje. Dopiero Hosting udostępnia
panel kopii użytkownikowi. Funkcja harmonogramowa wymaga dostępnych usług Cloud
Scheduler/Eventarc oraz konfiguracji rozliczeń właściwej dla Functions; przed
wdrożeniem trzeba potwierdzić je w projekcie testowym.

Każde polecenie ma jawnie wskazany projekt testowy.
Produkcyjny projekt `gastromanager-ddcc9` nie jest częścią tej procedury.
