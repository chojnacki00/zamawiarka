# Powiadomienia GastroManagera

## Zakres pierwszego etapu

System obsługuje dwa typy zdarzeń:

- każdą skuteczną publikację grafiku, w tym publikację zmian oraz
  publikację po wcześniejszym wycofaniu;
- każde rzeczywiste otwarcie albo ponowne otwarcie okresu dyspozycji.

Szkice, zmiany terminu i zapisy wersji roboczej bez publikacji nie tworzą
zdarzeń. Kolejne typy należy dodawać w centralnym module
`src/utils/notificationRules.js` i jego serwerowym odpowiedniku
`functions/notificationDomain.js`.

## Przepływ danych

1. Publikacja albo otwarcie okresu zapisuje w tej samej operacji biznesowej
   deterministyczny dokument w
   `restaurants/{restaurantId}/notificationEvents/{eventId}`.
2. Funkcja serwerowa reaguje na utworzenie dokumentu. Klient nie przekazuje
   listy odbiorców.
3. Backend ponownie odczytuje członkostwa, profile pracowników, snapshot
   planowania grafiku i aktywne sesje urządzeń.
4. Jeden wpis historii odbiorcy powstaje w
   `restaurants/{restaurantId}/members/{authUid}/notifications/{eventId}`.
5. Każda instalacja ma osobną subskrypcję i preferencje typów w
   `restaurants/{restaurantId}/members/{authUid}/notificationSubscriptions/{installationId}`.
6. Wynik próby wysłania na instalację jest zapisywany pod zdarzeniem w
   `deliveries/{authUid}__{installationId}`. Ponowienie pomija zapis oznaczony jako
   wysłany. Odpowiedzi Web Push 404 i 410 dezaktywują subskrypcję.

Trigger Firestore działa co najmniej raz, a nie dokładnie raz. Stabilne
identyfikatory historii i dostaw ograniczają duplikaty. Nie da się jednak
zagwarantować doręczenia push ani całkowicie wyeliminować ponownej transmisji,
jeżeli proces serwerowy zakończy się dokładnie po wysłaniu, ale przed zapisem
wyniku. Service Worker używa identyfikatora zdarzenia jako `tag`, aby system
nie pokazywał wielu widocznych kopii tego samego zdarzenia.

## Odbiorcy

### Publikacja grafiku

Odbiorca musi jednocześnie:

- mieć aktywne członkostwo pracownika w tej samej restauracji;
- mieć nadal istniejący, aktywny, nieusunięty profil pracownika;
- znajdować się w zamrożonym snapshotcie pracowników danego grafiku.

Aktywny właściciel restauracji jest odbiorcą niezależnie od tego, czy występuje
w snapshotcie pracowników grafiku. Pracownik innej restauracji, nieaktywny lub
usunięty pracownik nie jest odbiorcą.

Każda rzeczywista publikacja zwiększa trwałą sekwencję w nagłówku grafiku
i atomowo tworzy osobny dokument
`schedule_published__{scheduleId}__{sequence}`. Pierwsza publikacja ma tytuł
„Opublikowano grafik”, a następne „Ponownie opublikowano grafik”. Reguły
sprawdzają przyrost sekwencji, identyfikator zdarzenia i zmianę rewizji
publikacji w tej samej operacji. Powtórzenie tej samej transakcji lub triggera
nie tworzy kolejnego zdarzenia. Starsze dokumenty
`schedule_published__{scheduleId}` pozostają bez zmian; ich obecność oznacza,
że kolejna publikacja istniejącego grafiku jest publikacją ponowną.

### Otwarcie okresu dyspozycji

Odbiorcami są aktywne członkostwa pracowników tej restauracji, których profile
nadal istnieją i są aktywne. Są to osoby mogące zapisywać własne dyspozycje w
otwartym okresie. Aktywny właściciel restauracji również jest odbiorcą. Profile
usunięte nie są odbiorcami.

Push pracownika jest wysyłany tylko na aktywną subskrypcję, której `sessionId`
i `deviceId` nadal odpowiadają aktywnej sesji urządzenia. Push administratora
wymaga aktywnego członkostwa `owner` w tej samej restauracji. Usunięcie sesji
pracownika, usunięcie członkostwa albo jego zablokowanie uruchamia dodatkowe
sprzątanie. Zwykła lokalna blokada PIN nie usuwa subskrypcji.

