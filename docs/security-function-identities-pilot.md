# Pilotaż tożsamości Functions — `getRestaurantBackupOperation`

Dokument zawiera wykonany stan pilota oraz zachowane polecenia przygotowania,
weryfikacji i powrotu. Wszystkie polecenia dotyczą wyłącznie projektu
`gasteomanager---test`.

## Stan pilota po wykonaniu 30.10.2026

Pilot został wykonany ręcznie wyłącznie w `gasteomanager---test`:

- utworzono `gm-backup-runtime` z projektową rolą
  `roles/datastore.user`;
- utworzono `gm-functions-build` z projektową rolą
  `roles/logging.logWriter`;
- konto build ma `roles/artifactregistry.writer` tylko na repozytorium
  `gcf-artifacts`;
- konto build ma `roles/storage.objectViewer` tylko na bucketach
  `gcf-v2-sources-387718743739-europe-west1` oraz
  `gcf-v2-uploads-387718743739.europe-west1.cloudfunctions.appspot.com`;
- przełączono wyłącznie `getRestaurantBackupOperation`, korzystając z
  dotychczasowego źródła w Cloud Storage;
- runtime funkcji to `gm-backup-runtime`, a build wykonuje
  `gm-functions-build`;
- build `73a6a99f-e796-4297-a9a1-d35073d04f65` zakończył się statusem
  `SUCCESS`;
- rewizja `getrestaurantbackupoperation-00003-lux` jest `ACTIVE`;
- polityka Cloud Run nadal zawiera `allUsers` z `roles/run.invoker`;
- nie odebrano żadnych ról poprzednim kontom, a produkcja nie została
  zmieniona;
- przed zmianą pobrano lokalną kopię konfiguracji i kodu.

Odczyt metadanych Cloud Functions i Cloud Build niezależnie potwierdził stan
`ACTIVE`, oba nowe konta oraz wskazany udany build. Nazwę rewizji i zachowanie
polityki Cloud Run potwierdzono na podstawie kontroli wykonanej podczas pilota.

Przycisk „Sprawdź przerwane przywracanie” wywołał
`getActiveRestaurantBackupOperation`, a nie pilotowaną funkcję. Log startu
kontenera po wdrożeniu także nie potwierdza wykonania handlera. Test
`getRestaurantBackupOperation` pozostaje do wykonania według procedury poniżej.

## Cel i granice pilota

Pierwszy etap przenosi tylko funkcję odczytową
`getRestaurantBackupOperation`:

- runtime: `gm-backup-runtime@gasteomanager---test.iam.gserviceaccount.com`;
- build: `gm-functions-build@gasteomanager---test.iam.gserviceaccount.com`;
- dane: wyłącznie uprawnienia Firestore potrzebne funkcji;
- transport callable pozostaje publicznie osiągalny, ale funkcja nadal wymaga
  aktywnego właściciela, potwierdzonego adresu e-mail, logowania nie starszego
  niż 5 minut, właściwej restauracji i identyfikatora operacji należącej do tej
  restauracji.

Nie są przenoszone pozostałe funkcje kopii, Scheduler ani Eventarc. Nie należy
jeszcze odbierać żadnej roli Default compute ani App Engine default.

`roles/datastore.user` daje dostęp do danych całej bazy Firestore. IAM nie
pozwala ograniczyć Firebase Admin SDK do samych kolekcji kopii. Zysk pilota
polega na odejściu tej funkcji od `Editor` oraz oddzieleniu wykonywania kodu od
budowania i od sekretów. Kontrola restauracji nadal musi pozostać w funkcji.

## Co jest trwałe, a co wymaga osobnej ścieżki wdrożenia

### Konto runtime

Firebase Functions SDK obsługuje opcję `serviceAccount`. W kodzie funkcji
zapisano `gm-backup-runtime@`; końcowe `@` powoduje rozwinięcie nazwy do konta
w projekcie docelowym. Firebase CLI 15.28.2 przekazuje tę wartość do
`serviceConfig.serviceAccountEmail`. Kolejne wdrożenie tej funkcji przez
Firebase CLI zachowa więc deklarowane konto runtime.

