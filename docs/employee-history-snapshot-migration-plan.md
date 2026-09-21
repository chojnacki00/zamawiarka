# Plan audytu starszych snapshotów pracowników

Usuwanie profilu pracownika nie odczytuje ani nie modyfikuje grafików. Nowe
grafiki i operacje publikowania zapisują wymagane snapshoty nazw w chwili
tworzenia danych historycznych.

Starsze grafiki, które powstały przed wprowadzeniem kompletnych snapshotów,
mogą zostać sprawdzone wyłącznie przez osobną, świadomie uruchamianą operację
administracyjną. Nie jest to migracja wykonywana przy starcie aplikacji ani
część usuwania pracownika.

## Proponowany przebieg

1. Uruchomić odczytowy dry-run dla jednej, jawnie wskazanej restauracji.
2. Sprawdzić `grafik_dni.workingShifts`, `grafik_dni.publishedShifts` oraz
   `grafik_opublikowane_dni.shifts` pod kątem przypisań z `employeeId`, ale bez
   `employeeNameSnapshot`.
3. Sprawdzić nagłówki `grafiki` pod kątem identyfikatorów autorów bez snapshotu
   nazwy.
4. Przygotować raport zawierający wyłącznie identyfikator grafiku, datę,
   `employeeId` i rodzaj brakującego snapshotu. Dry-run nie wykonuje zapisów.
5. Przed ewentualną migracją utworzyć kopię danych i wymagać jawnego
   zatwierdzenia Administratora.
6. Uzupełniać wyłącznie puste snapshoty. Nie zmieniać istniejących snapshotów,
   przydziałów, godzin, stanowisk, `employeeId` ani rewizji publikacji.
7. Jeżeli nazwy nie można wiarygodnie ustalić z zachowanego profilu lub innego
   autorytatywnego źródła, pozostawić wpis bez zmiany i wykazać go w raporcie.
8. Najpierw wykonać i przetestować narzędzie na Emulatorze
   `demo-gastromanager`. Projekt testowy i produkcyjny wymagają osobnej,
   wyraźnej zgody.

Stare rekordy profili z `archived: true` pozostają obsługiwane zgodnościowo.
Nie są automatycznie migrowane ani usuwane.
