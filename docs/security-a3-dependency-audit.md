# A3 — audyt i aktualizacja podatnych zależności

Data audytu: 5 listopada 2026 r.
Punkt wyjścia: `49077b6` (`fix(security): isolate employee data used by scheduling`)
Gałąź robocza: `fix/security-dependencies`

## Zakres i sposób sprawdzenia

Sprawdzono osobno główną aplikację i katalog `functions`:

- `package.json` i `package-lock.json`;
- `functions/package.json` i `functions/package-lock.json`;
- pełny `npm audit` oraz audyt zależności produkcyjnych klienta;
- drzewa zależności wskazujące pakiet wprowadzający podatność;
- rzeczywiste importy w kodzie oraz zawartość zbudowanego klienta;
- oficjalne advisory GitHub/NPM i metadane aktualnych wydań pakietów.

Liczby z `npm audit` oznaczają wpisy w łańcuchu zależności. Kilka wpisów może
opisywać tę samą podatność odziedziczoną przez kolejne pakiety.

## Stan przed zmianą

| Zakres | Krytyczne | Wysokie | Umiarkowane | Niskie | Razem |
| --- | ---: | ---: | ---: | ---: | ---: |
| aplikacja — pełny audyt | 1 | 26 | 26 | 3 | 56 |
| aplikacja — bez zależności developerskich | 0 | 11 | 1 | 0 | 12 |
| Functions | 0 | 1 | 8 | 0 | 9 |

Najważniejsze osiągalne przypadki przed zmianą:

