# Środowiska Firebase GastroManagera

Data aktualizacji: 18 listopada 2026 r.

## Stały podział projektów

| Rola | Project ID | Zasada |
| --- | --- | --- |
| Rozwój i testy | `project-479adea6-3e19-4075-af7` | jedyny cel `dev:test`, testowych wdrożeń, backfillu i cleanupu |
| Aplikacja główna | `gasteomanager---test` | projekt chroniony; Hosting wyłącznie `gastromanager-app` |
| Stara produkcja | `gastromanager-ddcc9` | projekt chroniony i nietykany |
| Emulatory | `demo-gastromanager` | wyłącznie lokalne Auth, Firestore i Functions |

`.firebaserc` domyślnie wskazuje development, ale każde polecenie wdrożenia
nadal musi podawać jawny projekt. Wspólna polityka w
`src/utils/firebaseProjectPolicy.js` blokuje oba chronione projekty w skryptach
rozwojowych. Nie jest to zabezpieczenie przed ręcznym użyciem surowego
`firebase deploy --project ...`; do codziennej pracy należy używać skryptów z
`package.json`.

## Przygotowanie nowego projektu rozwojowego

Poniższe czynności trzeba wykonać świadomie w konsoli Firebase/Google Cloud.
Nie kopiujemy użytkowników Auth, restauracji, sesji, urządzeń, sekretów ani
danych z pozostałych projektów.

1. **Rozliczenia i region.** Podłącz osobne konto rozliczeniowe w planie Blaze.
   Ustaw alerty budżetowe. Cloud Functions 2. generacji, Cloud Build, Artifact
   Registry, Eventarc, Scheduler i Secret Manager mogą generować koszty — nie
   ma gwarancji zerowego rachunku. Utwórz Firestore w trybie Native w
   **`europe-central2`**. Functions pozostają w **`europe-west1`**, zgodnie z
   obecną aplikacją. Tego rozdzielenia nie zmieniamy przy tworzeniu development.
2. **Aplikacja Web.** Zarejestruj nową aplikację Web. Skopiuj wyłącznie jej
   publiczną konfigurację do ignorowanego `.env.test.local`, na podstawie
   `.env.test.example`. `VITE_FIREBASE_PROJECT_ID` musi pozostać równy
   `project-479adea6-3e19-4075-af7`.
3. **Authentication.** Włącz Email/Password. Ustaw politykę hasła Require:
   minimum 8 znaków, mała i wielka litera, cyfra oraz znak specjalny. Włącz
   ochronę przed enumeracją adresów. Po uruchomieniu Hostingu dodaj wyłącznie
   jego domenę do Authorized domains i skonfiguruj szablony e-maili dla nowego
   środowiska.
4. **Firestore.** Utwórz pustą bazę w trybie produkcyjnym. Nie wprowadzaj danych
   ręcznie. Później wdroż reguły i indeksy ze skryptów repozytorium, następnie
   uruchom testy izolacji dwóch fikcyjnych restauracji.
5. **Hosting.** Na początek wystarczy domyślna witryna nowego projektu. Jej
   Adres developmentu wpisz jako
   `VITE_PUBLIC_APP_URL=https://project-479adea6-3e19-4075-af7.web.app` w
   `.env.test.local`. Skrypt builda odrzuca domenę aplikacji głównej oraz każde
   inne pochodzenie. Sprawdza także zmienną procesu, ponieważ Vite nadaje jej
   pierwszeństwo przed plikiem `.env.test.local`.
   Build kontrolny: `npm.cmd run build:test:hosting`; późniejsze wdrożenie tylko
   przez `npm.cmd run deploy:development:hosting`. Skrypt wdrożenia zawsze sam
   wykonuje świeży build development, aby nie opublikować omyłkowo innego
   katalogu `dist`.