Historia jest tworzona dla każdego uprawnionego odbiorcy niezależnie od tego,
czy ma on jakąkolwiek aktywną subskrypcję push. Wyłączenie push albo jednego
rodzaju powiadomienia nie usuwa historii dostępnej po odblokowaniu aplikacji.

## Preferencje instalacji i administrator

Każda instalacja przechowuje osobno trzy ustawienia:

- główne „Powiadomienia na tym urządzeniu”;
- „Nowy grafik”;
- „Otwarty okres dyspozycji”.

Nowa instalacja ma oba rodzaje zaznaczone, ale push pozostaje wyłączony do
świadomej zgody użytkownika. Preferencje są zapisane lokalnie pod kluczem
zawierającym restaurację, konto i identyfikator instalacji, a przy aktywnym push
również w dokumencie subskrypcji. Backend sprawdza je osobno przed każdą próbą
wysyłki. Klient używa ich także do filtrowania banerów. Lista historii nie jest
filtrowana.

Pracownik otwiera zębatką na ekranie PIN pionową listę „Odłącz urządzenie” i
„Powiadomienia”. Dopiero druga pozycja pokazuje ustawienia push. Odczyt i zapis dotyczą tylko identyfikatora jego
zatwierdzonej sesji urządzenia i nie wymagają odblokowania PIN-em. Panel nie
uruchamia listenera historii ani nie odczytuje danych grafiku.

Administrator korzysta z „Ustawień własnych” dostępnych wyłącznie dla aktywnego
członkostwa `owner`. Nie tworzy się dla niego profilu pracownika ani dokumentu
`deviceSessions`. Przeglądarka tworzy losowy identyfikator instalacji zapisany
lokalnie, a reguły pozwalają zapisać subskrypcję tylko pod członkostwem
zalogowanego właściciela tej restauracji. Manager, nawet ze wszystkimi
uprawnieniami pracowniczymi, nie może otworzyć tej trasy ani zapisać subskrypcji
o typie `owner`. Pierwszy ekran tej trasy jest listą ustawień własnych; obecnie
zawiera tylko „Ustawienia powiadomień”.

Dzwonek historii jest widoczny wyłącznie na ekranie głównym zalogowanego konta.
Przekreślenie oznacza, że przeglądarka i dokument Firestore nie potwierdzają
aktywnej subskrypcji tej instalacji. Licznik pochodzi wyłącznie z nieprzeczytanej
historii i nie znika po wyłączeniu push.

## Klient i PWA

GastroManager używa jednego Service Workera zbudowanego przez tryb
`injectManifest`. Ten sam worker obsługuje cache PWA, Web Push i kliknięcia
powiadomień. Każde odebrane zdarzenie `push` kończy się wywołaniem
`showNotification()`, także gdy istnieje widoczne okno aplikacji. Jest to
wymagane przez kontrakt Web Push `userVisibleOnly` i zapobiega traktowaniu
zdarzeń jako cichych pushy przez iOS. Widoczny klient otrzymuje dodatkowo
komunikat do odświeżenia banera aplikacji, ale nie tłumi powiadomienia
systemowego. Ekran PIN nie wyświetla chronionych szczegółów. Bezpieczna,
ograniczona trasa jest zapamiętywana w `sessionStorage` i otwierana dopiero po
poprawnym PIN-ie.

Zdarzenie otwarcia okresu zawiera niemutowalny snapshot `dateRange`. Backend
buduje z niego krótki tytuł historii i push, np. „Otwarto okres dyspozycji
1–31.12.26”, bez dodatkowego opisu. Dzięki temu starszy wpis nie zmienia treści
po późniejszej edycji okresu.

Na iPhonie Web Push wymaga iOS/iPadOS 16.4 lub nowszego oraz aplikacji dodanej
do ekranu głównego. O zgodę wolno poprosić wyłącznie po działaniu użytkownika.
Wygląd, dźwięk i ekran blokady pozostają zależne od ustawień systemowych.
Na Androidzie, w tym w Chrome, obsługa jest ustalana przez dostępność tych
samych standardowych API. Nie ma dodatkowego rozpoznawania marki telefonu ani
osobnej implementacji dla Androida.