- `dompurify@3.3.3` i `fflate@0.8.2` pochodziły z `jspdf`. Kod aplikacji
  rzeczywiście używa `jspdf` przy eksporcie PDF. Poprawki opisują odpowiednio
  obejścia sanitacji oraz zapętlenie przy błędnym ZIP64:
  [GHSA-h7mw-gpvr-xq4m](https://github.com/advisories/GHSA-h7mw-gpvr-xq4m),
  [GHSA-px8p-9vwx-vf98](https://github.com/advisories/GHSA-px8p-9vwx-vf98).
- `vite@8.0.3` zawierał kilka naprawionych błędów serwera developerskiego,
  w tym obejście `server.fs.deny`. Ma to znaczenie także dla świadomie
  uruchamianego w sieci lokalnej `dev:test:https`:
  [GHSA-v2wj-q39q-566r](https://github.com/advisories/GHSA-v2wj-q39q-566r).
- `@vue/server-renderer@3.5.31` miał podatność XSS. Aplikacja nie korzysta
  z SSR, ale renderer jest używany w testach renderowania:
  [GHSA-g2v6-rqmx-r4w6](https://github.com/advisories/GHSA-g2v6-rqmx-r4w6).
- `body-parser@2.3.0` w Functions mógł powodować odmowę usługi przy
  skompresowanym żądaniu z dodatkowymi bajtami. Publiczny transport callable
  przechodzi przez Express, dlatego nie potraktowano tego jako ostrzeżenia
  wyłącznie narzędziowego:
  [GHSA-27r3-jxmh-p828](https://github.com/advisories/GHSA-27r3-jxmh-p828).
- krytyczne i wysokie ostrzeżenia w starym `firebase-tools` dotyczyły lokalnego
  narzędzia wdrożeń i Emulatorów, a nie kodu wysyłanego do przeglądarki.

## Wprowadzone, zgodne aktualizacje

Nie użyto `npm audit fix --force`, nie wykonano migracji do nowych głównych
wersji SDK i nie zmieniono konfiguracji IAM.

| Pakiet | Przed | Po | Rola |
| --- | --- | --- | --- |
| `firebase` | 12.17.1 | 12.19.0 | klient Auth/Firestore/Functions |
| `@firebase/firestore` | 4.17.0 | 4.17.2 | zależność klienta Firebase |
| `vue` | 3.5.31 | 3.5.45 | działający klient |
| `@vue/server-renderer` | 3.5.31 | 3.5.45 | testy renderowania |
| `vite` | 8.0.3 | 8.3.6 | build i serwer developerski |
| `@vitejs/plugin-vue` | 6.0.5 | 6.0.10 | build |
| `firebase-tools` | 15.28.2 | 15.35.0 | wdrożenia i Emulatory |
| `dompurify` | 3.3.3 | 3.4.17 | zależność `jspdf` |
| `fflate` | 0.8.2 | 0.8.3 | zależność `jspdf` |
| `re2js` | 2.8.6 | 2.9.1 | zależność Firestore |
| `postcss` | 8.5.8 | 8.5.32 | build |
| `nanoid` | 3.3.11 | 3.3.20 | build |
| `source-map-js` | 1.2.1 | 1.2.2 | build |
| Functions: `body-parser` | 2.3.0 | 2.4.0 | transport HTTP |
| Functions: `qs` | 6.16.0 | 6.17.1 | transport HTTP |

Nowszy Vite wykrył istniejący komentarz HTML umieszczony w arkuszu CSS.
Zamieniono wyłącznie ten komentarz na prawidłowy komentarz CSS; wygląd i
działanie aplikacji nie ulegają zmianie.

## Stan po zmianie

| Zakres | Krytyczne | Wysokie | Umiarkowane | Niskie | Razem |
| --- | ---: | ---: | ---: | ---: | ---: |
| aplikacja — pełny audyt | 0 | 5 | 19 | 2 | 26 |
| aplikacja — bez zależności developerskich | 0 | 4 | 0 | 0 | 4 |
| Functions | 0 | 0 | 7 | 0 | 7 |

### Pozostały wpis produkcyjny klienta: `@grpc/grpc-js`

Cztery wysokie wpisy audytu produkcyjnego są jednym łańcuchem:
`firebase` → `@firebase/firestore` → `@grpc/grpc-js@1.9.16`. Advisory dotyczy
serwera gRPC i wybranych konfiguracji `getAuthContext`; poprawiona wersja to
co najmniej 1.13.6:
[GHSA-m9gg-hp2v-232j](https://github.com/advisories/GHSA-m9gg-hp2v-232j).

Ta implementacja nie jest osiągalna w zbudowanym kliencie przeglądarkowym.
Vite wybiera przeglądarkowy transport Firestore, a kontrola wszystkich plików
wynikowych nie znalazła `@grpc/grpc-js`, `getAuthContext`, `ServerCredentials`
ani `proto-loader`. Pakiet pozostaje jednak w lockfile, dlatego `npm audit`
zgłasza go niezależnie od bundla.

Nie zastosowano wymuszonego `overrides`. Nawet najnowszy opublikowany
`@firebase/firestore@4.19.1` nadal deklaruje `@grpc/grpc-js: ~1.9.0`, a
proponowany przez `npm audit --force` downgrade całego Firebase do 9.14.0 jest
niezgodną i błędną dla tego projektu zmianą. Ostrzeżenie wymaga śledzenia
wydania Firebase, które oficjalnie podniesie tę zależność. Gdyby ten sam
pakiet został użyty w kodzie serwerowym jako serwer gRPC, ocena osiągalności
musiałaby zostać wykonana ponownie.

### Pozostałe wpisy Functions

Siedem umiarkowanych wpisów pochodzi z trzech advisory odziedziczonych przez
najnowszy dostępny `firebase-admin@14.5.0`:

- `glob@10.5.0` i `minimatch@9.0.9` przez `rimraf` w `google-gax`/`gaxios`:
  [GHSA-3g3m-2fjr-6pw4](https://github.com/advisories/GHSA-3g3m-2fjr-6pw4),
  [GHSA-g3hv-75wg-m249](https://github.com/advisories/GHSA-g3hv-75wg-m249);
- `uuid@9.0.1` przez `gaxios`:
  [GHSA-w5hq-g745-h8pq](https://github.com/advisories/GHSA-w5hq-g745-h8pq).

Kod Functions nie wywołuje `glob`, `minimatch` ani `rimraf`. W skompilowanym
`google-gax`/`gaxios` nie znaleziono importu `rimraf`; pozostaje on wpisem
manifestu zależności. `gaxios` wywołuje wyłącznie `uuid.v4()` bez bufora,
podczas gdy advisory dotyczy funkcji v3/v5/v6 z przekazanym buforem. Obecne
ścieżki aplikacji nie spełniają warunków wykorzystania tych podatności.

Bezpieczne poprawki `body-parser` i `qs` zostały zastosowane. Pozostałych
pakietów nie nadpisano niezgodnymi głównymi wersjami tylko po to, aby uzyskać
zero ostrzeżeń. Ryzyko nie jest automatycznie zaakceptowane — trzeba śledzić
aktualizację `firebase-admin` i powtórzyć audyt po jej wydaniu.

### Pozostałe wpisy narzędzi developerskich

Pełny audyt aplikacji dodatkowo obejmuje aktualne `firebase-tools@15.35.0`
oraz `vite-plugin-pwa@1.3.0`/`workbox-build@7.4.1`. Te pakiety działają podczas
builda, testów, Emulatorów lub wdrożenia i nie są częścią kodu uruchamianego
w przeglądarce ani Functions. Najnowszy `vite-plugin-pwa@2.0.0` nadal zależy
od tej samej wersji `workbox-build`, więc sama migracja głównej wersji nie
usuwa ostrzeżeń. Najnowszy Firebase CLI również nadal zawiera wskazane
łańcuchy `glob`, `qs`, `uuid` i OpenTelemetry. Wymagane jest monitorowanie
wydań upstream; środowisko builda nie powinno przetwarzać niezaufanej
konfiguracji ani być publicznie dostępne.

## Zgodność i kontrole

- pełne testy jednostkowe: **967/967 zaliczone**;
- pełne testy Emulatorów `demo-gastromanager`: **150/150 zaliczone**;
- Functions załadowane pod **Node 22.23.4**, wszystkie 12 eksportów obecne;
- `npm.cmd run build:test:hosting`: **zaliczony** po korekcie komentarza CSS;
- klient po buildzie nie zawiera znaczników runtime gRPC;
- `firebase-admin` i `firebase-functions` pozostały odpowiednio w wersjach
  14.5.0 i 7.4.0; nie zmieniono kodu ani tożsamości IAM funkcji.

## Wdrożenie testowe i stan A3

6 listopada 2026 r. do projektu **`gasteomanager---test`** wdrożono Hosting
oraz wszystkie 12 Functions z lockfile A3. Produkcja `gastromanager-ddcc9`
nie była objęta tym wdrożeniem.

### Odczytowe porównanie konfiguracji chmury

Po wdrożeniu porównano konfigurację z plikami
`output/a3-before-20261106-115911`. Nie odczytywano wartości sekretów.

- 12/12 Functions ma takie same jak przed wdrożeniem konta runtime i build,
  ustawienia zasobów, limity instancji, triggery oraz referencje do sekretów;
- polityki wywoływania wszystkich 12 usług Cloud Run są bez zmian;
- cztery triggery Eventarc mają niezmienione filtry, miejsca docelowe, konta
  wykonawcze i transport Pub/Sub;
- jedno zadanie Scheduler ma niezmieniony harmonogram, strefę czasową, konto
  OIDC, adres docelowy i politykę ponowień;
- IAM trzech sekretów Web Push jest bez zmian: dostęp zachowało dotychczasowe
  konto runtime, bez odczytywania wartości sekretów.

Oczekiwane różnice operacyjne to nowe źródła, identyfikatory buildów, rewizje,
czasy aktualizacji oraz hashe wdrożenia Firebase. Nie stwierdzono różnic
bezpieczeństwa w porównywanym zakresie.

Pilot `getRestaurantBackupOperation` zachował:

- runtime: `gm-backup-runtime@gasteomanager---test.iam.gserviceaccount.com`;
- build: `gm-functions-build@gasteomanager---test.iam.gserviceaccount.com`;
- publiczny transport callable: `allUsers / roles/run.invoker`;
- stan funkcji: `ACTIVE`;
- rewizję po wdrożeniu: `getrestaurantbackupoperation-00004-piv`;
- build `999b3b34-48b6-4aea-9d02-f19b2f6a8439` w stanie `SUCCESS`.

Niezmieniony label hasha Firebase pilota jest oczekiwany: ta jedna funkcja
została ponownie zbudowana i wdrożona przez `gcloud`, z zachowaniem dedykowanych
kont runtime/build, a nie przez standardowy deploy Firebase CLI.

### Potwierdzone testy ręczne po wdrożeniu

Użytkownik potwierdził na środowisku testowym:

- odblokowanie aplikacji PIN-em;
- otwarcie grafiku i wygenerowanie PDF;
- zapis dyspozycji pracownika;
- utworzenie kopii i sprawdzenie pliku, dla którego wszystkie rekordy były bez
  zmian względem środowiska;
- utworzenie świeżej kopii, zmianę nazwy jednego towaru, podgląd pokazujący
  dokładnie `0` dodawanych, `1` zmieniany i `0` usuwanych rekordów oraz udane
  przywrócenie poprzedniej nazwy;
- kontrolę po przywróceniu z wynikiem „Nie ma przerwanej operacji wymagającej
  odzyskania”;
- wycofanie i ponowną publikację grafiku;
- otrzymanie powiadomienia systemowego i wpisu w historii pod dzwonkiem.

Te wyniki potwierdzają podstawowe ścieżki klienta, callable oraz powiadomień.
Potwierdzają również zwykłe przywracanie kopii zakończone sukcesem. Nie
potwierdzają rollbacku, odzyskiwania po przerwaniu, triggerów sprzątających ani
działania retencji.

Po doprecyzowaniu tekstów kopii uruchomiono 32 celowane testy panelu i pomocy,
`git diff --check` oraz `npm.cmd run build:test:hosting` — wszystkie kontrole
zakończyły się powodzeniem. Build nie został wdrożony.

### Odczytowa kontrola logów po wdrożeniu

Sprawdzono dzisiejsze logi aktualnych rewizji bez wywoływania funkcji i bez
odczytu danych biznesowych. Dla każdej z poniższych funkcji znaleziono wyłącznie
trzy wpisy techniczne związane z uruchomieniem rewizji, w tym jeden wpis startu
instancji. Nie znaleziono żadnego żądania HTTP ani udanego `POST`:

- `getRestaurantBackupOperation`;
- `cleanupCompletedBackupOperations`;
- `cleanupNotificationsAfterDeviceRemoval`;
- `cleanupNotificationsAfterMembershipRemoval`;
- `cleanupNotificationsAfterMembershipBlocked`.

Oznacza to, że build i start kontenerów są potwierdzone, ale wykonanie handlerów
nie jest potwierdzone. Komunikat o braku przerwanej operacji korzysta z
`getActiveRestaurantBackupOperation`, więc nie jest dowodem wywołania
pilotowanej funkcji `getRestaurantBackupOperation`. Brak wywołań retencji i
triggerów sprzątania nie jest awarią; oznacza tylko brak dowodu testowego po
tym wdrożeniu.

### Domknięcie A3 dla pierwszego uruchomienia jednej restauracji

Ponowny przegląd testów po aktualizacji zależności potwierdził, że pełny zestaw
Emulatorów uruchamiał `tests/backupBackend.emulator.test.js` na emulatorach Auth,
Firestore i Functions. W tym pliku działają następujące testy rzeczywistej
logiki backendu kopii:

- `przerwana operacja cofa zapisane partie i pozwala bezpiecznie ponowić import`
  — błąd po zapisanej partii, automatyczny rollback, odtworzenie danych,
  ponowienie importu i idempotentne powtórzenie tego samego żądania;
- `nagłe zakończenie po zapisanej partii pozostawia blokadę i pozwala wznowić
  cofanie` — porzucona operacja `applying`, odmowa odzyskiwania przed końcem
  dzierżawy, rozpoznanie porzucenia, odzyskanie po przejęciu operacji oraz
  zachowanie danych wyłączonych z kopii;
- `awaria rollbacku zachowuje blokadę, postęp i pozwala ponowić odzyskiwanie`
  — stan `rollback_failed`, trwały postęp i skuteczne ponowienie;
- `wygasłe expiresAt nie pozwala nadpisać blokady nowym importem` oraz
  `odzyskiwanie odgradza stary proces, drugi import i drugą próbę odzyskania`
  — ochrona przed przejęciem przez nowy import, równoległym odzyskiwaniem i
  dalszym zapisem starego procesu;
- `retencja usuwa podkolekcje tylko zakończonych operacji po terminie` — usuwa
  operacje `completed` i `rolled_back` po `purgeAfter` wraz z `beforeDocuments`,
  ale zachowuje `rollback_failed`, `applying` i operacje przed terminem.

Są to testy na Emulatorach z kontrolowanymi awariami, a nie test wdrożonej
rewizji w Google Cloud. Po wdrożeniu potwierdzono natomiast zwykłe przywrócenie
na testowym projekcie. Dla ograniczonego uruchomienia jednej restauracji brak
powtarzania celowo wywołanych awarii w chmurze **nie blokuje zamknięcia A3**:
aktualizacja zależności nie zmieniła mechanizmu kopii, a krytyczne przejścia
stanów mają testy z rzeczywistym Firestore Emulatorem. Kontrolowany test
awaryjny w chmurze pozostaje uzupełniającym ćwiczeniem procedury odzyskiwania,
a nie warunkiem powtarzanym przy każdym wdrożeniu zależności.

6 listopada 2026 r. zestaw `npm.cmd run test:backup-emulator` uruchomiono
ponownie na bieżących zależnościach i projekcie emulatorowym
`demo-gastromanager`; zakończył się kodem 0.

Trzy funkcje sprzątające subskrypcje powiadomień nie mają osobnych testów
Emulatora, które wywołują ich handlery po usunięciu sesji, usunięciu
członkostwa i zablokowaniu członkostwa. Istniejące testy reguł powiadomień
sprawdzają dostęp do dokumentów, ale nie wykonanie tych triggerów. Jest to
brakująca kontrola uzupełniająca, nie blokada pierwszego uruchomienia:

- wybór odbiorców odrzuca nieaktywne lub usunięte członkostwo;
- przed każdą wysyłką `isSubscriptionStillActive` ponownie wymaga aktywnej
  sesji urządzenia o zgodnym identyfikatorze;
- sprzątanie usuwa więc stare rekordy i ogranicza bałagan oraz koszty, ale
  nie jest jedyną zaporą przed dostawą po odebraniu dostępu.

Warto dodać trzy celowane testy triggerów przed rozszerzaniem systemu na wiele
restauracji. Brak ich wywołań w dotychczasowych logach nie jest dowodem awarii.

Retencja ma wystarczający test logiki na Emulatorze. Brak zarejestrowanego
wywołania wdrożonego zadania Scheduler jest kontrolą operacyjną uzupełniającą:
po upływie terminu należy potwierdzić udane wykonanie i usunięcie wyłącznie
kwalifikujących się operacji. Nie blokuje to uruchomienia funkcji biznesowych,
ale wpływa na retencję danych i koszt Firestore, dlatego musi wejść do
monitoringu eksploatacyjnego.

Do jednorazowego potwierdzenia pozostaje pozytywne wywołanie handlera
`getRestaurantBackupOperation` po nowym buildzie. Jest to test pilota IAM, a nie
podatności zależności. Najkrótsza procedura znajduje się poniżej.

Monitorowanie oficjalnych advisory Firebase, Firebase Admin, Firebase CLI,
Workbox i ich zależności jest zadaniem ciągłym. Nie jest warunkiem, którego nie
da się nigdy zamknąć. A3 jest domknięte, gdy lokalne poprawki są zapisane,
wdrożone rewizje są sprawdzone, test handlera pilota przechodzi, a pozostałe
advisory mają aktualną ocenę osiągalności i termin ponownego przeglądu.

### Odczytowy test handlera pilota przez aplikację właściciela

Można wykorzystać znany identyfikator zakończonej operacji
`bUqbdUNFRixDGSyPhdWQ`. Test nie uruchamia importu ani rollbacku i nie wymaga
kopiowania tokenu:

1. Zalogować się jako właściciel do aktualnej aplikacji testowej i pozostawić
   ją otwartą w restauracji `dSkcrwEiuzd81VwbS0d8B4ZItnn1`.
2. W narzędziach przeglądarki, w konsoli tej samej karty, wykonać:

   ```js
   localStorage.setItem(
     'gastromanager:backup-recovery:dSkcrwEiuzd81VwbS0d8B4ZItnn1',
     'bUqbdUNFRixDGSyPhdWQ'
   )
   location.reload()
   ```

   Zapisywany jest tylko lokalny identyfikator operacji, nie token ani hasło.
3. Otworzyć `Ustawienia` → `Kopia danych aplikacji` i wybrać
   `Sprawdź stan operacji`. Potwierdzić hasłem zgodnie ze zwykłą ochroną
   kopii.
4. Wynik ma poinformować o zakończonym przywracaniu. Błąd
   `permission-denied`, `not-found`, błąd sieci albo komunikat o innej operacji
   nie zalicza testu.
5. Odczytowo sprawdzić logi aktualnej rewizji
   `getRestaurantBackupOperation`. Udane żądanie callable z kodem HTTP 200
   potwierdza handler; sam start kontenera nie wystarcza.

Jeżeli retencja usunęła wskazaną operację, trzeba użyć identyfikatora innej
istniejącej operacji zakończonej. Nie należy tworzyć nowego importu wyłącznie
na potrzeby tego testu.

Pozostałe advisory opisane wyżej nie mają potwierdzonej osiągalnej ścieżki w
obecnym kliencie ani Functions. Samo niezerowe `npm audit` nie przesądza o
blokadzie produkcji, a wykonane wdrożenie testowe nie oznacza gotowości innych
etapów bezpieczeństwa.
