---
id: profile-zatrudnienia
title: Profile zatrudnienia
category: Grafik
order: 24
access: can_manage_employees, can_manage_schedule
---
# Profile zatrudnienia

Profil zatrudnienia zawiera cele i ograniczenia czasu pracy, które można
przypisać wielu pracownikom. Wejdź w **Ustawienia → Profile zatrudnienia**.
Wybierz **+**, aby utworzyć profil, albo wybierz profil z listy, aby go
edytować.

## Informacje podstawowe

- **Nazwa profilu** — nazwa widoczna podczas przypisywania profilu
  pracownikowi;
- **Opis** — opcjonalna informacja dla managera.

## Godziny i okres rozliczeniowy

- **Docelowa liczba godzin** — liczba godzin, do której generator dąży. Cel
  może dotyczyć tygodnia, miesiąca albo całego okresu rozliczeniowego;
- **Okres rozliczeniowy** — czas, w którym mają zostać wyrównane godziny.
  Ustaw jego długość w tygodniach albo miesiącach. Jeden tydzień jest liczony
  od poniedziałku do niedzieli, a jeden miesiąc obejmuje miesiąc kalendarzowy.
  Dla kilku tygodni wskaż datę rozpoczęcia cyklu, a dla kilku miesięcy —
  miesiąc rozpoczęcia;
- **Dopuszczalne odchylenie od celu** — pola **Mniej o maks.** i **Więcej o
  maks.** wyznaczają przedział prawidłowej realizacji celu. Każdy wynik od celu
  pomniejszonego o dolne odchylenie do celu powiększonego o górne odchylenie,
  łącznie z granicami, jest dla generatora równie dobrym spełnieniem celu;
- **Maksymalna liczba godzin dziennie** — najwyższa liczba godzin pracy w
  jednym dniu;
- **Maksymalna liczba godzin tygodniowo** — najwyższa łączna liczba godzin w
  tygodniu.

Cel godzinowy nie jest maksimum. Generator stara się zbliżyć pracownika do
celu. Maksimum jest osobną granicą i nie zostanie przekroczone, gdy dana zasada
ma w ustawieniach generatora tryb **Twarda zasada**.

Znaczenie trybów opisuje artykuł
[„Ustawienia generatora”](/pomoc/ustawienia-generatora).

## Odpoczynek i dni pracy

- **Przerwa między zmianami** — minimalny czas od zakończenia jednej zmiany do
  rozpoczęcia następnej;
- **Odpoczynek tygodniowy** — minimalny nieprzerwany odpoczynek w tygodniu;
- **Dni pracy z rzędu** — maksymalna liczba kolejnych dni pracy;
- **Rotacja sobót i niedziel** — maksymalna liczba kolejnych pracujących sobót
  i niedziel. Oba dni są liczone osobno.

Każdą zasadę możesz oznaczyć jako **Aktywne** albo **Nie dotyczy**.

## Przerwy w trakcie pracy

Dla każdej przerwy możesz ustawić:

- po ilu godzinach pracy przysługuje;
- jej długość w minutach.

Przerwy są informacją organizacyjną. Ustal je zgodnie z obowiązującymi
przepisami i zasadami zatrudnienia. Nie wpływają na układanie grafiku, zliczanie
godzin ani ostrzeżenia przy automatycznym lub ręcznym przypisywaniu zmian.

## Przypisz profil pracownikowi

Profil przypiszesz w **Ustawienia → Zespół i Pracownicy**, w sekcji
**Zatrudnienie i wynagrodzenie**. W tym samym miejscu ustawisz **Wymiar pracy**
od 5% do 200%.

Wymiar pracy proporcjonalnie przelicza tylko:

- docelową liczbę godzin;
- oba pola dopuszczalnego odchylenia;
- maksimum godzin tygodniowo.

Nie zmienia maksimum dziennego, odpoczynków, liczby dni pracy z rzędu, rotacji
weekendów ani przerw.

Profilu przypisanego do aktywnego lub nieaktywnego pracownika nie można usunąć.
Najpierw zmień przypisanie w profilu pracownika.

## Kiedy zmiany zaczną działać

Podczas tworzenia nowego grafiku, po wybraniu **Utwórz grafik**, aplikacja
zapamiętuje profil i wymiar pracy każdego pracownika. Późniejsza edycja profilu
lub wymiaru nie zmienia istniejącego grafiku. Jego ponowne generowanie nadal
korzysta z wcześniej zapamiętanych wartości. Aby użyć nowych danych, utwórz
nowy grafik.
