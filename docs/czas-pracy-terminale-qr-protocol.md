# Terminale QR — tożsamość i zgodność aktualizacji

Dokument dotyczy terminali Czasu pracy w developmentzie.

## Trwała tożsamość terminala

Logiczną tożsamością terminala jest losowy `terminalId`. Terminal jest zapisany
pod tym identyfikatorem wewnątrz jednej restauracji. `restaurantId` pochodzi z
zatwierdzonej aktywacji i z claims konta terminala, a każde wywołanie dodatkowo
porównuje je z aktualnym dokumentem terminala.

`authUid` jest poświadczeniem technicznym, a nie tożsamością biznesową terminala.
Może zostać zmienione podczas ponownej aktywacji, aby stara sesja nie odzyskała
dostępu. Zmiana konta runtime Functions lub konta podpisującego custom token nie
zmienia `terminalId`, restauracji ani istniejącej sesji Firebase Auth.

## Aktywacja i trwała sesja

Kod aktywacyjny oraz secret aktywacji są jednorazowe i ważne przez 10 minut.
Po zatwierdzeniu backend może wystawić custom token tylko do końca tego samego
terminu. Custom token służy wyłącznie do pierwszego zalogowania konkretnej
instalacji.

Po zalogowaniu Firebase Auth utrzymuje oddzielną sesję terminala w
`browserLocalPersistence`. Klient nie zapisuje custom tokenu. Przy kolejnych
uruchomieniach korzysta z istniejącej sesji i lokalnego secretu instalacji,
którego hash znajduje się przy terminalu. Backend przy każdym kontekście i każdym
QR sprawdza aktualny terminal oraz restaurację.

Terminal używa nazwanej instancji Firebase, oddzielnej od domyślnej instancji
aplikacji właściciela. Nie zastępuje jej sesji i jej nie wylogowuje. Link ze
strony ustawień otwiera terminal w nowej karcie z `noopener`, dzięki czemu
powrót do istniejącej karty właściciela zachowuje formularz aktywacji.

Blokada terminala działa niezależnie od ważności tokenu Firebase: dokument
terminala zmienia stan, konto Auth zostaje wyłączone, a backend odrzuca również
QR wystawione przed blokadą.

Usunięcie zapisuje trwały stan `deleted` przed sprzątaniem konta Auth. Ten stan,
a nie samo usunięcie konta, unieważnia stare sesje, QR i oczekujące aktywacje.
Sprzątanie Auth można bezpiecznie ponowić po częściowym błędzie. Usuniętego
`terminalId` nie można reaktywować; to samo fizyczne urządzenie można dodać jako
nowy terminal z nowym identyfikatorem.

## Wersjonowanie komunikacji

Aktualny protokół callable ma wersję 1. Nowy klient wysyła `protocolVersion: 1`,
a backend zwraca `protocolVersion` i `minimumSupportedProtocolVersion`.
Klient sprzed wprowadzenia tego pola nie wysyła wersji; backend traktuje brak
pola jako protokół 1. Dzięki temu już aktywowany terminal zachowuje sesję po
aktualizacji klienta i backendu.

Format QR ma własną wersję w treści `gm-work-time:1:...`. Backend weryfikuje ją
niezależnie od wersji callable. Schemat dokumentu terminala również ma osobne
`schemaVersion`. Nie należy podnosić wszystkich trzech wersji automatycznie przy
każdej zmianie interfejsu.

## Procedura przyszłej zmiany protokołu

1. Najpierw wdrożyć backend obsługujący dotychczasową i nową wersję protokołu.
2. Nie zmieniać nazwanej instancji Firebase App terminala, klucza secretu
   instalacji, domeny aplikacji ani projektu Firebase.
3. Wdrożyć klienta wysyłającego nową wersję. Istniejąca sesja Auth pozostaje.
4. Jeżeli zmienia się schemat danych, najpierw dodać odczyt starego i nowego
   schematu, potem wykonać idempotentny backfill i dopiero później zapisywać nowy.
5. Po okresie zgodności i potwierdzeniu aktualizacji terminali można podnieść
   `minimumSupportedProtocolVersion`. Nie wymaga to nowego kodu aktywacyjnego:
   po aktualizacji interfejs używa tej samej sesji i instalacji.
6. Starszy klient, którego protokół został wycofany, ma otrzymać czytelny błąd
   aktualizacji, bez automatycznego kasowania sesji lub terminala.

Zmiana konta runtime lub sygnatariusza wymaga sprawdzenia możliwości podpisania
nowych custom tokenów, ale nie ponownej aktywacji już zalogowanych terminali.

## Ograniczenia

Ponowna aktywacja jest potrzebna po świadomej blokadzie terminala, usunięciu jego
konta Auth, wyczyszczeniu danych witryny albo utracie lokalnego secretu lub sesji.
Reinstalacja PWA i polityki systemowe czyszczące pamięć przeglądarki również mogą
usunąć te dane. Sama aktualizacja Service Workera, interfejsu, backendu lub konta
runtime nie powinna tego robić.

Obecna zgodność obejmuje protokół 1. Przed wprowadzeniem protokołu 2 trzeba dodać
testy mieszanych par: stary klient/nowy backend i nowy klient/backend zgodności.

Dokumenty zakończonych aktywacji są obecnie zachowywane, a ponowna aktywacja
tworzy nowe poświadczenie Auth i pozostawia poprzednie konto wyłączone. Chroni to
przed powrotem starej sesji, ale przy wielu ponownych aktywacjach liczba rekordów
i wyłączonych kont będzie rosła. Przed dodaniem retencji trzeba zapisać osobną,
trwałą historię generacji poświadczeń powiązaną z `terminalId`; nie wolno usuwać
rekordów aktywacji w sposób, który uniemożliwi audyt lub rozpoznanie starego
konta. TTL tokenów QR jest niezależny od tej decyzji.
