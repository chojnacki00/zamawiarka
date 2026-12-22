# Terminale QR — runtime, IAM i zużycie zasobów

Dokument dotyczy wyłącznie developmentu `project-479adea6-3e19-4075-af7`.

## Wydzielony runtime

Konto `gm-terminal-auth-runtime` jest przeznaczone tylko dla funkcji:

- `approveWorkTimeQrTerminalActivation` — tworzy lub ponownie włącza konto Auth terminala i ustawia jego claims;
- `getWorkTimeQrTerminalActivationStatus` — podpisuje custom token po zatwierdzeniu terminala;
- `revokeWorkTimeQrTerminal` — blokuje konto Auth unieważnionego terminala;
- `deleteWorkTimeQrTerminal` — trwale unieważnia terminal i usuwa jego techniczne konto Auth.

Pozostałe callable terminali korzystają ze zwykłego runtime Czasu pracy. Globalna
inicjalizacja Firebase Admin pozostaje bez zmian. Konto podpisujące custom token
jest wykrywane automatycznie przez Admin SDK i jest kontem runtime funkcji
`getWorkTimeQrTerminalActivationStatus`.

## Minimalne uprawnienia

- projekt: `roles/datastore.user` i `roles/logging.logWriter` dla dedykowanego runtime;
- projektowa rola niestandardowa: `firebaseauth.users.create`,
  `firebaseauth.users.update`, `firebaseauth.users.get` i
  `firebaseauth.users.delete` dla dedykowanego
  runtime. Admin SDK po utworzeniu i aktualizacji automatycznie odczytuje
  wynikowy rekord użytkownika, dlatego samo `create` i `update` nie wystarcza;
- zasób konta usługowego: projektowa rola niestandardowa zawierająca wyłącznie
  `iam.serviceAccounts.signBlob`, nadana temu samemu kontu tylko na nim samym;
- zasób konta usługowego: `roles/iam.serviceAccountUser` dla konkretnej osoby
  wdrażającej, aby mogła dołączyć konto do czterech wskazanych Functions.

Nie są potrzebne role Editor, Owner ani Token Creator na poziomie projektu.

Planowane konto ma pełny adres:
`gm-terminal-auth-runtime@project-479adea6-3e19-4075-af7.iam.gserviceaccount.com`.
Konto wdrażające należy podać jawnie jako adres osoby wykonującej wdrożenie.

Przygotowane polecenia (nie zostały wykonane):

```powershell
$project = 'project-479adea6-3e19-4075-af7'
$runtimeName = 'gm-terminal-auth-runtime'
$runtime = "$runtimeName@$project.iam.gserviceaccount.com"
$deployer = 'user:<DEPLOYER_EMAIL>'
$authRoleId = 'gmWorkTimeTerminalAuthRuntime'
$authRole = "projects/$project/roles/$authRoleId"
$signerRoleId = 'gmServiceAccountBlobSigner'
$signerRole = "projects/$project/roles/$signerRoleId"

gcloud iam service-accounts create $runtimeName `
  --project=$project `
  --display-name='GastroManager Work Time Terminal Auth Runtime'

gcloud iam roles create $authRoleId `
  --project=$project `
  --title='GastroManager Work Time Terminal Auth Runtime' `
  --description='Tworzenie, blokowanie i ponowne wlaczanie kont Auth terminali QR' `
  --permissions='firebaseauth.users.create,firebaseauth.users.update,firebaseauth.users.get,firebaseauth.users.delete' `
  --stage=GA

gcloud iam roles create $signerRoleId `
  --project=$project `
  --title='GastroManager Service Account Blob Signer' `
  --description='Podpisywanie custom tokenow bez mintowania access tokenow' `
  --permissions='iam.serviceAccounts.signBlob' `
  --stage=GA

gcloud projects add-iam-policy-binding $project `
  --member="serviceAccount:$runtime" `
  --role='roles/datastore.user'

gcloud projects add-iam-policy-binding $project `
  --member="serviceAccount:$runtime" `
  --role='roles/logging.logWriter'

gcloud projects add-iam-policy-binding $project `
  --member="serviceAccount:$runtime" `
  --role=$authRole

gcloud iam service-accounts add-iam-policy-binding $runtime `
  --project=$project `
  --member="serviceAccount:$runtime" `
  --role=$signerRole

gcloud iam service-accounts add-iam-policy-binding $runtime `
  --project=$project `
  --member=$deployer `
  --role='roles/iam.serviceAccountUser'
```