Nie wolno wdrażać tej wersji do innego projektu, zanim konto o tej nazwie i
właściwych rolach nie zostanie tam przygotowane. Produkcja nie jest częścią
pilota.

### Konto build

Cloud Run functions obsługuje `buildConfig.serviceAccount`, a oficjalne
`gcloud functions deploy` udostępnia flagę `--build-service-account`. Używany
Firebase CLI 15.28.2 nie przenosi tego pola z konfiguracji projektu do
`buildConfig`. Nie ma go również w `firebase.json`.

Dlatego dla tej jednej funkcji bezpiecznym, powtarzalnym procesem pilota jest
`gcloud functions deploy` z jawnymi flagami `--service-account` i
`--build-service-account`. Zwykły `firebase deploy --only
functions:getRestaurantBackupOperation` nie może być używany jako proces
pilota, dopóki po kontrolnym ponownym wdrożeniu nie zostanie potwierdzone, że
nie zmienia konta build. Pozostałe Functions nadal mogą być wdrażane
dotychczasowym procesem.

W aktualnej wersji CLI aktualizacja istniejącej funkcji nie dodaje
`buildConfig.serviceAccount` do swojej konfiguracji ani maski aktualizacji.
Może to pozostawić ustawienie wprowadzone przez `gcloud`, ale nie jest to
deklaratywna gwarancja Firebase. Utworzenie funkcji od nowa, zmiana wersji CLI
albo zmiana sposobu wdrażania mogłyby ponownie wybrać konto domyślne.

Dlatego obowiązują trzy zabezpieczenia:

1. tę funkcję wdrażamy wyłącznie udokumentowanym poleceniem `gcloud` z
   obiema flagami kont;
2. przed wdrożeniem uruchamiamy `tests/functionIdentityConfig.test.js`, który
   pilnuje deklaracji runtime i wykryje zmianę zachowania używanego Firebase
   CLI dotyczącą konta build;
3. po każdym wdrożeniu odczytujemy `serviceConfig.serviceAccountEmail`,
   `buildConfig.serviceAccount` i konto najnowszego buildu. Niezgodność
   zatrzymuje dalsze wdrożenia.

Na komputerze używanym do przygotowania tego planu `gcloud` nie jest
zainstalowany. Polecenia należy wykonać później z Google Cloud SDK albo w
Cloud Shell. Nie zostały wykonane w ramach przygotowania.

### Scheduler i Eventarc

Google Cloud pozwala wskazać osobne konto wywołujące dla triggera Eventarc i
tokena OIDC Schedulera. Firebase CLI 15.28.2 przy wdrożeniu funkcji zdarzeniowej
lub harmonogramowej wykorzystuje jednak `serviceAccount` endpointu także jako
tożsamość triggera/joba. Ręczna zmiana w konsoli nie jest więc trwałą
konfiguracją względem kolejnego wdrożenia Firebase.

Pilotażowa funkcja jest callable HTTP i nie ma triggera Eventarc ani zadania
Scheduler. Rozdzielenie tych tożsamości dla pozostałych funkcji wymaga
osobnego etapu i deklaratywnego procesu wdrażania.

## 1. Zapis stanu przed zmianą

Polecenia PowerShell zapisują konfigurację w lokalnym `output/`. Tego katalogu
nie należy dodawać do repozytorium.

```powershell
New-Item -ItemType Directory -Force -Path .\output\iam-pilot-before

gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format=json |
  Out-File -Encoding utf8 .\output\iam-pilot-before\function.json

gcloud functions get-iam-policy getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format=json |
  Out-File -Encoding utf8 .\output\iam-pilot-before\function-iam.json

$RunService = gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format="value(serviceConfig.service)"
$RunServiceName = Split-Path $RunService -Leaf
gcloud run services get-iam-policy $RunServiceName --region=europe-west1 --project=gasteomanager---test --format=json |
  Out-File -Encoding utf8 .\output\iam-pilot-before\run-service-iam.json

gcloud projects get-iam-policy gasteomanager---test --format=json |
  Out-File -Encoding utf8 .\output\iam-pilot-before\project-iam.json

gcloud iam service-accounts get-iam-policy 387718743739-compute@developer.gserviceaccount.com --project=gasteomanager---test --format=json |
  Out-File -Encoding utf8 .\output\iam-pilot-before\default-compute-iam.json

$BuildName = gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format="value(buildConfig.build)"
$BuildId = Split-Path $BuildName -Leaf
gcloud builds describe $BuildId --region=europe-west1 --project=gasteomanager---test --format=json |
  Out-File -Encoding utf8 .\output\iam-pilot-before\latest-build.json

gcloud artifacts repositories get-iam-policy gcf-artifacts --location=europe-west1 --project=gasteomanager---test --format=json |
  Out-File -Encoding utf8 .\output\iam-pilot-before\artifact-repository-iam.json
```

