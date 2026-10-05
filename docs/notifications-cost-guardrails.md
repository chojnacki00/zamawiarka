# Zabezpieczenia kosztów powiadomień — projekt testowy

Dokument dotyczy wyłącznie planowanego uruchomienia backendu powiadomień w
projekcie `gasteomanager---test`. Nie jest obietnicą zerowych kosztów. Limity
instancji ograniczają tempo narastania kosztów, ale nie są limitem kwotowym, a
budżety i raportowanie kosztów działają z opóźnieniem.

## Limity zapisane w kodzie funkcji

| Funkcja | minInstances | maxInstances | concurrency | Pamięć | Timeout | Retry platformy |
| --- | ---: | ---: | ---: | ---: | ---: | --- |
| `deliverNotificationEvent` | 0 | 2 | 1 | 256 MiB | 60 s | wyłączone |
| trzy funkcje sprzątające | 0 | 1 | 1 | 256 MiB | 60 s | wyłączone |

`minInstances: 0` pozwala testowym funkcjom skalować się do zera. Ograniczenie
`maxInstances` jest celowo niskie i nadaje się do testów, nie stanowi ustawienia
wydajnościowego dla produkcji.

Automatyczne ponawianie całego triggera jest wyłączone, ponieważ błędne zdarzenie
mogłoby być ponawiane przez długi czas i ponownie wykonywać odczyty Firestore.
Jedna dostawa Web Push ma maksymalnie dwie próby w ramach jednego wywołania.
Odpowiedzi 404 i 410 nie są ponawiane — dezaktywują nieaktualną subskrypcję.
Pozostała nieudana dostawa otrzymuje status `failed`, zdarzenie
`processed_with_failures`, a backend nie tworzy sam kolejnego zdarzenia.

Konsekwencją tego bezpiecznego kosztowo ustawienia jest brak automatycznej próby
po awarii całej funkcji, np. przejściowej niedostępności Firestore. Stan dostaw
pozostaje diagnostyczny i ewentualne ręczne ponowienie powinno być osobną,
kontrolowaną operacją administracyjną.

## Kontrola pętli triggerów

- wysyłka reaguje tylko na utworzenie `notificationEvents/{eventId}`;
- aktualizacja statusu tego samego zdarzenia nie uruchamia triggera `onCreate`;
- zapisy historii i `deliveries` znajdują się w innych ścieżkach i nie pasują do
  żadnego triggera wysyłki;
- funkcje sprzątające usuwają wyłącznie `notificationSubscriptions`, a ich
  usunięcie nie uruchamia kolejnej funkcji;
- trigger aktualizacji członkostwa działa tylko dla przejścia ze stanu `active`
  do stanu innego niż `active` i nie zapisuje członkostwa;
- identyfikatory zdarzeń, historii i dostaw są stabilne, a dostawa oznaczona jako
  `sent` jest pomijana.

Po każdej zmianie ścieżek Firestore trzeba ponownie sprawdzić ten graf zależności.

## Usługi generujące użycie i koszty

### Cloud Run functions / Cloud Functions 2. generacji

Koszt może obejmować wywołania, czas CPU i pamięci, transfer wychodzący do
dostawców Web Push, logi oraz proces budowania. `maxInstances` ogranicza
równoległość, ale nie miesięczną liczbę wywołań.

### Firestore

Jedno zdarzenie powoduje m.in. odczyt członkostw i profili, odczyt snapshotu
grafiku, utworzenie historii dla każdego odbiorcy, odczyt subskrypcji i sesji,
odczyt oraz zapis wyniku dostawy i aktualizację zdarzenia. Liczba operacji rośnie
z liczbą członków oraz instalacji. Historia i zdarzenia zajmują miejsce do czasu
ustalenia i wdrożenia osobnej polityki retencji. Nie należy włączać TTL bez
decyzji o wymaganym okresie historii — usunięcia TTL są operacjami płatnymi.

### Eventarc i warstwa transportowa

Każde utworzenie zdarzenia powiadomienia oraz każda obserwowana zmiana sesji lub
członkostwa może utworzyć zdarzenie Eventarc. Mogą wystąpić również koszty
warstwy transportowej i odbiorcy Cloud Run. Brak pętli ogranicza liczbę zdarzeń,
ale nie eliminuje kosztu prawidłowego ruchu.

### Secret Manager