6. **Functions.** Kod używa Node 22 i regionu `europe-west1`. Najpierw włącz
   wymagane API (Cloud Functions, Cloud Run, Cloud Build, Artifact Registry,
   Eventarc, Scheduler i Secret Manager). Funkcje inne niż pilot wdraża skrypt
   `deploy:development:functions`. `getRestaurantBackupOperation` wdrażaj
   osobno przez `gcloud functions deploy`, z bieżącego katalogu `functions`,
   runtime `gm-backup-runtime` i build `gm-functions-build`.
   Triggery Firestore nie mają w kodzie ręcznie wpisanej lokalizacji Eventarc.
   Firebase CLI odczytuje lokalizację bazy i tworzy ich triggery Eventarc w
   `europe-central2`, ponieważ trigger Firestore musi znajdować się w tym samym
   regionie co baza. Usługa wykonująca funkcję pozostaje w `europe-west1`.
   Taka konfiguracja jest obsługiwana, ale oznacza międzyregionalne wywołanie,
   więc może zwiększać opóźnienie i koszt. Po wdrożeniu trzeba odczytowo
   potwierdzić osobno region triggera i region usługi dla:
   `deliverNotificationEvent`, `cleanupNotificationsAfterDeviceRemoval`,
   `cleanupNotificationsAfterMembershipRemoval` oraz
   `cleanupNotificationsAfterMembershipBlocked`.
7. **IAM pilota.** Utwórz konta bez kluczy:
   `gm-backup-runtime@project-479adea6-3e19-4075-af7.iam.gserviceaccount.com`
   i `gm-functions-build@project-479adea6-3e19-4075-af7.iam.gserviceaccount.com`.
   Runtime potrzebuje obecnie `roles/datastore.user`. Konto build otrzymuje
   `roles/logging.logWriter`, `roles/artifactregistry.writer` ograniczone do
   repozytoriów builda oraz `roles/storage.objectViewer` ograniczone warunkiem
   do bucketów źródeł. Osoba wdrażająca potrzebuje `Service Account User` na
   obu kontach. Nie nadawaj roli Editor i nie twórz kluczy.
8. **Powiadomienia.** Wygeneruj nową parę Web Push/VAPID dla development.
   Publiczny klucz umieść w `.env.test.local`. `WEB_PUSH_PUBLIC_KEY`,
   `WEB_PUSH_PRIVATE_KEY` i `WEB_PUSH_SUBJECT` ustaw jako nowe sekrety projektu;
   nie kopiuj sekretów produkcyjnych. Po wdrożeniu sprawdź PWA na HTTPS,
   Eventarc oraz wszystkie trzy triggery sprzątania.
9. **Scheduler i retencja.** Wdrożenie
   `cleanupCompletedBackupOperations` tworzy zadanie Scheduler. Sprawdź jego
   region, konto wywołujące i pierwsze wykonanie odczytowo. Nie uruchamiaj
   cleanupu na danych z innego projektu.