Jeżeli rola została już utworzona według wcześniejszej instrukcji, przed
ponownym wdrożeniem funkcji trzeba uzupełnić ją bez zmiany pozostałych ról:

```powershell
gcloud iam roles update gmWorkTimeTerminalAuthRuntime `
  --project=project-479adea6-3e19-4075-af7 `
  --add-permissions=firebaseauth.users.get,firebaseauth.users.delete
```

Brak `firebaseauth.users.get` został potwierdzony w logach developmentu:
utworzenie konta mogło zostać wykonane, po czym `createUser()` kończyło się
`auth/insufficient-permission` podczas automatycznego odczytu. Ponowienie
wchodziło następnie w `updateUser()`, które również kończy się takim odczytem.
Kod zatwierdzania toleruje ten częściowy stan i po uzupełnieniu roli bezpiecznie
dokańcza tę samą aktywację.

`firebaseauth.users.delete` jest potrzebne wyłącznie do technicznego sprzątania
po trwałym usunięciu terminala. Ma zakres projektu, ponieważ Firebase
Authentication nie udostępnia nadania tego uprawnienia dla pojedynczego konta
użytkownika. Bez niego dokument terminala nadal natychmiast blokuje starą sesję
i kody QR, ale operacja pozostaje oznaczona jako wymagająca ponowienia sprzątania.

Trzy pierwsze role danych mają zakres projektu, ponieważ Firestore, Cloud Logging
i Firebase Authentication są zasobami projektowymi. Rola z samym `signBlob` oraz
Service Account User są związane wyłącznie z zasobem nowego konta usługowego.

## Zużycie przy wyświetlaniu QR

Każde wywołanie `createWorkTimeTerminalQrCode` nadal sprawdza restaurację,
blokadę dostępu i terminal. Daje to trzy odczyty Firestore oraz jeden zapis
nowego tokenu QR. `lastSeenAt` jest zapisywane najwyżej raz na pięć minut.
Zapis używa warunku na wersję dokumentu, dlatego równoległe żądania nie tworzą
kilku aktualizacji kontaktu w tym samym oknie czasu.

Kod jest odnawiany po 90 sekundach, a jego ważność wynosi 120 sekund. Grafika QR
powstaje lokalnie w przeglądarce. Licznik ważności aktualizuje tylko stan widoku
i nie wysyła żądań co sekundę.

Przy pracy przez 12 godzin dziennie terminal pobiera 480 kodów dziennie, czyli
14 400 kodów w ciągu 30 dni. Przy odnowieniu co 90 sekund zapis `lastSeenAt`
wypada co czwarte odnowienie, czyli około 3 600 razy miesięcznie. Razem daje to
około 18 000 zapisów miesięcznie na terminal: 14 400 dokumentów tokenów oraz
3 600 aktualizacji ostatniego kontaktu.

| Terminale | Odnowienia callable | Odczyty | Zapisy | Nowe dokumenty tokenów |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 14 400 | 43 200 | 18 000 | 14 400 |
| 3 | 43 200 | 129 600 | 54 000 | 43 200 |
| 5 | 72 000 | 216 000 | 90 000 | 72 000 |

Jeżeli terminal jest uruchamiany raz dziennie, `getWorkTimeQrTerminalContext`
dodaje 30 wywołań i 90 odczytów miesięcznie na terminal. Jego zapis kontaktu
korzysta z tego samego pięciominutowego limitu, więc zwykle zastępuje najbliższy
zapis odnowienia QR, a nie tworzy dodatkowego zapisu. Twarda górna granica
samej telemetrii przy dowolnej liczbie sprawdzeń wynosi 144 zapisy dziennie,
czyli 4 320 miesięcznie na stale działający terminal.

Podczas oczekiwania na zgodę żądania nie nakładają się. Kolejne sprawdzenie jest
planowane dopiero po zakończeniu poprzedniego, z odstępami 2, 3, 5, 8, 13, 20,
a następnie 30 sekund. Odpytywanie kończy się po zatwierdzeniu, wygaśnięciu,
anulowaniu, utracie połączenia lub opuszczeniu widoku. Stan oczekujący kosztuje
jeden odczyt aktywacji na wywołanie. Ostatnie zatwierdzone sprawdzenie kosztuje
dwa odczyty (aktywacja i terminal) oraz podpisanie custom tokenu.
Przy pełnych dziesięciu minutach oczekiwania bez zatwierdzenia daje to najwyżej
25 wywołań statusu zamiast około 300 wywołań przy stałym odstępie dwóch sekund.

## Automatyczne sprzątanie tokenów QR