Backend używa trzech sekretów: `WEB_PUSH_PUBLIC_KEY`,
`WEB_PUSH_PRIVATE_KEY` i `WEB_PUSH_SUBJECT`. Koszt zależy od liczby aktywnych
wersji i operacji dostępu. Po bezpiecznej rotacji należy wyłączyć, a następnie
zniszczyć stare wersje, gdy wdrożona funkcja korzysta już z nowej. Nie wolno
usuwać bieżącej wersji ani zapisywać sekretów w repozytorium lub logach.

### Artifact Registry, Cloud Build i Logging

Wdrożenia Functions tworzą obrazy kontenerów i zużywają czas Cloud Build.
Logowanie może generować osobny koszt. Logi backendu nie powinny zawierać
endpointów push, kluczy, tokenów, adresów e-mail ani pełnych dokumentów
użytkowników. Dla testu należy utrzymać standardową krótką retencję logów i nie
tworzyć metryk opartych o każdy pojedynczy wpis bez potrzeby.

## Polityka sprzątania Artifact Registry

Po pierwszym wdrożeniu funkcji testowych i potwierdzeniu regionu ustawić politykę
usuwającą obrazy wdrożeniowe starsze niż 1 dzień:

```powershell
firebase functions:artifacts:setpolicy --days 1 --location europe-west1 --project gasteomanager---test
```

Polecenie ustawia politykę retencji w Artifact Registry; nie wdraża funkcji.
Przed jego wykonaniem trzeba sprawdzić w konsoli, że repozytorium funkcji jest w
`europe-west1` i należy do `gasteomanager---test`. Polityka usuwa stare artefakty
budowania, których wdrożone funkcje nie potrzebują do działania. Nie uruchamiać
jej z aliasem domyślnym i nie stosować do `gastromanager-ddcc9`.

## Alerty i limit wydatków

1. W Google Cloud Console otworzyć **Billing → Budgets & alerts**.
2. Utworzyć miesięczny budżet typu **Alerts only**, ograniczony do projektu
   `gasteomanager---test` i wszystkich usług. Ustawić progi kosztu rzeczywistego
   25%, 50%, 75%, 90% i 100% oraz prognozę 100%. Włączyć wiadomości do właścicieli
   projektu i administratorów rozliczeń; opcjonalnie dodać monitorowaną grupę
   e-mail.
3. Osobno, jeśli konto rozliczeniowe udostępnia funkcję Preview, utworzyć
   **Spend cap budget** dla pojedynczej usługi **Cloud Run functions** w projekcie
   testowym. Dla krótkiego testu proponowany niski punkt startowy to 20 PLN
   miesięcznie (albo około 5 USD, jeżeli taka jest waluta konta). Właściciel
   rozliczeń powinien zatwierdzić konkretną kwotę.
4. Spend cap wysyła alerty przy 50%, 80% i 100%, a przy 100% wstrzymuje nowe
   użycie objętej usługi. Nie działa natychmiast: trwające wywołania i koszt
   naliczony przed przetworzeniem limitu nadal mogą zostać rozliczone.
5. Spend cap dla Functions nie obejmuje Firestore, Eventarc, Pub/Sub, Secret
   Manager, Artifact Registry, Cloud Build ani Logging. Dlatego budżet ogólny i
   alerty pozostają obowiązkowe.
6. W Firebase Console sprawdzać **Firestore → Usage**, a w Google Cloud
   **Billing reports** filtrować po projekcie i usłudze. Po testach sprawdzić
   oddzielnie Cloud Run functions, Firestore, Eventarc/Pub/Sub, Secret Manager,
   Artifact Registry, Cloud Build, Logging i transfer sieciowy.

Budżet typu Alerts only nigdy nie jest twardym limitem. Spend cap jest obecnie
funkcją Preview, obejmuje tylko kwalifikujące się usługi i również może dopuścić
przekroczenie z powodu opóźnienia raportowania. Żadne z tych ustawień nie daje
gwarancji zerowego rachunku.

## Kontrola przed każdym wdrożeniem testowym

- jawny projekt w każdym poleceniu: `--project gasteomanager---test`;
- wdrożenie tylko czterech nazwanych funkcji powiadomień;
- aktywny budżet ogólny oraz — jeśli dostępny — limit Cloud Run functions;
- `minInstances: 0` oraz niepodniesione wartości `maxInstances`;
- brak `retry: true` i brak nowego cyklu zapis → trigger → zapis;
- trzy sekrety istnieją w projekcie testowym, bez zbędnych aktywnych wersji;
- polityka Artifact Registry ustawiona dla właściwego regionu;
- po teście kontrola liczby zdarzeń, wywołań, operacji Firestore i błędów dostaw.
