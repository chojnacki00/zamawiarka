# A3 — procedura wdrożenia do projektu testowego

Data przygotowania: 6 listopada 2026 r.
Projekt docelowy: wyłącznie `gasteomanager---test`
Gałąź robocza: `fix/security-dependencies`

Ta procedura nie obejmuje produkcji, reguł Firestore, indeksów, Storage ani
Authentication. Nie używa domyślnego aliasu Firebase. Nie należy wykonywać
zbiorczego `firebase deploy --only functions`, ponieważ
`getRestaurantBackupOperation` ma pilotażowe, dedykowane konta runtime i build.

## 1. Rzeczywisty zakres zmian zależności

Aktualizacja nie istnieje wyłącznie w `node_modules`:

- `package.json` zapisuje nowe wymagane wersje `firebase`, `vue`,
  `@vitejs/plugin-vue`, `vite` i `firebase-tools`;
- `package-lock.json` blokuje pełne zaktualizowane drzewo klienta i narzędzi;
- `functions/package-lock.json` blokuje poprawione zależności przechodnie
  Functions: `body-parser@2.4.0` i `qs@6.17.1`;
- `functions/package.json` nie wymaga zmiany: bezpośrednie zależności
  `firebase-admin@^14.5.0`, `firebase-functions@^7.4.0` i
  `web-push@^3.6.7` pozostały aktualne, a poprawki dotyczą ich drzewa
  przechodniego;
- `src/App.vue` zawiera jedyną korektę zgodności z nowym Vite: komentarz HTML
  wewnątrz CSS zastąpiono komentarzem CSS;
- `docs/security-a3-dependency-audit.md` oraz
  `docs/security-audit-preproduction.md` opisują wyniki audytu.

`node_modules` nie jest śledzony przez Git. Aktualny `git diff` obejmuje też
wcześniejsze, niezależne prace (pilot IAM i kafelek Check lista) oraz lokalne
artefakty. Dlatego skrócone zestawienie „Edited 3 files” nie opisuje całego
stanu katalogu ani pełnego zakresu A3.

## 2. Dlaczego pilot nadal wymaga osobnego wdrożenia

Lokalnie zainstalowany `firebase-tools` ma wersję `15.35.0`. W jego schemacie
Functions i kodzie przygotowującym GCFv2 jest obsługiwane konto runtime
`serviceAccount`, lecz nie ma deklaracji ani opcji wdrożenia
`buildConfig.serviceAccount`. Test `tests/functionIdentityConfig.test.js`
potwierdza, że konfiguracja Firebase CLI zawiera konto runtime pilota, ale nie
zawiera konta build.

Dlatego:

- jedenaście pozostałych Functions można wdrożyć nazwanym, filtrowanym
  poleceniem Firebase CLI;
- `getRestaurantBackupOperation` trzeba wdrożyć osobno przez `gcloud functions
  deploy`, podając jawnie oba konta;
- źródłem pilota jest bieżący lokalny katalog `functions`, zawierający aktualny
  kod i `functions/package-lock.json` A3 — nie archiwum z pierwszego pilota.

Konto runtime jest wspieraną opcją kodu Firebase Functions:
<https://firebase.google.com/docs/functions/manage-functions#set_a_service_account>.
Konto build jest jawną opcją `gcloud functions deploy`:
<https://cloud.google.com/sdk/gcloud/reference/functions/deploy>.

## 3. Zmienne i kontrole lokalne

Wszystkie polecenia uruchamia się w PowerShell z
`D:\Projekty\zamawiarka`.

```powershell
Set-Location 'D:\Projekty\zamawiarka'

$ProjectId = 'gasteomanager---test'
$Region = 'europe-west1'
$PilotFunction = 'getRestaurantBackupOperation'
$PilotRuntime = 'gm-backup-runtime@gasteomanager---test.iam.gserviceaccount.com'
$PilotBuild = 'projects/gasteomanager---test/serviceAccounts/gm-functions-build@gasteomanager---test.iam.gserviceaccount.com'

$FirebaseFunctions = @(
  'cleanupCompletedBackupOperations',
  'cleanupNotificationsAfterDeviceRemoval',
  'cleanupNotificationsAfterMembershipBlocked',
  'cleanupNotificationsAfterMembershipRemoval',
  'createRestaurantBackup',
  'deliverNotificationEvent',
  'getActiveRestaurantBackupOperation',
  'previewRestaurantBackup',
  'recoverRestaurantBackup',
  'restoreRestaurantBackup',
  'saveEmployeeAvailability'
)

$AllFunctions = @($FirebaseFunctions) + $PilotFunction
$FunctionFilter = ($FirebaseFunctions | ForEach-Object { "functions:$_" }) -join ','
```