Oficjalne punkty odniesienia: [Firestore — tworzenie i lokalizacja](https://firebase.google.com/docs/firestore/quickstart),
[regiony Functions](https://firebase.google.com/docs/functions/locations),
[lokalizacje Eventarc](https://cloud.google.com/eventarc/docs/locations),
[własne konto build Functions](https://cloud.google.com/functions/docs/building),
[Firebase Auth — hasła i ochrona przed enumeracją](https://firebase.google.com/docs/auth/web/password-auth),
[Web Push i VAPID](https://firebase.google.com/docs/cloud-messaging/web/get-started).

## Polecenia po ręcznym przygotowaniu usług

Z katalogu `D:\Projekty\zamawiarka`, dopiero po uzupełnieniu
`.env.test.local`:

```powershell
npm.cmd run check:test-config
npm.cmd run deploy:test:rules
npm.cmd run deploy:development:indexes
npm.cmd run deploy:development:functions
npm.cmd run deploy:development:hosting
```

## Uprawnienia builda Functions w development

Firebase CLI 15.35.0 nie przekazuje niestandardowego konta build dla zwykłego
`firebase deploy --only functions`. W obecnej procedurze te buildy używają więc
`42072147471-compute@developer.gserviceaccount.com`. Nieudany build
`dba07efa-2575-4088-a331-fc22dc3e96d7` zakończył się w `gcs-fetcher`, ponieważ
to konto nie miało jawnego odczytu archiwum w
`gcf-v2-sources-42072147471-europe-west1`; nie miało też
`roles/logging.logWriter`, stąd brak użytecznych logów. Pilot
`getRestaurantBackupOperation` pozostaje wyjątkiem wdrażanym przez `gcloud` z
`gm-functions-build`.

Minimalna konfiguracja bez `Editor` dla funkcji wdrażanych przez Firebase CLI:

- `roles/logging.logWriter` dla domyślnego konta Compute na poziomie projektu;
- `roles/artifactregistry.writer` tylko na używanym repozytorium
  `gcf-artifacts` w `europe-west1`;
- `roles/storage.objectViewer` tylko na bucketach źródeł używanych przez build:
  `gcf-v2-sources-42072147471-europe-west1` oraz — jeżeli istnieje —
  `gcf-v2-uploads-42072147471.europe-west1.cloudfunctions.appspot.com`;
- `roles/datastore.user` na poziomie projektu, ponieważ to samo konto jest
  obecnie również runtime pozostałych Functions korzystających z Firestore;
- `roles/secretmanager.secretAccessor` wyłącznie na trzech sekretach Web Push
  dla funkcji `deliverNotificationEvent`.

Istniejących `roles/eventarc.eventReceiver` i `roles/run.invoker` nie należy
usuwać. Powyższy wariant nie daje roli Editor. Rozdzielenie runtime wszystkich
pozostałych funkcji na kolejne dedykowane konto może być następnym etapem;
nie jest potrzebne do naprawy obecnego builda.

Polecenia do wykonania później, po sprawdzeniu każdego zasobu:

```powershell
$ProjectId = 'project-479adea6-3e19-4075-af7'
$ProjectNumber = '42072147471'
$ComputeSa = "$ProjectNumber-compute@developer.gserviceaccount.com"
$ComputeMember = "serviceAccount:$ComputeSa"
$Region = 'europe-west1'
$SourceBucket = "gs://gcf-v2-sources-$ProjectNumber-$Region"
$UploadBucket = "gs://gcf-v2-uploads-$ProjectNumber.$Region.cloudfunctions.appspot.com"

# Odczyt stanu przed zmianą
gcloud projects get-iam-policy $ProjectId --format=json
gcloud artifacts repositories get-iam-policy gcf-artifacts `
  --location=$Region --project=$ProjectId --format=json
gcloud storage buckets get-iam-policy $SourceBucket --format=json
gcloud storage buckets describe $UploadBucket --format=json

# Minimalne role builda Firebase CLI
gcloud projects add-iam-policy-binding $ProjectId `
  --member=$ComputeMember --role=roles/logging.logWriter
gcloud artifacts repositories add-iam-policy-binding gcf-artifacts `
  --location=$Region --project=$ProjectId `
  --member=$ComputeMember --role=roles/artifactregistry.writer
gcloud storage buckets add-iam-policy-binding $SourceBucket `
  --member=$ComputeMember --role=roles/storage.objectViewer

# Wykonaj tylko jeżeli wcześniejsze describe potwierdzi istnienie bucketa.
gcloud storage buckets add-iam-policy-binding $UploadBucket `
  --member=$ComputeMember --role=roles/storage.objectViewer

# Uprawnienie runtime do Firestore
gcloud projects add-iam-policy-binding $ProjectId `
  --member=$ComputeMember --role=roles/datastore.user

# Sekrety: trzy osobne, wąskie bindingi
gcloud secrets add-iam-policy-binding WEB_PUSH_PUBLIC_KEY `
  --project=$ProjectId --member=$ComputeMember `
  --role=roles/secretmanager.secretAccessor
gcloud secrets add-iam-policy-binding WEB_PUSH_PRIVATE_KEY `
  --project=$ProjectId --member=$ComputeMember `
  --role=roles/secretmanager.secretAccessor
gcloud secrets add-iam-policy-binding WEB_PUSH_SUBJECT `
  --project=$ProjectId --member=$ComputeMember `
  --role=roles/secretmanager.secretAccessor
```

Następnie najpierw wdrożyć brakujący indeks, potem ponowić Functions:

```powershell
npm.cmd run deploy:development:indexes
npm.cmd run deploy:development:functions

gcloud functions describe getPlatformAdminContext `
  --gen2 --region=europe-west1 `
  --project=project-479adea6-3e19-4075-af7 `
  --format="yaml(name,state,serviceConfig.service,serviceConfig.serviceAccountEmail,buildConfig.build)"
```

Skrypt zbiorczy przerywa pracę przy niezerowym kodzie Firebase CLI, a po
pozornie udanym deployu wykonuje dodatkowo `functions:list --json`. Wymaga
stanu `ACTIVE` i obecności każdej funkcji z listy; `FAILED` albo brak usługi
jest jednoznacznym błędem procedury. Sam stan `ACTIVE` nie potwierdza jednak,
że przeglądarka może wywołać callable. Dlatego po wdrożeniu skrypt dodatkowo:

1. nadaje `allUsers` wyłącznie rolę `roles/run.invoker` na usługach Cloud Run
   odpowiadających callable wdrażanym przez Firebase CLI;
2. ponownie odczytuje politykę każdej z tych usług;
3. wykonuje preflight CORS pod adresem używanym przez klienta Firebase;
4. przerywa procedurę, gdy funkcja jest tylko `ACTIVE`, ale polityka lub CORS
   nie pozwalają na wywołanie.

Zamknięta lista obejmuje callable panelu administratora, kopii zapasowej oraz
zapisu dyspozycji. Nie obejmuje triggerów Eventarc ani
`cleanupCompletedBackupOperations`; ich wywołującymi pozostają odpowiednio
Eventarc i Scheduler. Publiczny transport callable nie zastępuje autoryzacji
aplikacyjnej. Handlery nadal sprawdzają Firebase Auth, rolę administratora,
właściciela lub pracownika, restaurację, urządzenie i zakres operacji.

Źródłem obecnego problemu jest rozdzielenie wdrożenia usługi i jej polityki
Cloud Run. `firebase-tools 15.35.0` próbuje ustawić publicznego invokera przy
tworzeniu callable, lecz przy aktualizacji funkcji 2. generacji nie naprawia
brakującej polityki `callableTrigger`. Funkcja może więc mieć stan `ACTIVE` i
jednocześnie zwracać 403 już dla preflightu, zanim żądanie dotrze do kodu.
Konto wykonujące wdrożenie musi mieć `run.services.setIamPolicy` na tych
usługach (np. przez `roles/run.admin` lub węższą rolę niestandardową); błąd tego
kroku nie może być ignorowany.

Pilot `getRestaurantBackupOperation` nie znajduje się na liście funkcji
wdrażanych przez `deploy:development:functions` i zachowuje osobne konto
build/runtime. Jego polecenie `gcloud functions deploy` nadal zawiera
`--allow-unauthenticated`. Wspólna kontrola wszystkich callable obejmuje jednak
także pilota i sprawdza jego IAM bez zmiany kont.

### Naprawa i kontrola transportu callable w development

Odczytowa kontrola wykonana 18 listopada 2026 r. potwierdziła, że wszystkie
callable mają stan `ACTIVE`, ale tylko dwie mają kompletny publiczny transport:
`getPlatformAdminContext` (naprawiona ręcznie) oraz
`getRestaurantBackupOperation` (pilot wdrożony z
`--allow-unauthenticated`). Brakuje bindingu `allUsers -> roles/run.invoker`
dla pozostałych 12 funkcji:

- `listPlatformRestaurants`, `createPlatformRestaurant`,
  `resendRestaurantOwnerInvitation`, `getRestaurantOwnerInvitation`,
  `acceptRestaurantOwnerInvitation`, `setPlatformRestaurantStatus`;
- `createRestaurantBackup`, `previewRestaurantBackup`,
  `restoreRestaurantBackup`, `recoverRestaurantBackup`,
  `getActiveRestaurantBackupOperation`;
- `saveEmployeeAvailability`.

Brak bindingu wyjaśnia 403 dla preflightu i błąd klienta `internal [0]`:
żądanie nie dociera do kodu callable, więc nie jest to błąd reguł CORS w
handlerze `listPlatformRestaurants`.

Poniższe polecenia dotyczą wyłącznie
`project-479adea6-3e19-4075-af7`. Pierwsze świadomie zmienia polityki Cloud Run
zamkniętej listy callable. Nie zmienia kodu, runtime ani kont build/runtime:

```powershell
Set-Location D:\Projekty\zamawiarka
npm.cmd run repair:development:callable-access
npm.cmd run check:development:callable-access
```

Pełne przyszłe wdrożenie zwykłych Functions wykonuje naprawę i kontrolę
automatycznie:

```powershell
npm.cmd run deploy:development:functions
```

Po osobnym wdrożeniu pilota należy ponownie uruchomić kontrolę wszystkich
callable:

```powershell
npm.cmd run check:development:callable-access
```

Kontrola kończy się powodzeniem dopiero po potwierdzeniu trzech warunków dla
każdej callable: stan `ACTIVE`, `allUsers` w `roles/run.invoker` właściwej
usługi Cloud Run oraz prawidłowy preflight CORS. Nie wysyła tokenów ani danych
użytkownika i nie uruchamia logiki biznesowej handlera.

Pilot nie znajduje się na liście funkcji wdrażanych przez
`deploy:development:functions`. Jego osobne polecenie trzeba zbudować po
odczytaniu numeru projektu, nazw bucketów źródłowych i repozytoriów Artifact
Registry w nowym projekcie. Nie należy kopiować tych wartości z projektu
głównego.

Po utworzeniu i sprawdzeniu obu kont IAM wdrożenie pilota z **bieżącego kodu**
ma następującą postać (to polecenie nie jest wykonywane automatycznie):

```powershell
$ProjectId = 'project-479adea6-3e19-4075-af7'
gcloud functions deploy getRestaurantBackupOperation `
  --gen2 `
  --region=europe-west1 `
  --project=$ProjectId `
  --runtime=nodejs22 `
  --source=functions `
  --entry-point=getRestaurantBackupOperation `
  --trigger-http `
  --memory=512Mi `
  --timeout=540s `
  --min-instances=0 `
  --max-instances=1 `
  --concurrency=1 `
  --service-account="gm-backup-runtime@$ProjectId.iam.gserviceaccount.com" `
  --build-service-account="projects/$ProjectId/serviceAccounts/gm-functions-build@$ProjectId.iam.gserviceaccount.com" `
  --allow-unauthenticated
```

Publiczny transport jest wymagany przez Firebase callable; autoryzacja
właściciela, restauracji i operacji pozostaje w handlerze. Po wdrożeniu trzeba
odczytowo potwierdzić oba konta w konfiguracji funkcji i jej najnowszego builda.

## Osobna publikacja aplikacji głównej

Projekt główny nie korzysta z `.env.test.local`. Przygotuj ignorowany
`.env.main.local` na podstawie `.env.main.example`. Publikacja ma jeden jawny,
odseparowany skrypt:

```powershell
npm.cmd run deploy:main:hosting
```

Skrypt najpierw buduje klienta z `.env.main.local`, a potem publikuje tylko
target `hosting:gastromanager-app` z pliku
`firebase.hosting.gastromanager-app.json`. Nie wdraża Functions, reguł ani
indeksów i nie może zmienić kont runtime/build pilota.

## Następny krok

W konsoli nowego projektu utworzyć **Firestore w `europe-central2` oraz
aplikację Web**, a następnie wypełnić lokalny `.env.test.local` jej publiczną
konfiguracją. Dopiero wtedy uruchomić `npm.cmd run check:test-config`; nie
wdrażać jeszcze żadnej usługi.
