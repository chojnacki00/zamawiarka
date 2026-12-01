---
id: ustawienia-generatora
title: Ustawienia generatora
category: Grafik
order: 22
access: can_manage_schedule
---
# Ustawienia generatora

Wejdź w **Grafik → Ustawienia → Reguły generatora automatycznego**. Te
ustawienia dotyczą wyłącznie automatycznego układania grafiku. Nie zmieniają
zasad ręcznego przypisywania pracowników.

## Kto ma dostęp

Ustawienia Grafiku może otworzyć właściciel oraz osoba z uprawnieniem
**Zarządzanie grafikiem i dyspozycyjnością pracowników**. To uprawnienie nie
daje dostępu do zarządzania zespołem ani profilami uprawnień.

Do ustawień wejdziesz z menu **Grafik → Ustawienia**.

## Tryby zasad

Każda zasada pobierana z profilu zatrudnienia może mieć jeden z trzech trybów:

- **Twarda zasada** — generator jej nie naruszy, nawet jeżeli pozostawi zmianę
  nieobsadzoną;
- **Sugestia** — nie blokuje automatycznego przydziału. Generator spróbuje jej
  przestrzegać, a każde odstępstwo pokaże jako ostrzeżenie;
- **Wyłączona** — zasada nie wpływa na automatyczne układanie grafiku.

Przełącznik **Uwzględniaj profile zatrudnienia** włącza albo wyłącza wszystkie
zasady pochodzące z profili. Po jego wyłączeniu nadal obowiązują podstawowe
warunki, takie jak aktywność pracownika, posiadane stanowisko, minimum
kompetencji, dyspozycyjność i brak nakładających się zmian.

Pola profilu opisuje artykuł
[„Profile zatrudnienia”](/pomoc/profile-zatrudnienia).

## Kompetencje i gwiazdki

Przy ustawieniu **Uwzględniaj** generator preferuje wyższą ocenę kompetencji,
gdy porównuje pracowników spełniających pozostałe warunki. Przy ustawieniu
**Ignoruj** liczba gwiazdek nie wpływa na wybór między dopuszczonymi
pracownikami.

**Minimum dla generatora** działa niezależnie od tego przełącznika. Pracownik
z oceną poniżej minimum nie otrzyma automatycznego przydziału na dane
stanowisko również przy ustawieniu **Ignoruj**. Manager nadal może przypisać go
ręcznie.

## Jak generator wybiera propozycję

Generator kolejno:

1. przestrzega aktywnych twardych ograniczeń;
2. stara się obsadzić jak najwięcej wymaganych zmian;
3. chroni prośby o wolne przed uzupełnianiem docelowych godzin;
4. dąży do realizacji celów godzinowych całej załogi;
5. przy włączonym uwzględnianiu gwiazdek dopasowuje pracowników do ich
   mocniejszych stanowisk.

Niższa ocena kompetencji nie powinna sama pozbawić pracownika godzin, jeżeli
spełnia ustawione minimum.

**Nie mogę** wyklucza pracownika z automatycznego przydziału w danym dniu.
**Prośba o wolne** jest silną preferencją, ale nie zakazem. Generator może ją
naruszyć, jeżeli bez tego nie obsadzi zmiany. Samo uzupełnienie celu
godzinowego nie jest wystarczającym powodem do naruszenia prośby.

Generator przeszukuje ograniczoną liczbę wariantów. Przy wielu ograniczeniach
może pozostawić nieobsadzone zmiany i nie gwarantuje najlepszego możliwego
układu. Zawsze sprawdź propozycję przed jej zastosowaniem.

Generowanie i sprawdzanie propozycji opisuje artykuł
[„Uzupełnianie i publikowanie grafiku”](/pomoc/uzupelnianie-i-publikowanie-grafiku).

## Kiedy zmiany zaczną działać

Podczas tworzenia nowego grafiku, po wybraniu **Utwórz grafik**, aplikacja
zapamiętuje ustawienia generatora, profile, wymiary pracy, kompetencje i
dyspozycje. Późniejsza zmiana tych danych nie aktualizuje istniejącego grafiku.
Ponowne generowanie tego grafiku korzysta z zapamiętanych ustawień. Aby użyć
nowych wartości, utwórz nowy grafik.