Przed dalszym krokiem należy odczytać pliki i potwierdzić:

- bieżące konto runtime oraz build;
- nazwę usługi Cloud Run i repozytorium Artifact Registry;
- obecność `allUsers` z `roles/run.invoker` w polityce usługi. Jest to
  transport wymagany przez callable; autoryzacja właściciela odbywa się
  dopiero wewnątrz funkcji.

Jeżeli repozytorium nie nazywa się `gcf-artifacts` albo transport nie ma
obecnego publicznego Invokera, należy zatrzymać pilota i dopasować polecenia do
zapisanego stanu zamiast zmieniać dostęp.

## 2. Utworzenie kont bez kluczy

```powershell
gcloud iam service-accounts create gm-backup-runtime --display-name="GastroManager backup runtime" --description="Runtime funkcji kopii zapasowej" --project=gasteomanager---test

gcloud iam service-accounts create gm-functions-build --display-name="GastroManager Functions build" --description="Konto budowania Cloud Run functions" --project=gasteomanager---test

gcloud iam service-accounts keys list --iam-account=gm-backup-runtime@gasteomanager---test.iam.gserviceaccount.com --managed-by=user --project=gasteomanager---test
gcloud iam service-accounts keys list --iam-account=gm-functions-build@gasteomanager---test.iam.gserviceaccount.com --managed-by=user --project=gasteomanager---test
```

Ostatnie dwa polecenia powinny zwrócić pustą listę. Nie należy wykonywać
`gcloud iam service-accounts keys create`.

## 3. Minimalne role runtime i build

Runtime pilota:

```powershell
gcloud projects add-iam-policy-binding gasteomanager---test --member="serviceAccount:gm-backup-runtime@gasteomanager---test.iam.gserviceaccount.com" --role="roles/datastore.user"
```

Konto build:

```powershell
gcloud projects add-iam-policy-binding gasteomanager---test --member="serviceAccount:gm-functions-build@gasteomanager---test.iam.gserviceaccount.com" --role="roles/logging.logWriter"

gcloud artifacts repositories add-iam-policy-binding gcf-artifacts --location=europe-west1 --project=gasteomanager---test --member="serviceAccount:gm-functions-build@gasteomanager---test.iam.gserviceaccount.com" --role="roles/artifactregistry.writer"

gcloud projects add-iam-policy-binding gasteomanager---test --member="serviceAccount:gm-functions-build@gasteomanager---test.iam.gserviceaccount.com" --role="roles/storage.objectViewer" --condition="expression=(resource.type == 'storage.googleapis.com/Object' && (resource.name.startsWith('projects/_/buckets/gcf-v2-sources-387718743739-europe-west1') || resource.name.startsWith('projects/_/buckets/gcf-v2-uploads-387718743739-europe-west1') || resource.name.startsWith('projects/_/buckets/run-sources-'))),title=gm_functions_build_sources,description=Odczyt zrodel Functions"
```

Nie należy nadawać kontu runtime `Editor`, dostępu do Secret Managera,
Eventarc Receiver ani Run Invoker. Funkcja ich nie używa. Konto build nie
otrzymuje dostępu do Firestore ani sekretów.

Google-managed service agents Cloud Functions, Cloud Build, Artifact Registry
i Cloud Run zachowują swoje obecne role. Dla kont w tym samym projekcie nie
jest potrzebne dodatkowe `Service Account Token Creator`, wymagane w
udokumentowanych konfiguracjach między projektami.

