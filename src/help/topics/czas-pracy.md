---
id: czas-pracy
title: Czas pracy
category: Pierwsze kroki
order: 45
access: can_use_work_time
---
# Czas pracy

W module **Czas pracy** możesz zapisać rozpoczęcie i zakończenie pracy oraz sprawdzić historię obecności.

## Rozpoczęcie i zakończenie

Otwórz **Czas pracy → Start/Stop**. Wybierz **START** lub **STOP**. Jeżeli Twój profil wymaga kodu QR, zeskanuj aktualny kod pokazany w lokalu, a następnie potwierdź operację. Samo zeskanowanie kodu nie zapisuje obecności. Przy rozpoczęciu możesz dodać opcjonalny **Opis zmiany**.

Po zakończeniu wybierz **STOP** i potwierdź zapis.

Jeżeli masz uprawnienie **Rejestracja obecności PIN-em bez QR**, własny START/STOP nie wymaga kodu QR. Jest to dodatkowe zaufanie nadane w profilu uprawnień. W odblokowanej aplikacji nie wpisujesz PIN-u ponownie.

Na ekranie PIN możesz wybrać **Start/Stop**. Aplikacja przed rozpoczęciem sprawdza aktualne uprawnienia. Gdy wymagany jest QR, skanujesz kod bez odblokowywania pozostałych części aplikacji. Gdy masz uprawnienie **Rejestracja obecności PIN-em bez QR**, najpierw potwierdzasz swój lokalny PIN. Nadanie lub odebranie tego uprawnienia nie wymaga ponownego dodawania urządzenia. Po zapisaniu, anulowaniu albo wybraniu **Wróć do logowania** aplikacja pozostaje zablokowana.

Jeżeli skaner nie może uruchomić aparatu, zezwól przeglądarce na jego użycie i spróbuj ponownie. Urządzenie bez aparatu nie zastępuje wymaganego kodu QR wpisaniem PIN-u. Użyj telefonu z aparatem albo poproś uprawnionego managera o zarejestrowanie obecności.

Jeśli zapomnisz wybrać **STOP**, skontaktuj się z osobą zarządzającą obecnością. Może zakończyć otwartą obecność teraz, a osoba z prawem korekt może wybrać **Edytuj obecność**, poprawić godzinę wejścia lub opis i zdecydować, czy wpis ma zostać zakończony. Zmiana godzin wymaga podania powodu.

Każda operacja wymaga połączenia z internetem. Poczekaj na potwierdzenie aplikacji. Jeśli odpowiedź nie nadejdzie, wybierz **Sprawdź stan ponownie** przed ponowieniem czynności.

## Historia i zakres

W historii domyślnie zobaczysz bieżący miesiąc — od pierwszego dnia o 00:00 do ostatniego dnia o 23:59. Po zmianie daty **Od** aplikacja ustawi koniec tego miesiąca i godzinę 23:59. Możesz je później zmienić. Wyniki odświeżą się po wybraniu **Zastosuj**. Wybrana minuta końcowa jest wliczana w całości. Zakres obejmuje wpisy, które przecinają wybrany czas, także rozpoczęte wcześniej.

Pod listą zakresu zobaczysz **Łączny czas w wybranym zakresie**. Aplikacja liczy tylko część obecności należącą do zakresu. Jeśli praca nadal trwa, licznik aktualizuje się co sekundę. Otwarty wpis jest oznaczony jako **OTWARTA**.

## Korekty

Osoba z uprawnieniem **Korygowanie czasu pracy** może poprawić początek i koniec wpisu, zmienić jego opis, uzupełnić zapomniane zakończenie albo wybrać **Dodaj obecność**, aby dopisać brakujący wpis z przeszłości. Przy otwartym wpisie opcja **Zakończ obecność** jest domyślnie wyłączona, więc można poprawić samo wejście lub opis bez zamykania obecności. Po jej włączeniu pojawią się pola wyjścia. Zmiana godzin wymaga powodu i potwierdzenia wartości przed oraz po zmianie. Sama zmiana opisu nie wymaga powodu. Przy ręcznym dodaniu obecności można podać opcjonalny opis.

Pierwotna rejestracja pozostaje w historii. Wybierz ikonę informacji, aby sprawdzić źródło wpisu, obowiązujące i pierwotne godziny, opis oraz historię zmian. Wpis dodany ręcznie jest wyraźnie oznaczony i nie jest przedstawiany jako rejestracja urządzenia.

Uprawniona osoba może anulować błędny wpis. Anulowanie nie usuwa go trwale — zapisuje autora, czas i powód. Anulowany wpis pozostaje widoczny w historii, ale nie jest wliczany do sumy godzin. Zwykły pracownik nie może sam poprawiać ani anulować swoich godzin bez tego uprawnienia. Jeśli zauważysz błąd, skontaktuj się z managerem.

Kod QR potwierdza użycie aktualnego kodu danej restauracji, ale nie jest niepodważalnym dowodem fizycznej obecności w lokalu.

## Obecność zespołu

Osoba z uprawnieniem **Zarządzanie obecnością zespołu** może wybrać pracownika w ekranie **Start/Stop** albo **Historia obecności**. Lista obejmuje również osoby, które nie aktywowały jeszcze konta.

Rozpoczynając pracę za inną osobę, możesz dodać opcjonalny opis. Rozpoczęcie i zakończenie wymagają potwierdzenia, ale nie wymagają powodu. W szczegółach historii będzie widoczne, kto wykonał operację i z jakiego źródła pochodzi wpis. Nieaktywnej lub zarchiwizowanej osobie nie można rozpocząć pracy. Jeżeli ma już otwartą obecność, uprawniona osoba może ją zakończyć.

Zwykły pracownik nadal widzi i rejestruje wyłącznie własną obecność. Właściciel restauracji wybiera pracownika z listy — aplikacja nie tworzy dla właściciela fikcyjnego profilu pracownika.

Zakres historii może obejmować najwyżej 366 dni. Jeżeli historia jednej osoby przekroczy bezpieczny limit przetwarzania, aplikacja pokaże komunikat zamiast niepełnej sumy.