„GM dom” i „GM praca” są wyłącznie nazwami dwóch lokalnych instalacji
testowych. Każda instalacja zapisuje własną subskrypcję, ale system nie dzieli
powiadomień według miejsca, sieci Wi-Fi ani adresu IP. Produkcyjna subskrypcja
działa niezależnie od lokalizacji i zmiany sieci.

W przypadku pracownika „zatwierdzona bieżąca sesja urządzenia” oznacza dokument
`deviceSessions/{authTime}` bieżącej sesji Firebase Auth, ze statusem `active`
i identyfikatorem `deviceId` zgodnym z instalacją. Subskrypcja zapisuje ten sam
`authUid`, `restaurantId`, `employeeId`, `authTime`, `sessionId` i `deviceId`.
Backend sprawdza dokument przed każdą wysyłką. Nie wymaga przy tym otwartej
aplikacji, odblokowanego PIN-u ani świeżej aktywności użytkownika. Zamknięcie
PWA i zwykła blokada PIN zachowują Firebase Auth oraz aktywną sesję urządzenia,
więc nie zatrzymują push. Wyłączenie checkboxa usuwa subskrypcję, a usunięcie
lub zablokowanie dostępu unieważnia ją i zatrzymuje dalszą wysyłkę.

Dla administratora odpowiednikiem zatwierdzenia jest aktywna, zweryfikowana
sesja Firebase Auth oraz aktywne członkostwo `owner` w tej samej restauracji.
Subskrypcja nadal należy do jednej lokalnej instalacji, ale nie powstaje dla niej
fikcyjna pracownicza sesja urządzenia.

## Konfiguracja środowiska

Każde środowisko musi mieć własną parę VAPID i własne subskrypcje. Klucz
prywatny nigdy nie trafia do repozytorium ani do `VITE_*`. Publiczny klucz
VAPID jest ustawiany lokalnie jako:

```text
VITE_WEB_PUSH_PUBLIC_KEY=<publiczny-klucz-VAPID-dla-testu>
```

w ignorowanym pliku `.env.test.local`. Istniejące certyfikaty i ustawienia
`dev:test:https` pozostają bez zmian. Lokalny adres HTTPS z zaufanym
certyfikatem spełnia wymaganie bezpiecznego kontekstu Web Push. Serwer Vite
musi działać, aby kliknięcie powiadomienia mogło później otworzyć lokalny
adres; samo wysłanie wykonuje backend niezależnie od Vite.

W aktualnym lokalnym środowisku testowym publiczny klucz
`VITE_WEB_PUSH_PUBLIC_KEY` nie jest jeszcze ustawiony. Dlatego klient prawidłowo
zatrzymuje włączanie przed utworzeniem subskrypcji i pokazuje stan braku
konfiguracji. Nie wolno zastępować tego klucza prywatnym VAPID.

Nowe ścieżki `notificationSubscriptions` i `notifications` wymagają reguł z tej
gałęzi. Do czasu ich wdrożenia projekt testowy odrzuca ich odczyt i zapis jako
`permission-denied`. Klient rozróżnia ten stan od pustej historii, problemu
połączenia i brakującej konfiguracji, nie pokazując surowego komunikatu SDK.

## Przygotowanie testowego backendu (nie wykonano)

Przed wdrożeniem obowiązuje lista limitów, kosztów i alertów opisana w
[`notifications-cost-guardrails.md`](./notifications-cost-guardrails.md).
Ustawienia ograniczają ryzyko, ale nie gwarantują zerowego rachunku.

Wdrożenie funkcji Cloud Functions wymaga projektu na planie Blaze. Sam Web
Push nie pobiera opłaty, ale funkcje, ich kontenery i transfer podlegają
limitom oraz cennikowi Google Cloud. Przed zmianą planu trzeba osobno uzyskać
zgodę i ustawić alert budżetowy.