Dokumenty w grupie kolekcji `workTimeQrTokens` mają `expiresAt` zapisane jako
Firestore `Timestamp`, czyli typ `Date and time` wymagany przez TTL. Polityka ma
dotyczyć całej grupy kolekcji o tej nazwie we wszystkich restauracjach. TTL jest
wyłącznie sprzątaniem: usuwanie zwykle następuje do 24 godzin po wygaśnięciu,
więc backend nadal sam sprawdza czas ważności i stan terminala przy użyciu kodu.

Włączenie wyłącznie w developmentzie, po utworzeniu wymaganych funkcji i reguł:

```powershell
gcloud firestore fields ttls update expiresAt `
  --collection-group=workTimeQrTokens `
  --database='(default)' `
  --enable-ttl `
  --project=project-479adea6-3e19-4075-af7

gcloud firestore fields ttls list `
  --collection-group=workTimeQrTokens `
  --database='(default)' `
  --project=project-479adea6-3e19-4075-af7
```

Włączenie polityki może trwać co najmniej kilkanaście minut. Usunięcia TTL są
rozliczane jak operacje usunięcia dokumentu, więc przy stałym ruchu ich liczba
docelowo odpowiada liczbie tworzonych tokenów: 14 400, 43 200 lub 72 000
miesięcznie odpowiednio dla 1, 3 lub 5 terminali. Uruchomienie TTL nad istniejącą
grupą usuwa także wcześniejsze wygasłe dokumenty i może jednorazowo zwiększyć
liczbę operacji usunięcia.

## Kolejność celowanego wdrożenia developmentu

Kolejność jest bezpieczna dla dotychczasowego klienta: nowe reguły dotyczą
nowych danych terminali, a zmiany `startOwnWorkTime` i `endOwnWorkTime` zachowują
dotychczasowe sposoby rejestracji. Hosting jest ostatni, więc klient nie wywoła
nowych callable przed ich uruchomieniem i ustawieniem transportu.

1. Utworzyć konto i nadać uprawnienia z sekcji IAM.
2. Wdrożyć reguły Firestore:

   ```powershell
   npm.cmd run deploy:test:rules
   ```

3. Wdrożyć tylko dziesięć callable terminali oraz zmienione funkcje
   rozpoczęcia i zakończenia obecności:

   ```powershell
   node .\node_modules\firebase-tools\lib\bin\firebase.js deploy `
     --only "functions:listWorkTimeQrTerminals,functions:createWorkTimeQrTerminalActivation,functions:claimWorkTimeQrTerminalActivation,functions:approveWorkTimeQrTerminalActivation,functions:getWorkTimeQrTerminalActivationStatus,functions:renameWorkTimeQrTerminal,functions:revokeWorkTimeQrTerminal,functions:deleteWorkTimeQrTerminal,functions:getWorkTimeQrTerminalContext,functions:createWorkTimeTerminalQrCode,functions:startOwnWorkTime,functions:endOwnWorkTime" `
     --project project-479adea6-3e19-4075-af7 `
     --non-interactive
   ```

   Opcja `serviceAccount` w kodzie czterech funkcji Auth utrwala dedykowany runtime
   także przy następnym wdrożeniu Firebase CLI. To polecenie nie obejmuje
   `getRestaurantBackupOperation`, więc nie zmienia jego osobnego runtime ani
   sposobu budowania.

4. Nadać i sprawdzić publiczny transport Cloud Run wyłącznie dla callable:

   ```powershell
   npm.cmd run repair:development:callable-access
   npm.cmd run check:development:callable-access
   ```

   Triggery Eventarc i funkcje harmonogramu nie należą do listy publicznych
   usług.

5. Włączyć TTL poleceniem z poprzedniej sekcji i poczekać na stan aktywny.
6. Zbudować i wdrożyć Hosting developmentu:

   ```powershell
   npm.cmd run build:test:hosting
   npm.cmd run deploy:development:hosting
   ```

Po wdrożeniu trzeba odczytowo potwierdzić runtime czterech funkcji Auth, stan
`ACTIVE` dwunastu wdrażanych Functions, publiczny transport callable oraz brak
publicznego transportu na triggerach i Schedulerze.

## Bezpieczna diagnostyka konta wdrażającego

Do sprawdzenia aktywnego konta używamy wyłącznie polecenia, które zwraca adres
konta:

```powershell
gcloud auth list --filter='status:ACTIVE' --format='value(account)'
```

Nie używamy `firebase login:list --json` ani diagnostyki wypisującej poświadczenia
OAuth. Tokenów dostępu i odświeżania nie zapisujemy w dokumentacji ani logach.
