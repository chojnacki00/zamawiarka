# Lokalny `dev:test` przez HTTPS na iPhonie

Ten tryb służy wyłącznie do uruchomienia lokalnej aplikacji z prawdziwym
projektem testowym Firebase `gasteomanager---test`. Nie uruchamia wdrożenia i nie
zmienia zwykłego polecenia `npm.cmd run dev:test`.

## 1. Ustal stały adres komputera

Komputer i iPhone muszą być w tej samej, zaufanej sieci Wi-Fi. W PowerShellu
uruchom:

```powershell
ipconfig
```

Zapisz adres IPv4 komputera w każdej używanej sieci. Skrypt może wybierać
automatycznie wyłącznie spośród jawnie dozwolonych adresów. Najlepiej ustaw dla
komputera rezerwację DHCP w obu routerach. Ikony na iPhonie nadal wskazują
konkretny adres IP — automatyczny wybór hosta nie naprawi ich, jeśli router
przydzieli komputerowi inny adres.

W Windows 11 ustaw profil tej sieci jako **Prywatny**:

`Ustawienia → Sieć i Internet → Wi-Fi → właściwości połączenia → Prywatna`.

## 2. Utwórz certyfikat poza repozytorium

Zainstaluj `mkcert`, np. przy użyciu Chocolatey w PowerShellu uruchomionym jako
administrator:

```powershell
choco install mkcert
mkcert -install
```

Utwórz prywatny katalog poza repozytorium i wygeneruj jeden certyfikat
obejmujący oba adresy komputera:

```powershell
$certDir = "$env:LOCALAPPDATA\GastroManager\certs"
New-Item -ItemType Directory -Force -Path $certDir
mkcert -cert-file "$certDir\lan-cert.pem" -key-file "$certDir\lan-key.pem" 192.0.0.185 192.168.8.195 localhost 127.0.0.1
mkcert -CAROOT
```

Jeżeli `mkcert -install` i zaufanie lokalnego CA zostały już skonfigurowane,
nie instaluj CA ponownie. Wystarczy zastąpić certyfikat serwera certyfikatem
obejmującym oba adresy. Skrypt przed startem sprawdza, czy certyfikat pasuje do
aktualnie wybranego hosta.

Nie kopiuj `rootCA-key.pem` i nie umieszczaj certyfikatów ani kluczy w
repozytorium. Na iPhone przekazuje się wyłącznie publiczny plik `rootCA.pem` z
katalogu wyświetlonego przez `mkcert -CAROOT`.

## 3. Uzupełnij lokalną konfigurację

W istniejącym, ignorowanym przez Git pliku `.env.test.local` pozostaw obecną
konfigurację Firebase i dopisz:

```dotenv
GASTROMANAGER_TEST_HTTPS_HOSTS=192.0.0.185,192.168.8.195
GASTROMANAGER_TEST_HTTPS_PORT=5173
GASTROMANAGER_TEST_HTTPS_CERT=C:/Users/Admin/AppData/Local/GastroManager/certs/lan-cert.pem
GASTROMANAGER_TEST_HTTPS_KEY=C:/Users/Admin/AppData/Local/GastroManager/certs/lan-key.pem
```

Użyj w ścieżkach ukośników `/` i własnej nazwy użytkownika Windows. Skrypt
odrzuci `localhost`, brakujące pliki oraz certyfikat lub klucz umieszczony w
repozytorium.

## 4. Zezwól na połączenie w prywatnej sieci

Jeżeli Zapora Windows blokuje serwer, dodaj ograniczoną regułę w PowerShellu
uruchomionym jako administrator:

```powershell
New-NetFirewallRule -DisplayName "GastroManager dev:test HTTPS" -Direction Inbound -Action Allow -Protocol TCP -LocalPort 5173 -Profile Private -RemoteAddress LocalSubnet
```

Nie wystawiaj serwera Vite w publicznej lub niezaufanej sieci Wi-Fi. Po testach
regułę można wyłączyć albo usunąć w ustawieniach Zapory Windows.

## 5. Zainstaluj zaufanie na iPhonie

1. Przekaż na iPhone wyłącznie `rootCA.pem`, np. jako załącznik lub przez
   zaufany dysk. Nigdy nie przekazuj `rootCA-key.pem`.
2. Otwórz `rootCA.pem` na iPhonie i zaakceptuj pobranie profilu.
3. Otwórz `Ustawienia → Ogólne → VPN i zarządzanie urządzeniem`, wybierz
   pobrany profil i zainstaluj go.
4. Otwórz `Ustawienia → Ogólne → To urządzenie → Ustawienia zaufania
   certyfikatów` i włącz pełne zaufanie dla lokalnego CA.

## 6. Uruchom aplikację

```powershell
npm.cmd run dev:test:https
```

Skrypt najpierw potwierdzi projekt `gasteomanager---test`, znajdzie dokładnie
jeden aktywny adres z `GASTROMANAGER_TEST_HTTPS_HOSTS`, a potem wyświetli
wybrany interfejs i adres. Nie bierze pod uwagę loopbacku ani nazw typowych dla
VPN-ów i interfejsów wirtualnych. Przy braku albo kilku pasujących interfejsach
zatrzymuje start zamiast zgadywać.