Odczytowa kontrola CLI z 1 października 2026 potwierdziła, że w
`gasteomanager---test` Cloud Functions API nie jest jeszcze włączone. CLI nie
potwierdziło natomiast planu rozliczeniowego; trzeba sprawdzić go ręcznie w
konsoli Firebase przed próbą wdrożenia i nie zmieniać bez osobnej decyzji.

Po osobnej akceptacji zakres dla `gasteomanager---test` jest następujący:

1. Zainstalować zależności backendu:

   ```powershell
   cd D:\Projekty\zamawiarka\functions
   npm.cmd install
   ```

2. Wygenerować osobną testową parę VAPID, np. poleceniem dostarczanym przez
   pakiet `web-push`; nie zapisywać klucza prywatnego w repozytorium.
3. Ustawić trzy sekrety wyłącznie w projekcie testowym:

   ```powershell
   firebase functions:secrets:set WEB_PUSH_PUBLIC_KEY --project gasteomanager---test
   firebase functions:secrets:set WEB_PUSH_PRIVATE_KEY --project gasteomanager---test
   firebase functions:secrets:set WEB_PUSH_SUBJECT --project gasteomanager---test
   ```

   `WEB_PUSH_SUBJECT` powinien mieć postać `mailto:adres-do-kontaktu`.

4. Wdrożyć wyłącznie cztery funkcje powiadomień:

   ```powershell
   firebase deploy --only "functions:deliverNotificationEvent,functions:cleanupNotificationsAfterDeviceRemoval,functions:cleanupNotificationsAfterMembershipRemoval,functions:cleanupNotificationsAfterMembershipBlocked" --project gasteomanager---test
   ```

5. Reguły wdrażać osobno istniejącym chronionym poleceniem:

   ```powershell
   npm.cmd run deploy:test:rules
   ```

6. Interfejs wymaga osobnego uruchomienia lub wdrożenia. Lokalny
   `npm.cmd run dev:test:https` wystarcza do testów ekranów, zapisu subskrypcji
   i historii, ale używa deweloperskiego workera Vite. Nie jest miarodajnym
   testem odbioru Web Push przez zamkniętą PWA na iOS. Do takiego testu należy
   użyć testowego Hostingu z produkcyjnie zbudowanym `sw.js`. Żadnego wdrożenia
   Hostingu nie wykonano w ramach implementacji.

### Etapy testu bez backendu

- Po wdrożeniu samych reguł klient może bezpiecznie odczytać pustą historię,
  zapisywać lokalne preferencje rodzajów oraz — po ustawieniu publicznego VAPID —
  zapisać subskrypcję bieżącej instalacji.
- Bez funkcji `deliverNotificationEvent` nie powstaną wpisy historii i nie
  nastąpi prawdziwa wysyłka Web Push.
- Cztery funkcje sprzątające i dostarczające są osobnym etapem od reguł.
- Lokalny `dev:test:https` używa `dev-sw.js` dostarczanego przez Vite. Może służyć
  do diagnostyki klienta przy otwartej aplikacji, ale nie potwierdza zachowania
  końcowego `sw.js` po zamknięciu iPhone PWA.

## Wiarygodny test Web Push na testowym Hostingu

Testowy build jest jawnie oddzielony od zwykłego produkcyjnego builda. Skrypt
najpierw weryfikuje `.env.test.local` i wymaga dokładnie projektu
`gasteomanager---test`:

```powershell
npm.cmd run build:test:hosting
firebase deploy --only hosting --project gasteomanager---test
```

Drugie polecenie jest osobną operacją wdrożeniową i nie jest uruchamiane przez
build. Nie wolno zastępować identyfikatora projektu aliasem domyślnym. Instalacja
z domeny testowego Hostingu ma inny origin niż lokalny adres HTTPS, dlatego na
iPhonie trzeba dodać ją ponownie do ekranu głównego, aktywować urządzenie nowym
zaproszeniem i ponownie włączyć push. Dopiero ten wariant wykonuje końcowy,
klasyczny `sw.js` z właściwego originu również po zamknięciu aplikacji.