Odtworzenie zależności wyłącznie z lockfile'ów i kontrola wersji:

```powershell
npm.cmd ci
Push-Location .\functions
npm.cmd ci
Pop-Location

node -p "require('./node_modules/firebase-tools/package.json').version"
node -p "require('./functions/node_modules/body-parser/package.json').version"
node -p "require('./functions/node_modules/qs/package.json').version"
```

Oczekiwane wyniki: `15.35.0`, `2.4.0`, `6.17.1`. Inny wynik zatrzymuje
wdrożenie.

Kontrole przed wdrożeniem:

```powershell
npm.cmd run test
npm.cmd run test:emulators
node --test .\tests\functionIdentityConfig.test.js
npm.cmd run build:test:hosting
git diff --check
```

Build testowego Hostingu musi zakończyć się powodzeniem przed jakimkolwiek
wdrożeniem. Test tożsamości ma potwierdzić dedykowany runtime i brak
deklaratywnego konta build w Firebase CLI.

## 4. Zapis konfiguracji przed wdrożeniem

Ten etap jest odczytowy. Pliki trafiają do ignorowanego katalogu `output`.

```powershell
$Stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$BeforeDir = ".\output\a3-test-deploy-$Stamp-before"
$AfterDir = ".\output\a3-test-deploy-$Stamp-after"
New-Item -ItemType Directory -Force -Path $BeforeDir, $AfterDir | Out-Null

foreach ($Name in $AllFunctions) {
  gcloud functions describe $Name --gen2 --region=$Region --project=$ProjectId --format=json |
    Out-File -Encoding utf8 (Join-Path $BeforeDir "$Name-function.json")
  gcloud functions get-iam-policy $Name --gen2 --region=$Region --project=$ProjectId --format=json |
    Out-File -Encoding utf8 (Join-Path $BeforeDir "$Name-function-iam.json")

  $RunService = gcloud functions describe $Name --gen2 --region=$Region --project=$ProjectId --format='value(serviceConfig.service)'
  $RunServiceName = Split-Path $RunService -Leaf
  gcloud run services get-iam-policy $RunServiceName --region=$Region --project=$ProjectId --format=json |
    Out-File -Encoding utf8 (Join-Path $BeforeDir "$Name-run-iam.json")
}

gcloud eventarc triggers list --location=europe-central2 --project=$ProjectId --format=json |
  Out-File -Encoding utf8 (Join-Path $BeforeDir 'eventarc-triggers.json')

gcloud scheduler jobs list --location=$Region --project=$ProjectId --format=json |
  Out-File -Encoding utf8 (Join-Path $BeforeDir 'scheduler-jobs.json')

foreach ($Secret in @('WEB_PUSH_PUBLIC_KEY', 'WEB_PUSH_PRIVATE_KEY', 'WEB_PUSH_SUBJECT')) {
  gcloud secrets get-iam-policy $Secret --project=$ProjectId --format=json |
    Out-File -Encoding utf8 (Join-Path $BeforeDir "$Secret-iam.json")
}
```

Przed przejściem dalej należy sprawdzić pilota:

```powershell
$Pilot = gcloud functions describe $PilotFunction --gen2 --region=$Region --project=$ProjectId --format=json | ConvertFrom-Json
if ($Pilot.serviceConfig.serviceAccountEmail -ne $PilotRuntime) {
  throw "Nieoczekiwane konto runtime pilota: $($Pilot.serviceConfig.serviceAccountEmail)"
}
if ($Pilot.buildConfig.serviceAccount -ne $PilotBuild) {
  throw "Nieoczekiwane konto build pilota: $($Pilot.buildConfig.serviceAccount)"
}

$PilotRunServiceName = Split-Path $Pilot.serviceConfig.service -Leaf
$PilotRunPolicy = gcloud run services get-iam-policy $PilotRunServiceName --region=$Region --project=$ProjectId --format=json | ConvertFrom-Json
$PublicInvoker = $PilotRunPolicy.bindings | Where-Object {
  $_.role -eq 'roles/run.invoker' -and $_.members -contains 'allUsers'
}
if (-not $PublicInvoker) {
  throw 'Pilot nie ma oczekiwanej, istniejącej polityki publicznego transportu callable.'
}
```

Nie należy kontynuować, jeżeli konfiguracja różni się od powyższej. Procedura
nie nadaje i nie odbiera ról IAM.

## 5. Wdrożenie jedenastu Functions przez Firebase CLI

Polecenie jawnie pomija pilota i nie używa `--force`:

```powershell
& .\node_modules\.bin\firebase.cmd deploy `
  --only $FunctionFilter `
  --project $ProjectId `
  --non-interactive
```

Lista obejmuje wszystkie pozostałe Functions, ponieważ korzystają ze wspólnego
`functions/package-lock.json`. Wdrożenie pojedynczej z nich pozostawiłoby część
runtime'ów ze starym parserem HTTP.

Źródło zachowuje:

- region, limity instancji, pamięć, timeouty, concurrency i retry;
- typy callable, Scheduler i Eventarc oraz ich ścieżki;
- trzy referencje sekretów VAPID w `deliverNotificationEvent`;
- obecne konta runtime/triggerów pozostałych funkcji.

Jeżeli CLI zażąda włączenia deklaratywnego bezpieczeństwa, utworzenia nowego
konta, nadania nowej roli lub zmiany sekretu, wdrożenie należy przerwać i
wyjaśnić różnicę. Nie zatwierdzać takiej zmiany `--force`.

## 6. Osobne wdrożenie pilota z bieżącego źródła A3

Polecenie korzysta z lokalnego `functions/package-lock.json`, a nie z pobranego
wcześniej archiwum Cloud Storage:

```powershell
gcloud functions deploy getRestaurantBackupOperation `
  --gen2 `
  --region=europe-west1 `
  --project=gasteomanager---test `
  --runtime=nodejs22 `
  --source=.\functions `
  --entry-point=getRestaurantBackupOperation `
  --trigger-http `
  --memory=512Mi `
  --timeout=540s `
  --min-instances=0 `
  --max-instances=1 `
  --concurrency=1 `
  --service-account=gm-backup-runtime@gasteomanager---test.iam.gserviceaccount.com `
  --build-service-account=projects/gasteomanager---test/serviceAccounts/gm-functions-build@gasteomanager---test.iam.gserviceaccount.com `
  --allow-unauthenticated
```

`--allow-unauthenticated` jest dopuszczalne tutaj wyłącznie dlatego, że etap 4
potwierdził już istniejące `allUsers / roles/run.invoker`. To publiczny
transport protokołu callable; handler nadal wymaga właściciela, właściwej
restauracji i świeżego uwierzytelnienia. Pilot nie używa sekretów.

## 7. Weryfikacja Functions po wdrożeniu

```powershell
foreach ($Name in $AllFunctions) {
  gcloud functions describe $Name --gen2 --region=$Region --project=$ProjectId --format=json |
    Out-File -Encoding utf8 (Join-Path $AfterDir "$Name-function.json")
  gcloud functions get-iam-policy $Name --gen2 --region=$Region --project=$ProjectId --format=json |
    Out-File -Encoding utf8 (Join-Path $AfterDir "$Name-function-iam.json")

  $RunService = gcloud functions describe $Name --gen2 --region=$Region --project=$ProjectId --format='value(serviceConfig.service)'
  $RunServiceName = Split-Path $RunService -Leaf
  gcloud run services get-iam-policy $RunServiceName --region=$Region --project=$ProjectId --format=json |
    Out-File -Encoding utf8 (Join-Path $AfterDir "$Name-run-iam.json")
}

gcloud eventarc triggers list --location=europe-central2 --project=$ProjectId --format=json |
  Out-File -Encoding utf8 (Join-Path $AfterDir 'eventarc-triggers.json')

gcloud scheduler jobs list --location=$Region --project=$ProjectId --format=json |
  Out-File -Encoding utf8 (Join-Path $AfterDir 'scheduler-jobs.json')

foreach ($Secret in @('WEB_PUSH_PUBLIC_KEY', 'WEB_PUSH_PRIVATE_KEY', 'WEB_PUSH_SUBJECT')) {
  gcloud secrets get-iam-policy $Secret --project=$ProjectId --format=json |
    Out-File -Encoding utf8 (Join-Path $AfterDir "$Secret-iam.json")
}
```

Krytyczna kontrola pilota:

```powershell
gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format='yaml(name,state,buildConfig.runtime,serviceConfig.serviceAccountEmail,buildConfig.serviceAccount,buildConfig.build,serviceConfig.uri)'

$BuildName = gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format='value(buildConfig.build)'
$BuildId = Split-Path $BuildName -Leaf
gcloud builds describe $BuildId --region=europe-west1 --project=gasteomanager---test --format='yaml(id,status,serviceAccount,createTime,finishTime)'

$RunService = gcloud functions describe getRestaurantBackupOperation --gen2 --region=europe-west1 --project=gasteomanager---test --format='value(serviceConfig.service)'
$RunServiceName = Split-Path $RunService -Leaf
gcloud run services get-iam-policy $RunServiceName --region=europe-west1 --project=gasteomanager---test --format='yaml(bindings)'
```

