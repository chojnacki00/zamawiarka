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

## Wyczyść dyspozycje

Opcja **Wyczyść dyspozycje** w widoku **Grafik → Dyspozycje** usuwa wybrane
wpisy z podanego zakresu dat. Obejmuje również wpisy managera poza okresami i
dyspozycje zachowane po usunięciu okresu. Nie usuwa przypisanego
zapotrzebowania.

Sposób wpisywania dostępności i kontrolę obsady opisuje artykuł
[„Wprowadzanie dyspozycji”](/pomoc/wprowadzanie-dyspozycji).