W wykonanym pilocie `roles/storage.objectViewer` nadano bezpośrednio na dwóch
rzeczywiście używanych bucketach zamiast projektowego bindingu warunkowego z
przykładu. Udany build potwierdził, że ten zakres wystarcza przy wykorzystaniu
dotychczasowego źródła Cloud Storage. Jeżeli późniejszy proces zacznie używać
innego bucketa, należy dodać wyłącznie ten konkretny zasób po odczytaniu
błędu, a nie przywracać rolę projektową.

## Najkrótszy test handlera bez przywracania danych

Test wykonuje tylko odczyt istniejącej operacji. Nie uruchamia importu,
rollbacku ani odzyskiwania i nie wymaga kopiowania tokenu Firebase:

1. Na komputerze zalogować się jako właściciel restauracji w testowym
   Hostingu i pozostawić aplikację odblokowaną.
2. Odczytowo w konsoli Firestore projektu `gasteomanager---test` wybrać jeden
   istniejący dokument z
   `restaurants/{restaurantId}/backupOperations/{operationId}`. Najlepiej użyć
   zakończonej operacji `completed` lub `rolled_back`. Skopiować tylko
   `restaurantId` i identyfikator dokumentu operacji.
3. W narzędziach deweloperskich tej samej karty wykonać lokalnie:

   ```js
   localStorage.setItem(
     'gastromanager:backup-recovery:<RESTAURANT_ID>',
     '<OPERATION_ID>'
   )
   location.reload()
   ```

   Jest to wyłącznie zapis lokalny w przeglądarce. Nie zapisuje danych w
   Firestore i nie ujawnia tokenu logowania.
4. Wejść w **Ustawienia → Kopia danych aplikacji**. Powinna pojawić się
   sekcja „Sprawdź wynik poprzedniego przywracania”. Wybrać **Sprawdź stan
   operacji** i potwierdzić hasło właściciela.
5. To przejście wywołuje dokładnie `getRestaurantBackupOperation`. Poprawny
   wynik pokazuje stan istniejącej operacji. W logach funkcji powinno pojawić
   się nowe wywołanie po czasie kliknięcia, bez błędu IAM.
6. Po teście usunąć jedynie lokalny znacznik, jeżeli aplikacja nie zrobiła
   tego sama:

   ```js
   localStorage.removeItem(
     'gastromanager:backup-recovery:<RESTAURANT_ID>'
   )
   ```

Nie należy wywoływać endpointu bezpośrednim `fetch`, kopiować nagłówków Auth
ani tworzyć nowej operacji tylko dla tego testu. Błędny lub obcy
`operationId` nie jest testem poprawnego odczytu i powinien zakończyć się
odmową albo `not-found`.

## 4. Uprawnienia osoby wdrażającej

Tożsamość wdrażająca potrzebuje uprawnienia do aktualizacji Functions oraz
`iam.serviceAccounts.actAs` na obu nowych kontach. `Service Account User`
nadajemy na konkretnych kontach, nie na całym projekcie:

```powershell
gcloud iam service-accounts add-iam-policy-binding gm-backup-runtime@gasteomanager---test.iam.gserviceaccount.com --member="user:<EMAIL_WDRAZAJACEGO>" --role="roles/iam.serviceAccountUser" --project=gasteomanager---test

gcloud iam service-accounts add-iam-policy-binding gm-functions-build@gasteomanager---test.iam.gserviceaccount.com --member="user:<EMAIL_WDRAZAJACEGO>" --role="roles/iam.serviceAccountUser" --project=gasteomanager---test
```

Jeżeli osoba nie ma już prawa wdrażania Functions, administrator może nadać
jej `roles/cloudfunctions.developer` w `gasteomanager---test` albo węższą rolę
niestandardową. Nie należy nadawać `Editor` tylko po to, aby ominąć błąd
wdrożenia. Zmiana polityki publicznego Invokera wymaga osobnego
`run.services.setIamPolicy`; pilot ma zachować zapisaną politykę, a nie
przebudowywać ją.

## 5. Wdrożenie tylko funkcji pilotażowej

