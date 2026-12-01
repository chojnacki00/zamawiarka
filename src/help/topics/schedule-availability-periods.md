---
id: okresy-dyspozycji
title: Okresy dyspozycji
category: Grafik
order: 10
access: can_manage_schedule
---
# Okresy dyspozycji

Okres dyspozycji wyznacza dni, na które pracownicy mogą podawać swoją
dostępność. Przy pierwszym otwarciu okresu aplikacja zapisuje dla każdego dnia
zapotrzebowanie potrzebne później do utworzenia grafiku.

## Utwórz okres

Wejdź w **Grafik → Dyspozycje → Okresy dyspozycji** i wybierz **+**. Uzupełnij:

- **Nazwa okresu**;
- **Model zapotrzebowania**;
- **Data od** i **Data do**;
- **Termin wprowadzania zmian dyspozycji**;
- w razie potrzeby **Dni wyłączone z dyspozycji**.

Model zapotrzebowania określa, ilu pracowników, na jakich stanowiskach i w
jakich godzinach potrzeba danego dnia. W dniach wyłączonych pracownicy nie
wpisują dyspozycji.

Po zapisaniu powstaje szkic. Możesz jeszcze zmienić jego nazwę, daty, model,
termin i dni wyłączone. Model możesz też wybrać później, ale jest wymagany przed
pierwszym otwarciem okresu. Zapisane okresy nie mogą obejmować tych samych dni.

Po pierwszym otwarciu nazwa, model zapotrzebowania oraz daty **od–do** są
zablokowane. Nadal możesz zmienić termin przyjmowania dyspozycji i dni
wyłączone.

## Dni wyłączone z dyspozycji

Listę **Dni wyłączonych z dyspozycji** możesz zmienić w szkicu, podczas
otwartego okresu i po jego wstrzymaniu. Nie trzeba usuwać ani tworzyć okresu
ponownie.

W selektorze dni wybierz **Zapisz**, aby przenieść wybór do formularza. Następnie
wybierz **Zapisz zmiany**, aby utrwalić go w okresie. **Wyjdź** zamyka formularz
bez zapisywania. Jeżeli zmienisz wstrzymany okres i od razu chcesz go otworzyć,
wybierz **Zapisz i otwórz ponownie**.

W otwartym okresie możesz wybrać **Zapisz zmiany**, aby pozostawić okres otwarty,
albo **Zapisz i wstrzymaj**, aby jednocześnie zapisać zmiany i zakończyć
przyjmowanie dyspozycji.

Po wyłączeniu dnia pracownicy nie mogą zapisywać na niego własnej dyspozycji.
Dotychczasowe wpisy pracowników i managera pozostają zachowane. Gdy ponownie
włączysz dzień, zapisane wpisy są znowu dostępne.

Wyłączenie dnia z dyspozycji nie oznacza, że lokal jest nieczynny. Nie zmienia
zapotrzebowania ani istniejących grafików.

## Otwórz dyspozycje

W szkicu wybierz **Otwórz dyspozycje**. Od tego momentu pracownicy mogą
wpisywać dyspozycje aż do końca dnia wskazanego jako termin. Pierwsze otwarcie
przypisuje wybrany model zapotrzebowania do dni okresu.

Wybierz **Wstrzymaj**, aby wcześniej zakończyć przyjmowanie wpisów. Wstrzymany
okres możesz otworzyć ponownie przyciskiem **Otwórz ponownie**, jeżeli jego
zakres jeszcze nie minął. Ustaw wtedy nowy termin. Po upływie terminu okres
również można otworzyć ponownie na tych samych zasadach.

Przed utworzeniem grafiku zbieranie dyspozycji dla całego jego zakresu musi być
zakończone. Wstrzymaj odpowiednie okresy albo poczekaj na upływ ich terminów.

## Zmiany w zespole w trakcie okresu

Nie musisz usuwać ani ponownie otwierać okresu po zmianie zespołu. Nowy
pracownik po otrzymaniu dostępu widzi otwarty okres i może podać dyspozycję.

Dodanie pracownikowi stanowiska nie usuwa jego wcześniejszych dyspozycji.
Aktualne stanowiska pracowników są uwzględniane przy sprawdzaniu obsady oraz
podczas tworzenia nowego grafiku. Grafiki utworzone wcześniej pozostają bez
zmian.

## Ostrzeżenie o nieobsadzonych miejscach

Jeżeli zachowane dyspozycje nie wystarczą przy wybranym modelu, przed otwarciem
zobaczysz daty, stanowiska, godziny i liczbę nieobsadzonych miejsc. Możesz
wrócić albo wybrać **Otwórz mimo nieobsadzonych**. Otwarcie mimo ostrzeżenia nie
zmienia zapisanych dyspozycji.

## Usuń okres

Nigdy nieotwarty szkic można usunąć od razu. Otwarty okres trzeba najpierw
zatrzymać przyciskiem **Wstrzymaj**.

Usunięcie otwartego wcześniej okresu zawsze usuwa sam okres oraz przypisane do
jego dni zapotrzebowanie. Szablon modelu zapotrzebowania pozostaje. Przed
usunięciem wybierasz, czy usunąć także **Dyspozycje pracowników**,
**Dyspozycje managera** i **Poprawki managera**.

Zachowane wpisy mogą zostać ponownie wykorzystane po utworzeniu i otwarciu
nowego okresu na te same dni. Istniejące grafiki pozostają bez zmian.

## Gdy wybrano niewłaściwy model

Dopóki okres jest szkicem i nie był jeszcze otwierany, otwórz go z listy i
zmień **Model zapotrzebowania**.

Po pierwszym otwarciu modelu nie można już zmienić w tym okresie. Jeśli okres
jest otwarty, najpierw wybierz **Wstrzymaj**. Następnie usuń okres, zachowując
potrzebne dyspozycje, utwórz nowy okres na te same dni i wybierz właściwy model.
Nowy okres nie zmienia wcześniej utworzonych grafików.

## Usuń dyspozycje managera z kilku dni

W kalendarzu dyspozycji wybierz widok **Pracownik**, włącz zaznaczanie dni i
wskaż daty, które chcesz zmienić. Następnie wybierz
**Usuń dyspozycje managera** i potwierdź operację.

Usunięte zostaną tylko wpisy managera wybranego pracownika w zaznaczonych
dniach. Dni bez takiego wpisu są pomijane. Własne dyspozycje pracownika
pozostają zapisane i ponownie zaczynają obowiązywać.

## Wyczyść dyspozycje

Opcja **Wyczyść dyspozycje** w widoku **Grafik → Dyspozycje** usuwa wybrane
wpisy z podanego zakresu dat. Obejmuje również wpisy managera poza okresami i
dyspozycje zachowane po usunięciu okresu. Nie usuwa przypisanego
zapotrzebowania.

Sposób wpisywania dostępności i kontrolę obsady opisuje artykuł
[„Wprowadzanie dyspozycji”](/pomoc/wprowadzanie-dyspozycji).
