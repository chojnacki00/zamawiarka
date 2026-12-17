# Czas pracy — etapy 2–4

## Zakres

Etap 2 obejmuje własne rozpoczęcie i zakończenie pracy oraz własną historię. Etap 3 dodaje podgląd zespołu i zapisywanie bieżącego rozpoczęcia lub zakończenia za inną osobę. Etap 4 dodaje korekty, ręczne uzupełnianie oraz anulowanie wpisów z audytem. Nadal nie obejmuje QR, terminala, przerw, spóźnień, naliczania płac ani powiązania z grafikiem.

## Dane

Rejestr znajduje się poza `app/state`:

- `restaurants/{restaurantId}/workTimeEmployees/{employeeId}` — bieżący stan i identyfikator otwartej obecności;
- `.../entries/{entryId}` — niezmienne rozpoczęcie i jednorazowo dopisane zakończenie;
- `.../operations/{requestId}` — trwały wynik żądania zapewniający bezpieczne ponowienie.

Wpis ma `schemaVersion: 1`, czasy UTC nadane przez backend, `employeeId`, autora, identyfikator sesji i urządzenia oraz źródło `self_device`. Pola `scheduleAssignmentId` i `correctionState` pozostawiają miejsce na późniejsze powiązanie z grafikiem i korekty. Czas trwania oznacza wyłącznie faktyczny odstęp pomiędzy zapisanym wejściem i wyjściem — nie jest czasem zatwierdzonym ani płatnym.

W aplikacji nie ma jeszcze konfigurowalnej strefy restauracji. Etap 2 używa dotychczasowej strefy `Europe/Warsaw` i zapisuje ją przy wpisie. Dzięki temu prezentacja nie zależy od strefy telefonu i uwzględnia zmianę czasu.

## Bezpieczeństwo

Callable ustalają wykonawcę z uwierzytelnionego członkostwa. Zwykły pracownik nie może wskazać innego `employeeId` ani własnego czasu. Pracownik musi mieć aktywne członkostwo, aktywny profil z `can_use_work_time` oraz bieżącą zatwierdzoną sesję urządzenia. Operacje na innej osobie wymagają dodatkowo `can_manage_team_work_time`, które jest zależne od `can_use_work_time`. Właściciel wybiera osobę z ograniczonej listy pracowników i nie otrzymuje fikcyjnej obecności.

Lista zespołu pochodzi z projekcji `scheduleEmployees` i zwraca wyłącznie identyfikator, imię, nazwisko oraz stan aktywności. Nie zwraca e-maili, danych dostępowych ani danych kadrowych. Rozpoczęcie za inną osobę może zawierać opcjonalny opis; rozpoczęcie i zakończenie nie wymagają powodu. Wpis przechowuje autora rozpoczęcia i autora zakończenia osobno; odpowiedź dla klienta nie ujawnia UID autora.

Bezpośredni zapis i usuwanie przez Firestore są zabronione. Reguły pozwalają pracownikowi odczytać wyłącznie własny stan i własne wpisy. Operacje start/stop są transakcyjne i idempotentne, a stare żądanie zakończenia nie może zamknąć późniejszej obecności.

## Kopia zapasowa

Ręczna kopia restauracji świadomie nie obejmuje rejestru Czasu pracy. Moduł nie występuje w `MODULE_DEFINITIONS`, dlatego restore i rollback nie tworzą, nie zmieniają ani nie usuwają jego wpisów. Podczas aktywnej operacji restore nowe wejście lub wyjście jest blokowane do czasu zakończenia operacji.

## Etap 3 — zasady operacji zespołowych

- zwykły pracownik działa wyłącznie na własnym wpisie;
- uprawniony pracownik domyślnie widzi siebie i może wybrać inną osobę;
- właściciel bez profilu pracownika musi najpierw wybrać osobę;
- osoba bez konta może zostać wybrana, bo rejestrowana obecność należy do trwałego `employeeId`;
- nieaktywnej lub zarchiwizowanej osobie nie można rozpocząć pracy, ale można zakończyć jej istniejący otwarty wpis;
- zmiana osoby unieważnia oczekujące odpowiedzi starego zapytania i czyści poprzedni stan oraz komunikaty;
- odebranie uprawnienia zespołowego czyści listę i dane wybranej osoby, a pozostawia tylko dostęp własny;
- etap 3 sam nie nadaje uprawnienia do korekt; funkcje te wymagają osobnego `can_correct_work_time` dodanego w etapie 4.

## Etap 4 — korekty i anulowanie

- zmiana godzin wymaga powodu, ale sama zmiana opisu nie;
- ręcznie dodana pominięta obecność ma opcjonalny opis i źródło odróżniające ją od rejestracji urządzenia;
- anulowanie nie usuwa dokumentu: zapisuje autora, czas serwera, powód i kolejną rewizję;
- anulowane wpisy są domyślnie ukryte i nie wchodzą do sum, ale można je wyświetlić wraz z audytem;
- anulowanie otwartego wpisu atomowo zwalnia wskaźnik otwartej obecności;
- korekty, anulowanie, start, stop i ręczne dodanie podlegają kontroli konfliktów i bezpiecznemu ponawianiu;
- filtr historii przyjmuje koniec z dokładnością do minuty, a backend używa początku następnej minuty jako granicy wyłącznej.

## Kolejne etapy — bez implementacji

- **Dalsze uprawnienia zespołowe.** `can_manage_team_work_time` nadal nie pozwala korygować ani anulować wpisów; służy do tego osobne `can_correct_work_time`.
- **Rejestracja przez QR.** Kod wyświetlany w lokalu otrzyma osobne uprawnienie do wyświetlania. W dalszym etapie można przygotować tryb terminala. Obecne przyciski bez QR są rozwiązaniem developmentowym i nie potwierdzają fizycznej obecności pracownika w lokalu.
- **Retencja historii.** Proponowany okres to 2 lata, ale wartość oraz zasady wymagają osobnej decyzji. Na tym etapie nic nie jest usuwane; nie ma Schedulera ani polityki TTL.

Modułu Czas pracy nie należy wdrażać do aplikacji głównej przed ukończeniem oraz przetestowaniem kolejnych zabezpieczeń wymaganych dla docelowego sposobu rejestracji.
