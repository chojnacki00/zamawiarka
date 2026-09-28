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

Zapisz adres IPv4 aktywnej karty Wi-Fi, np. `192.168.1.123`. Najlepiej ustaw dla
komputera rezerwację DHCP w routerze. Po zmianie adresu IP trzeba wygenerować
nowy certyfikat i zmienić lokalną konfigurację.

W Windows 11 ustaw profil tej sieci jako **Prywatny**:

`Ustawienia → Sieć i Internet → Wi-Fi → właściwości połączenia → Prywatna`.

## 2. Utwórz certyfikat poza repozytorium

Zainstaluj `mkcert`, np. przy użyciu Chocolatey w PowerShellu uruchomionym jako
administrator:

```powershell
choco install mkcert
mkcert -install
```

Utwórz prywatny katalog poza repozytorium i wygeneruj certyfikat. Zastąp adres
IP rzeczywistym adresem komputera:

```powershell
$certDir = "$env:LOCALAPPDATA\GastroManager\certs"
New-Item -ItemType Directory -Force -Path $certDir
mkcert -cert-file "$certDir\lan-cert.pem" -key-file "$certDir\lan-key.pem" 192.168.1.123 localhost 127.0.0.1
mkcert -CAROOT
```

Nie kopiuj `rootCA-key.pem` i nie umieszczaj certyfikatów ani kluczy w
repozytorium. Na iPhone przekazuje się wyłącznie publiczny plik `rootCA.pem` z
katalogu wyświetlonego przez `mkcert -CAROOT`.

## 3. Uzupełnij lokalną konfigurację

W istniejącym, ignorowanym przez Git pliku `.env.test.local` pozostaw obecną
konfigurację Firebase i dopisz:

```dotenv
GASTROMANAGER_TEST_HTTPS_HOST=192.168.1.123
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

Skrypt najpierw potwierdzi projekt `gasteomanager---test`, a potem wyświetli
dokładny adres, np.:

```text
https://192.168.1.123:5173
```

Otwórz **ten sam adres HTTPS** na komputerze i w Safari na iPhonie. Możesz też
otworzyć na komputerze `https://localhost:5173`; link oraz QR nadal otrzymają
adres IP skonfigurowany dla telefonu.

Nie ignoruj ostrzeżenia certyfikatu. Jeżeli Safari je pokazuje, zatrzymaj test i
popraw instalację profilu lub zgodność adresu IP z certyfikatem.

## 7. Test zaproszenia i urządzenia

1. Na koncie managera otwórz profil pracownika i wybierz **Dodaj urządzenie**.
2. Sprawdź, czy link zaczyna się od skonfigurowanego adresu HTTPS.
3. Zeskanuj QR aparatem iPhone'a. Powinien otworzyć ten sam adres
   `/aktywacja?t=...`, który jest widoczny w polu linku.
4. Zaloguj pracownika, nazwij urządzenie i ustaw czterocyfrowy PIN.
5. Użyj głównej akcji **Wyloguj**, aby przejść do lokalnej blokady PIN.
6. Zamknij i ponownie otwórz Safari albo aplikację dodaną do ekranu
   początkowego. Zatwierdzona sesja powinna wrócić do ekranu PIN bez ponownego
   podawania e-maila i hasła.

Do zwykłego testu dodania urządzenia nie jest potrzebny Firebase Hosting. Jeżeli
test obejmuje reset hasła lub inną akcję e-mail z adresem powrotu, użyty host
musi być dodany do **Authorized domains** wyłącznie projektu
`gasteomanager---test`.