W trybie testowym klient zapisuje bezpieczną diagnostykę bez endpointu i kluczy:
ścieżkę skryptu aktywnego workera, jego zakres, stan kontrolowania strony,
obecność subskrypcji oraz zgodność z dokumentem Firestore. Service Worker loguje
odebranie zdarzenia i wynik `showNotification()`, nie zapisując treści, tokenów
ani danych osobowych. Baner z listenera historii jest oznaczony osobno od
wiadomości odebranej z Service Workera.

## Czyszczenie historii

Użytkownik może oznaczyć całą własną historię jako przeczytaną albo ją usunąć.
Operacje są wykonywane partiami. Przed usuwaniem zapisywany jest znacznik
`members/{authUid}/notificationState/history` z czasem `clearedAt`. Backend nie
odtworzy wpisu starszego lub równego temu znacznikowi przy ponowieniu starego
triggera, natomiast późniejsze zdarzenia nadal tworzą historię. Czyszczenie nie
usuwa subskrypcji, preferencji, wspólnego zdarzenia ani historii innych osób.

## Znane ograniczenie nawigacji po powiadomieniu

Kliknięcie systemowego powiadomienia przy zablokowanej aplikacji poprawnie
uruchamia PWA i wymaga lokalnego PIN-u, ale po odblokowaniu oczekujący cel
nawigacji może zostać utracony. Użytkownik może wtedy trafić do menu głównego
zamiast bezpośrednio do wskazanego grafiku albo okresu dyspozycji. Historia,
licznik oraz docelowy ekran otwierany z wpisu w centrum powiadomień pozostają
dostępne. Naprawa przekazania celu przez pełny cykl `notificationclick → PIN →
router` jest pozostawiona jako osobny etap.

## Test ręczny po osobnym wdrożeniu testowego backendu

1. Uruchom `npm.cmd run dev:test:https` z testowym publicznym kluczem VAPID.
2. Otwórz tę samą instalację PWA pracownika. Ustawienia można otworzyć zębatką
   jeszcze przed odblokowaniem PIN-em.
3. W zakładce „Powiadomienia” zaznacz „Powiadomienia na tym urządzeniu” i
   zaakceptuj systemową zgodę.
4. Zamknij PWA, opublikuj po raz pierwszy nowy grafik obejmujący pracownika i
   sprawdź powiadomienie systemowe.
5. Kliknij powiadomienie. Aplikacja ma wymagać PIN-u. Obecnie po odblokowaniu
   może wystąpić opisane wyżej znane ograniczenie i aplikacja może zatrzymać się
   w menu głównym zamiast otworzyć wskazany grafik.
6. Przy otwartej, odblokowanej aplikacji otwórz okres dyspozycji. Powiadomienie
   systemowe nadal musi powstać; widoczny klient może dodatkowo pokazać baner
   aplikacji, a wpis ma pozostać pod dzwonkiem.
7. Zablokuj członkostwo albo usuń sesję urządzenia i sprawdź, że backend nie
   wysyła kolejnych zdarzeń na tę instalację.
8. Na koncie administratora otwórz „Ustawienia aplikacji → Ustawienia własne”,
   włącz push i potwierdź otrzymanie obu typów bez dodawania administratora do
   listy pracowników.

### Android / Chrome

1. Otwórz osiągalny adres HTTPS w Chrome na Androidzie. Instalacja PWA nie jest
   warunkiem kodu aplikacji, jeśli przeglądarka udostępnia wymagane API, ale
   zainstalowana PWA najlepiej odtwarza docelowy sposób użycia.
2. Zatwierdź urządzenie i ustaw PIN tak samo jak na iPhonie.
3. Zaznacz „Powiadomienia na tym urządzeniu” i zaakceptuj zgodę Chrome/Android.
4. Zamknij aplikację, zmień Wi-Fi na dane komórkowe lub inną sieć i wywołaj
   oba zdarzenia z konta managera. Powiadomienia mają nadal docierać.
5. Otwórz jedno powiadomienie przy zablokowanym PIN-ie. Szczegóły mają pojawić
   się dopiero po poprawnym odblokowaniu.
6. Wyłącz powiadomienia dla instalacji i potwierdź, że kolejne zdarzenie nadal
   trafia do historii pod dzwonkiem po otwarciu aplikacji, ale nie jest wysyłane
   jako push na tę instalację.