Polecenie jest jawne i nie zmienia pozostałych Functions. Parametry odpowiadają
obecnej konfiguracji funkcji. `--allow-unauthenticated` wolno pozostawić tylko
po potwierdzeniu w zapisanej polityce, że callable już ma publiczny transport.

```powershell
gcloud functions deploy getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --runtime=nodejs22 --source=functions --entry-point=getRestaurantBackupOperation --trigger-http --memory=512Mi --timeout=540s --min-instances=0 --max-instances=1 --concurrency=1 --service-account=gm-backup-runtime@gasteomanager---test.iam.gserviceaccount.com --build-service-account=projects/gasteomanager---test/serviceAccounts/gm-functions-build@gasteomanager---test.iam.gserviceaccount.com --allow-unauthenticated
```

Samo publiczne wywołanie transportu nie daje dostępu do danych. Handler nadal
wywołuje `assertFreshOwner` przed odczytem operacji. Nie należy dodawać
osobnego publicznego endpointu ani omijać protokołu callable.

## 6. Weryfikacja po wdrożeniu

```powershell
gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format="yaml(name,state,serviceConfig.serviceAccountEmail,buildConfig.serviceAccount,buildConfig.build,serviceConfig.uri)"

$BuildName = gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format="value(buildConfig.build)"
$BuildId = Split-Path $BuildName -Leaf
gcloud builds describe $BuildId --region=europe-west1 --project=gasteomanager---test --format="yaml(id,status,serviceAccount,createTime,finishTime)"

$RunService = gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format="value(serviceConfig.service)"
$RunServiceName = Split-Path $RunService -Leaf
gcloud run services get-iam-policy $RunServiceName --region=europe-west1 --project=gasteomanager---test --format=json |
  Out-File -Encoding utf8 .\output\iam-pilot-before\run-service-iam-after.json
```

Należy potwierdzić:

1. stan funkcji `ACTIVE`;
2. runtime `gm-backup-runtime@...`;
3. najnowszy build `gm-functions-build@...`;
4. identyczną dostępność transportu callable przed i po wdrożeniu;
5. poprawny odczyt własnej operacji przez właściciela ze świeżym logowaniem;
6. odmowę dla innej restauracji, nie-właściciela, starego logowania i obcego
   identyfikatora operacji;
7. brak błędów IAM w logach funkcji.

Po pilocie należy wykonać jeszcze jedno kontrolne wdrożenie tą samą komendą
i ponownie potwierdzić konto najnowszego buildu. To sprawdza trwałość
przyjętego procesu, a nie tylko pojedynczej rewizji.

## 7. Powrót do poprzedniej konfiguracji

W razie problemu należy najpierw przywrócić funkcję do wcześniejszych kont,
nie odbierając jeszcze ról nowym kontom:

```powershell
gcloud functions deploy getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --runtime=nodejs22 --source=functions --entry-point=getRestaurantBackupOperation --trigger-http --memory=512Mi --timeout=540s --min-instances=0 --max-instances=1 --concurrency=1 --service-account=387718743739-compute@developer.gserviceaccount.com --build-service-account=projects/gasteomanager---test/serviceAccounts/387718743739-compute@developer.gserviceaccount.com --allow-unauthenticated
```

Jeżeli polityka transportu różni się od zapisanej, przywraca ją osobno:

```powershell
$RunService = gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format="value(serviceConfig.service)"
$RunServiceName = Split-Path $RunService -Leaf
gcloud run services set-iam-policy $RunServiceName .\output\iam-pilot-before\run-service-iam.json --region=europe-west1 --project=gasteomanager---test
```

Po sprawdzeniu działania można usunąć wyłącznie role nadane w pilocie.
Nie należy usuwać kont, dopóki nie zostanie wyjaśniona przyczyna problemu.
Nie odbieramy w tym etapie `Editor` Default compute ani App Engine default.

## Pierwszy krok w projekcie testowym

Uruchomić wyłącznie sekcję **1. Zapis stanu przed zmianą**, przejrzeć
zapisane pliki i potwierdzić aktualne konto runtime, konto buildu, repozytorium
oraz niezmienianą politykę publicznego transportu callable. Dopiero po tym
tworzyć nowe konta.