W razie potrzeby host można wybrać jawnie dla jednego uruchomienia:

```powershell
npm.cmd run dev:test:https -- --host=192.0.0.185
```

Można też nadal ustawić `GASTROMANAGER_TEST_HTTPS_HOST` w lokalnym środowisku;
jawna wartość ma pierwszeństwo przed automatycznym wyborem.

Przykładowy adres wyświetlany po starcie:

```text
https://192.168.1.123:5173
```

Otwórz **ten sam adres HTTPS** na komputerze i w Safari na iPhonie. Możesz też
otworzyć na komputerze `https://localhost:5173`; link oraz QR nadal otrzymają
adres IP skonfigurowany dla telefonu.

Nie ignoruj ostrzeżenia certyfikatu. Jeżeli Safari je pokazuje, zatrzymaj test i
popraw instalację profilu lub zgodność adresu IP z certyfikatem.

## 7. Test Safari i aplikacji z ekranu głównego

1. Na koncie managera otwórz profil pracownika i wybierz **Dodaj urządzenie**.
2. Sprawdź, czy link zaczyna się od skonfigurowanego adresu HTTPS.
3. Zeskanuj QR aparatem iPhone'a. Powinien otworzyć ten sam adres
   `/aktywacja?t=...`, który jest widoczny w polu linku.
4. Zaloguj pracownika, nazwij urządzenie i ustaw czterocyfrowy PIN. To
   zatwierdzenie dotyczy Safari.
5. Usuń wcześniejszą testową ikonę GastroManagera z ekranu głównego. W
   Safari otwórz adres główny aplikacji (bez `/konto`, `/pin` ani
   `/aktywacja`), wybierz **Udostępnij → Dodaj do ekranu głównego** i
   pozostaw włączone **Otwórz jako aplikację**.
6. Uruchom GastroManager z ikony. Aplikacja z ekranu głównego ma osobną
   pamięć od Safari, dlatego jest osobnym urządzeniem i nie dziedziczy sesji,
   zatwierdzenia ani lokalnego PIN-u Safari.
7. Manager ponownie wybiera **Dodaj urządzenie** dla tego samego pracownika i
   przekazuje nowy link. Nie otwieraj go aparatem w Safari. Skopiuj pełny link.
8. W aplikacji uruchomionej z ikony wybierz **Użyj linku zaproszenia**, wklej
   link i wybierz **Otwórz zaproszenie**. Zaloguj się, jeżeli aplikacja jeszcze
   nie ma własnej sesji, nazwij tę instalację i ustaw jej PIN.
9. Użyj głównej akcji **Wyloguj**, zamknij aplikację i uruchom ją ponownie z
   ikony. Powinien pojawić się ekran PIN, bez e-maila i hasła.

Zaproszenie jest jednorazowe. Link wykorzystany wcześniej do zatwierdzenia
Safari nie zatwierdzi aplikacji z ekranu głównego. Samo zalogowanie hasłem
również nie zatwierdza nowej instalacji.

Jawne `start_url` i `scope` kierują ikonę zawsze do początku aplikacji i
utrzymują trasy logowania, PIN-u oraz aktywacji w widoku samodzielnym. Lokalny
tryb HTTPS włącza manifest i testowy Service Worker, ale nadal działa na
serwerze Vite z HMR. Końcowe zachowanie aktualizacji i pamięci podręcznej wersji
publikowanej trzeba sprawdzić osobno po jej świadomym wdrożeniu.

Do zwykłego testu dodania urządzenia nie jest potrzebny Firebase Hosting. Jeżeli
test obejmuje reset hasła lub inną akcję e-mail z adresem powrotu, użyty host
musi być dodany do **Authorized domains** wyłącznie projektu
`gasteomanager---test`.

## 8. Diagnostyka powrotu do PIN-u

Wyłącznie w trybie `dev:test` konsola zapisuje krótkie komunikaty oznaczone:

```text
[GastroManager:test][blokada PIN]
[GastroManager:test][PWA]
```

Pierwsza grupa rozróżnia uruchomienie timera, zdarzenia widoczności,
`pagehide`/`pageshow` i blokadę po bezczynności. Pokazuje czas ostatniej
aktywności, termin blokady i stan widoczności, ale nie zawiera PIN-u, tokenów,
linków ani danych konta. Zwykłe dotknięcia i przewijanie odnawiają termin bez
tworzenia osobnego wpisu w konsoli.

Druga grupa informuje, czy po powrocie na pierwszy plan Service Worker wykrył
nową wersję oraz czy jej aktywacja przeładuje dokument. Pełne przeładowanie
zabezpieczonej aplikacji celowo wymaga ponownego wpisania lokalnego PIN-u.

Jeżeli problem wystąpi ponownie na iPhonie, zanotuj godzinę zdarzenia i skopiuj
kilka ostatnich wpisów z obu grup. Pozwoli to odróżnić upływ dziesięciu minut,
wznowienie po uśpieniu i aktualizację PWA od utraty sesji Firebase albo
odebrania dostępu urządzeniu.