Wymagane wyniki:

- funkcja `ACTIVE`, runtime `nodejs22`;
- `serviceConfig.serviceAccountEmail` = `gm-backup-runtime@...`;
- `buildConfig.serviceAccount` i konto najnowszego buildu =
  `gm-functions-build@...`;
- build `SUCCESS`;
- transport callable nadal ma `allUsers / roles/run.invoker`;
- triggery Eventarc, Scheduler, sekretne referencje i ich polityki nie zmieniły
  tożsamości ani zakresu;
- wszystkie pozostałe parametry runtime odpowiadają zapisanym plikom `before`.

Różnica poza nową rewizją, czasem i identyfikatorem buildu zatrzymuje dalsze
wdrożenie Hostingu do wyjaśnienia.

## 8. Wdrożenie Hostingu

Hosting wdraża się dopiero po zaliczeniu kontroli Functions:

```powershell
npm.cmd run build:test:hosting
& .\node_modules\.bin\firebase.cmd deploy `
  --only hosting `
  --project gasteomanager---test `
  --non-interactive
```

Nie dodawać do `--only` reguł, indeksów, Storage ani Functions.

## 9. Krótkie testy ręczne po wdrożeniu

1. **Hosting/PWA:** otworzyć testowy Hosting, potwierdzić logowanie, PIN,
   ekran główny, Grafik i eksport PDF; sprawdzić aktualizację Service Workera.
2. **Dyspozycje:** pracownik zapisuje dyspozycję w otwartym okresie, manager ją
   widzi; potwierdzić brak błędu funkcji `saveEmployeeAvailability`.
3. **Backup callable:** właściciel tworzy kopię i sprawdza plik; podgląd nie
   może zmieniać danych. Na istniejącej operacji wykonać odczyt przez
   `getRestaurantBackupOperation` i potwierdzić nowe wywołanie pilota bez błędu
   IAM. Przywracanie testować tylko na świadomie przygotowanych danych testowych.
4. **Powiadomienia:** na tymczasowym okresie/grafiku wywołać oba typy zdarzeń;
   sprawdzić historię, licznik oraz systemowy push. Potwierdzić stan
   `processed`/dostawy bez ujawniania subskrypcji.
5. **Publikacja grafiku:** opublikować, wycofać i ponownie opublikować grafik
   testowy; sprawdzić kalendarz pracownika i brak podwójnego zdarzenia tej samej
   publikacji.
6. **Sprzątanie:** na danych tymczasowego konta sprawdzić usunięcie subskrypcji
   po odłączeniu urządzenia/zablokowaniu członkostwa. Dla joba retencji
   potwierdzić zachowanie harmonogramu i pierwszy kolejny poprawny log; nie
   uruchamiać ręcznie na danych wymagających odzyskania.

## 10. Pozostałe wpisy audytu zależności

Po aktualizacji audyt nadal nie jest zerowy, ale pozostałe wpisy nie są obecnie
potwierdzonymi, osiągalnymi lukami runtime aplikacji:

- klient: `@grpc/grpc-js` pozostaje przechodnią zależnością Firestore w
  lockfile. Advisory dotyczy serwera gRPC/`getAuthContext`; zbudowany klient
  przeglądarkowy nie zawiera tego pakietu ani wskazanych symboli;
- Functions: `glob`/`minimatch`/`rimraf` nie są importowane ani wywoływane przez
  kod Functions, a `gaxios` używa `uuid.v4()` bez bufora, podczas gdy advisory
  `uuid` dotyczy innych funkcji i wariantu z buforem;
- narzędzia: wpisy `firebase-tools` oraz `vite-plugin-pwa`/`workbox-build`
  dotyczą środowiska builda, testów i wdrożeń, a nie bundla przeglądarkowego ani
  runtime Functions. Build powinien przetwarzać tylko zaufane repozytorium i
  konfigurację.

Nie oznacza to pełnego bezpieczeństwa ani akceptacji ryzyka. Pakiety trzeba
śledzić i ponownie audytować po oficjalnych aktualizacjach. Na podstawie
obecnego kodu i zbudowanych artefaktów żaden z pozostających wpisów nie stanowi
samodzielnej, konkretnej blokady produkcji. A3 pozostaje jednak niezakończone,
dopóki poprawione zależności nie zostaną wdrożone do testu i powyższy cykl nie
przejdzie. Inne blokady audytu przedprodukcyjnego (w tym A4, A5 oraz
konfiguracja produkcyjna) są niezależne od wyniku `npm audit`.
