# Kontrakt pierwszej wersji generatora grafiku

## Cel i zakres dokumentu

Dokument opisuje wyłącznie dane i kod potrzebne do zbudowania czystego
silnika generatora. Silnik powinien powstać w osobnym module, np.
`src/domain/scheduleGenerator/`, bez zależności od Vue, Pinia i Firebase.
Ma przyjmować gotowy snapshot, nie modyfikować wejścia i zwracać jedną
propozycję w pamięci. Zapis do Firestore i publikacja pozostają zadaniem
warstwy aplikacyjnej.

W każdym rozdziale oznaczenia są jawne:

- **Fakt** — zachowanie lub pole istniejące obecnie w kodzie.
- **Propozycja** — docelowy kontrakt albo decyzja implementacyjna.
- **Brak/decyzja** — luka wymagająca uzupełnienia lub ustalenia.

## Założenia przyjęte dla pierwszej wersji

- przydziały `MANUAL` są nienaruszalne;
- przydziały `AUTO` mogą zostać przeliczone;
- generator nie dzieli i nie skraca zmian;
- pracownik może mieć kilka nienakładających się zmian jednego dnia, jeśli
  nie narusza innych ograniczeń;
- brak stanowiska, kompetencja `0` albo kompetencja poniżej ustawionego
  `minimumAutomaticStars` wyklucza kandydata z automatycznego przydziału;
- kompetencje mają skalę `1–5`: przy minimum ustawionym na `1` ten poziom jest
  dopuszczony jako rezerwowy, a `5` oznacza pełną kompetencję;
- `preferred_off` jest silną preferencją wolnego, ale nie zakazem;
- `unavailable` oraz `partial`, które nie obejmuje całej zmiany, wykluczają;
- ocena dotyczy całego grafiku, a nie kolejnych stanowisk niezależnie;
- wakat bez dopuszczalnego kandydata pozostaje pusty z wyjaśnieniem;
- wynik zawiera jeden najlepszy wariant;
- wynik nie jest automatycznie zapisywany ani publikowany.

## Mapa istniejących plików

| Plik | Faktyczna odpowiedzialność |
| --- | --- |
| `src/stores/scheduleDraftsStore.js` | Tworzenie nagłówka i dni grafiku, zapis snapshotu planowania, odczyt wersji roboczej, ręczne przypisania, publikowanie. |
| `src/utils/schedulePlanningContext.js` | Budowanie i odtwarzanie wersjonowanego snapshotu pracowników, stanowisk, profili, dyspozycji i ustawień generatora. |
| `src/utils/scheduleAssignments.js` | Rozróżnienie `MANUAL`/`AUTO`, zwykłych wakatów i ręcznych zmian dodatkowych oraz liczniki. |
| `src/utils/employmentRules.js` | Skalowanie profilu wymiarem pracy oraz część ostrzeżeń: godziny dzienne, tygodniowe, tygodniowy cel i kolejne dni. |
| `src/utils/employeeAssignments.js` | Stanowiska pracownika, gwiazdki kompetencji i stawki. |
| `src/utils/scheduleAvailability.js` | Identyfikatory i operacje formularza dyspozycji. |
| `src/utils/scheduleCreationValidation.js` | Zakresy dat, konflikty grafików i podstawowa kontrola ciągłości z poprzednim dniem. |
| `src/stores/scheduleGeneratorSettingsStore.js` | Normalizacja trybów `hard`, `suggestion`, `off` i progu gwiazdek. |
| `src/stores/scheduleEmploymentProfilesStore.js` | Struktura oraz walidacja profili zatrudnienia. |
| `src/stores/scheduleDemandModelsStore.js` | Odczyt i zapis modeli zapotrzebowania. |
| `src/views/grafik/GrafikSzablonEdytorView.vue` | Edycja tygodniowego modelu zapotrzebowania. |
| `src/views/grafik/GrafikRoboczyView.vue` | Obecna ręczna lista kandydatów i duża część oceny kandydata osadzona w Vue. |
| `src/utils/schedulePublication.js` | Prywatny snapshot publikacji (`publishedShifts`) i rewizje. |
| `src/utils/schedulePublicProjection.js` | Odchudzona wersja grafiku widoczna dla pracownika. |

## Faktyczne struktury danych

### Nagłówek grafiku — `users/{restaurantId}/grafiki/{scheduleId}`

**Fakt.** Nowy dokument zawiera co najmniej:

```js
{
  id,
  name,
  dateFrom,
  dateTo,
  lifecycleStatus: "ready",
  publicationStatus: "unpublished" | "partially_published" | "published",
  publishedUntil: null | "YYYY-MM-DD",
  daysCount,
  vacanciesCount,
  assignedCount,
  unfilledCount,
  extraShiftsCount,
  workingRevision,
  publishedRevision,
  hasUnpublishedChanges,
  unpublishedChangedDayIds: [],
  continuity: {
    previousDate,
    previousDayWasPublished,
    warningAcknowledgedAt,
    warningAcknowledgedBy
  },
  planningContextVersion: 3,
  planningContextDocumentsCount,
  planningContextCollection: "grafik_aktualizacje",
  schemaVersion: 1
}
```

### Dzień grafiku — `users/{restaurantId}/grafik_dni/{YYYY-MM-DD}`

**Fakt.** Identyfikatorem dnia jest data. Jeden dzień należy do jednego
grafiku i zawiera:

```js
{
  id: "YYYY-MM-DD",
  scheduleId,
  date: "YYYY-MM-DD",
  demandModelId,
  demandModelNameSnapshot,
  demandModelVersionSnapshot,
  employeeIds: [],
  positionIds: [],
  workingShifts: [],
  publishedShifts: [],
  workingRevision,
  publishedRevision,
  hasUnpublishedChanges,
  schemaVersion: 1
}
```

`workingShifts` jest edytowalną wersją roboczą. `publishedShifts` jest
prywatnym snapshotem ostatniej publikacji. Osobne kolekcje
`grafiki_opublikowane` i `grafik_opublikowane_dni` zawierają odchudzoną
projekcję dla pracowników. Generator może pracować tylko na
`workingShifts`; publikacja nie jest jego częścią.

### Zwykły wakat i przypisana zmiana

**Fakt.** Model zapotrzebowania tworzy po jednym wakacie na każdą osobę:

```js
{
  id,
  shiftGroupId,
  positionId,
  positionNameSnapshot,
  positionColorSnapshot, // opcjonalne w starszych danych
  from: "HH:mm",
  to: "HH:mm",
  employeeId: null,
  employeeNameSnapshot: null,
  assignmentSource: null,
  decision: null,
  warnings: []
}
```

Po ręcznym obsadzeniu `employeeId` i `employeeNameSnapshot` są wypełnione,
`assignmentSource` ma wartość `MANUAL`, a `decision` może zawierać:

```js
{
  competency,
  availabilityType,
  availabilitySource,
  availabilityLabel,
  godModeAccepted // true, jeśli manager zaakceptował ostrzeżenia
}
```

**Fakt.** Stała `AUTO` oraz `isAutomaticAssignment()` istnieją, ale kod nie
tworzy jeszcze automatycznych przypisań. Ręczna zmiana dodatkowa ma
`origin: "MANUAL_EXTRA"` i `assignmentSource: "MANUAL"`.

**Fakt.** `canGeneratorModifyShift()` dopuszcza pusty zwykły wakat oraz
istniejący przydział `AUTO`. Nadal chroni `MANUAL` oraz `MANUAL_EXTRA`.

### Model zapotrzebowania

**Fakt.** Dokument `scheduleDemandModels/{modelId}` zawiera nazwę, status
oraz obiekt `days` z kluczami `monday`…`sunday`. Element dnia ma postać:

```js
{
  id,
  positionId,
  from: "HH:mm",
  to: "HH:mm",
  requiredPeople: 1..99
}
```

Podczas tworzenia grafiku model jest zamieniany na `shiftGroups`, a następnie
na trwałe wakaty w dokumentach dni. Generator nie powinien później pobierać
żywego modelu zapotrzebowania.

### Pracownik i kompetencje

**Fakt.** Dokument pracownika zawiera m.in.:

```js
{
  id,
  imie,
  nazwisko,
  aktywny,
  employmentProfileId: null | string,
  employmentPercentage: 5..200,
  positionAssignments: [{
    positionId,
    competencyStars: 1..5,
    hourlyRateOverride: null | number
  }],
  scheduleSettings: object // kopiowane jako individualScheduleSettings
}
```

W snapshotcie planowania `positionAssignments` zawiera tylko `positionId`
i `competencyStars`. Dane finansowe są celowo pomijane. Pracownik bez
profilu ma `effectiveEmploymentRules: null`.

### Profil zatrudnienia i wymiar

**Fakt.** Profil zawiera:

```js
{
  id, name, description, profileVersionNumber, profileVersionId,
  targetHours: { applies, amount, unit: "week" | "month" | "settlementPeriod" },
  settlementPeriod: {
    applies,
    amount,
    unit: "week" | "month",
    startDate: null | "YYYY-MM-DD"
  },
  targetTolerance: { applies, minusHours, plusHours },
  maximumDailyHours: { applies, hours },
  maximumWeeklyHours: { applies, hours },
  minimumRest: { applies, hours },
  minimumWeeklyRest: { applies, hours },
  maximumConsecutiveDays: { applies, days },
  weekendRotation: {
    applies,
    maxConsecutiveSaturdays,
    maxConsecutiveSundays
  },
  breaks: [{
    id, applies, afterHours, minutes,
    includedInWorkTime // opcjonalne pole zgodnościowe, bez wpływu na obliczenia
  }]
}
```

`getScaledEmploymentProfile()` skaluje przez wymiar pracy cel, tolerancję i
maksimum tygodniowe. Nie skaluje maksimum dziennego, odpoczynków, kolejnych
dni, weekendów ani przerw. Efektywny wynik jest zapisywany w snapshotcie
pracownika jako `effectiveEmploymentRules`.

Okres rozliczeniowy ma wyłącznie jednostki `week` i `month`. Domyślny
profil korzysta z `1 month`. Granice są wyznaczane następująco:

- `1 month` — pełny miesiąc kalendarzowy, bez ręcznego początku;
- kilka miesięcy — cykle liczone od pierwszego dnia miesiąca zapisanego
  w `startDate`;
- `1 week` — poniedziałek–niedziela, bez ręcznego początku;
- kilka tygodni — cykle po 14, 21, 28 itd. dni od dokładnego `startDate`.

`startDate` jest zawsze `null` dla jednego tygodnia i jednego miesiąca.
Dla kilku miesięcy jest kanonicznym pierwszym dniem wybranego miesiąca.
Brak wymaganego początku nie blokuje ręcznego grafiku, ale generator zwraca
`SETTLEMENT_PERIOD_START_MISSING` z identyfikatorem i nazwą profilu.
Generator nie wylicza cykli wstecz przed zadeklarowanym początkiem. Jeżeli
zakres grafiku zaczyna się wcześniej, zwraca
`SETTLEMENT_PERIOD_RANGE_BEFORE_START` ze wskazaniem profilu oraz obu dat.
Konfiguracja jest kopiowana zarówno do snapshotu profilu, jak i do
`effectiveEmploymentRules` pracownika, dlatego późniejsza edycja profilu nie
zmienia istniejącego grafiku.

### Dyspozycyjność

**Fakt.** Dokument ma stabilne ID `{employeeId}_{date}`. Może zawierać
`employeeEntry`, `managerEntry` i pola efektywne na najwyższym poziomie.
Każdy wpis ma typ:

- `full` — może cały dzień;
- `partial` — może tylko w `timeFrom`–`timeTo`;
- `preferred_off` — prośba o wolne;
- `unavailable` — nie może pracować.

Wpis managera ma pierwszeństwo przed wpisem pracownika. Brak dokumentu
oznacza `full` ze źródłem `default`. Snapshot zapisuje osobno oba wpisy oraz
rozstrzygnięte `effective` i `effectiveSource`.

### Ustawienia generatora

**Fakt.** Snapshot zawiera znormalizowane ustawienia:

```js
{
  useEmploymentProfiles: true,
  profileRules: {
    targetHours: { mode: "hard" | "suggestion" | "off" },
    maximumDailyHours: { mode },
    maximumWeeklyHours: { mode },
    minimumRest: { mode },
    minimumWeeklyRest: { mode },
    maximumConsecutiveDays: { mode },
    weekendRotation: { mode }
  },
  competenceStars: {
    enabled,
    minimumAutomaticStars: 1..5
  }
}
```

Zapis ustawień może zgodnościowo zawierać `profileRules.breaks.mode`. Pole jest
tolerowane przy odczycie i zachowywane, ale nie wpływa na generator ani
ostrzeżenia.

`minimumAutomaticStars` jest niezależnym progiem automatycznego przydziału.
Pracownik poniżej progu może nadal zostać przypisany ręcznie, ale generator nie
wybierze go bez względu na wartość `enabled`. Pole `enabled` steruje wyłącznie
preferowaniem większej liczby gwiazdek wśród pracowników spełniających próg.

Ustawienia generatora, profile zatrudnienia, wymiar pracy, kompetencje,
stanowiska i dyspozycje są kopiowane do kontekstu planowania podczas tworzenia
grafiku. Generator istniejącego grafiku korzysta z tego zamrożonego kontekstu,
a nie z później zmienionych ustawień. Aplikacja nie ma obecnie operacji
odświeżenia kontekstu istniejącego grafiku. Aby zastosować nowe ustawienia,
profil lub wymiar pracy, trzeba utworzyć nowy grafik.

## Obecna ocena ręczna i tabela zasad

| Zasada | Obecne miejsce | Stan obecny / luka |
| --- | --- | --- |
| Przypisanie stanowiska i gwiazdki | `employeeAssignments.js`, `GrafikRoboczyView.vue` | Brak stanowiska wyklucza z listy. Widok przyjmuje minimum 1★; ustawienie `minimumAutomaticStars` nie jest używane w trybie ręcznym. |
| Pierwszeństwo wpisu managera | `schedulePlanningContext.resolveEffectiveAvailability()` oraz duplikat w `GrafikRoboczyView.vue` | Działa; generator powinien używać wersji z utila. |
| `unavailable` | `GrafikRoboczyView.vue#getAvailabilityInfo` | Tworzy ostrzeżenie możliwe do pominięcia przez God Mode. Generator ma traktować jako wykluczenie. |
| `partial` | `GrafikRoboczyView.vue#getAvailabilityInfo` | Sprawdza objęcie całej zmiany. Niepełne objęcie daje ostrzeżenie; generator ma wykluczać. |
| `preferred_off` | `GrafikRoboczyView.vue#getAvailabilityInfo` | Ostrzeżenie i gorszy ranking; zgodne kierunkowo z silną preferencją. |
| Nakładanie zmian | lokalne `rangesOverlap()` w `GrafikRoboczyView.vue` | Wykrywa nakładanie godzin, ale widok ostatecznie blokuje także każdą nienakładającą się drugą zmianę. To jest niezgodne z ustaleniem generatora. |
| Maksimum dzienne | `employmentRules.getEmploymentRuleWarnings()` | Działa na `workingShifts` bieżącego grafiku. |
| Maksimum tygodniowe | `employmentRules.getEmploymentRuleWarnings()` | Działa dla tygodnia poniedziałek–niedziela w bieżącym grafiku. |
| Cel godzin + tolerancja | `employmentRules.getEmploymentRuleWarnings()` | Sprawdzana jest tylko górna granica celu tygodniowego. Brak oceny niedoboru, miesięcy i okresu rozliczeniowego. |
| Kolejne dni pracy | `employmentRules.getEmploymentRuleWarnings()` | Działa tylko na dniach wczytanego grafiku; bez historii sprzed `dateFrom`. |
| Minimalny odpoczynek | brak wykonawczej walidacji | Dane istnieją w profilu i snapshotcie, ale reguła nie jest liczona. |
| Minimalny odpoczynek tygodniowy | brak wykonawczej walidacji | Dane istnieją, brak algorytmu. |
| Rotacja weekendów | brak wykonawczej walidacji | Dane istnieją, brak algorytmu i historii. |
| Przerwy | informacja organizacyjna | Dane są zachowywane w profilu i kontekście planowania, ale nie wpływają na przydziały, godziny ani ostrzeżenia. |
| `hard`/`suggestion`/`off` | `scheduleGeneratorSettingsStore.js` | Tryby są zapisane i zamrożone, lecz obecna ręczna ocena ich nie interpretuje. |
| God Mode | `scheduleAssignments.js`, `GrafikRoboczyView.vue` | Dotyczy tylko ręcznej decyzji i zapisuje `godModeAccepted`; generator nie może omijać reguł `hard`. |

## Historia i ciągłość

**Fakt.** Przy tworzeniu grafiku sprawdzany jest tylko dokument dnia
bezpośrednio poprzedzającego `dateFrom`. W nagłówku zostaje zapisane, czy
ten dzień miał aktywną publikację. Do `planning_context` nie są kopiowane
wcześniejsze zmiany.

**Brak blokujący.** Sam znacznik `previousDayWasPublished` nie wystarcza do
obliczenia odpoczynku, godzin tygodnia przecinającego początek grafiku,
serii dni pracy ani rotacji sobót i niedziel. Silnik potrzebuje
znormalizowanej historii opublikowanych zmian sprzed `dateFrom`. Historia
powinna zostać skopiowana do wejścia/snapshotu, a nie odczytywana na żywo
wewnątrz silnika.

## Istniejący snapshot planowania

**Fakt.** `planningContextVersion: 3` jest zapisywany atomowo razem z nowym
grafikiem w `grafik_aktualizacje`. Dokumenty mają typy:

- `meta` — ustawienia generatora i liczniki;
- `employee` — pracownik, kompetencje i efektywne reguły;
- `position` — nazwa, kolory i aktywność stanowiska;
- `employment_profile` — pełny profil źródłowy;
- `availability_day` — efektywne dyspozycje pracowników dla daty.

Wakaty oraz snapshot modelu zapotrzebowania są zapisane w `grafik_dni`, a
nie w dokumentach `planning_context`. To jest poprawne, jeśli adapter
wejściowy silnika zawsze łączy nagłówek, dni i kontekst planowania.

**Braki snapshotu dla pierwszego pełnego silnika:**

1. brak opublikowanej historii sprzed zakresu;
2. brak jednoznacznego fingerprintu całego wejścia generatora;
3. brak snapshotu zasad/wersji samego przyszłego silnika;
4. `scheduleSettings` pracownika jest kopiowane, ale nie ma obecnie
   zdefiniowanego kontraktu ani użycia;
5. dane finansowe są świadomie wyłączone — pierwszy silnik nie powinien
   deklarować optymalizacji kosztu;
6. brakuje semantyki celu miesięcznego i okresu rozliczeniowego dla grafiku,
   którego zakres nie pokrywa całego okresu.

## Proponowany kontrakt wejściowy silnika

**Propozycja.** Wszystkie wartości są zwykłymi obiektami JS, bez Timestamp,
Ref, funkcji i reaktywnych proxy.

```js
{
  contractVersion: 2,
  schedule: {
    id,
    dateFrom,
    dateTo,
    workingRevision
  },
  days: [{
    id,
    date,
    demandModelId,
    demandModelVersionSnapshot,
    workingRevision,
    shifts: [{
      id,
      shiftGroupId,
      positionId,
      positionNameSnapshot,
      from,
      to,
      origin: null | "MANUAL_EXTRA",
      employeeId: null | string,
      employeeNameSnapshot: null | string,
      assignmentSource: null | "MANUAL" | "AUTO",
      decision: null | object,
      warnings: []
    }]
  }],
  employees: [{
    id,
    fullNameSnapshot,
    active,
    positionAssignments: [{ positionId, competencyStars }],
    employmentProfileId,
    employmentPercentage,
    effectiveEmploymentRules: null | object,
    individualScheduleSettings: object
  }],
  settlementPeriods: [{
    employeeId,
    profileId,
    profileName,
    applies,
    amount,
    unit: "week" | "month",
    startDate,
    requiresStartDate,
    canResolveBoundary,
    missingDecision: null | "settlement_period_start",
    periods: [{
      dateFrom,
      dateTo,
      periodDateFrom,
      periodDateTo
    }]
  }],
  positions: [{ id, name, active }],
  availabilityByDate: {
    "YYYY-MM-DD": {
      employeeId: {
        type: "full" | "partial" | "preferred_off" | "unavailable",
        timeFrom: null | "HH:mm",
        timeTo: null | "HH:mm",
        source: "manager" | "employee" | "default"
      }
    }
  },
  generatorSettings: {
    useEmploymentProfiles,
    profileRules,
    competenceStars
  },
  history: {
    isContinuous,
    dateFrom,
    dateTo,
    days: [{
      date,
      shifts: [{ employeeId, from, to, assignmentSource }]
    }]
  },
  engine: {
    version,
    objectiveWeights,
    deterministicSeed
  }
}
```

Zasady walidacji adaptera:

- daty i godziny muszą zostać zweryfikowane przed uruchomieniem;
- każde ID stanowiska i pracownika użyte przez zmianę musi istnieć w
  snapshotcie albo być historycznym `MANUAL`, którego silnik nie dotyka;
- wejście musi być głęboko sklonowane lub zamrożone;
- `MANUAL` i `MANUAL_EXTRA` są wejściem stałym;
- puste wakaty oraz istniejące `AUTO` tworzą przestrzeń decyzyjną;
- brak ciągłej historii musi być jawny i nie może być zastąpiony zerami.

## Kontrakt wyniku globalnego solvera

```js
{
  contractVersion: 2,
  engineVersion,
  sourceScheduleId,
  sourceWorkingRevision,
  status: "complete" | "partial" | "infeasible",
  assignments: [{
    dayId,
    date,
    shiftId,
    employeeId,
    employeeNameSnapshot,
    assignmentSource: "AUTO",
    score,
    reasons: [{ code, rule, mode, value, limit, message }]
  }],
  unfilled: [{
    dayId,
    date,
    shiftId,
    reasonCode,
    hardRuleFailures: [{ code, employeeId, message }]
  }],
  employeeSummaries: [{
    employeeId,
    assignedHours,
    targetHours,
    weekends,
    suggestionPenalty
  }],
  diagnostics: {
    evaluatedCandidates,
    rejectedCandidates,
    hardViolations: 0,
    suggestionPenalty,
    tieBreakTrace: []
  }
}
```

**Fakt.** Publicznym punktem wejścia jest
`generateScheduleProposal(input)`. Zwraca również chronione przydziały
`protectedAssignments`, zbiorcze `warnings`, jawne `limitations` oraz
diagnostykę ograniczonego wyszukiwania. Nie modyfikuje przekazanego wejścia.

## Zaimplementowane wyszukiwanie globalne

**Fakt.** Pierwsza wersja używa deterministycznego beam search z
alternatywnymi stanami wcześniejszych decyzji. Wakaty są najpierw porządkowane
według liczby dopuszczalnych kandydatów, a następnie stabilnie według daty,
godzin, stanowiska i ID. Kandydat jest przy każdej decyzji ponownie oceniany
przez wspólny evaluator z uwzględnieniem przydziałów już obecnych w badanym
stanie.

Porównanie stanów jest leksykograficzne:

1. większa liczba obsadzonych wakatów;
2. mniej przydziałów w dniach z aktywną prośbą o wolne;
3. mniejsze odchylenie od celów godzinowych całej załogi, ale tylko przy
   kompletnych danych
   obejmujących całą granicę celu;
4. przy włączonym preferowaniu kompetencji: mniej dopuszczonych pracowników
   rezerwowych `1★`;
5. mniejsza kara za profilowe sugestie obciążenia i weekendów;
6. mniejsze wykorzystanie rzadkich kwalifikacji w miejscu, w którym istnieją
   bezpieczniejsze alternatywy;
7. przy włączonym preferowaniu kompetencji: większa suma gwiazdek;
8. neutralne rozłożenie obciążenia;
9. stabilny klucz z daty, ID zmiany i ID pracownika.

`preferred_off` jest stałą preferencją dyspozycyjności, a nie jedną z reguł
profilu z trybem `hard`/`suggestion`/`off`. Generator może ją naruszyć dopiero,
gdy wariant respektujący prośbę ma mniejszą obsadę. Sam niedobór względem celu
godzinowego nie uzasadnia naruszenia prośby. `unavailable` i nieobejmujące
całej zmiany `partial` pozostają warunkami wykluczającymi.

Odchylenie celu jest sumą kwadratów względnych odchyleń wszystkich pracowników
z aktywnym celem. Dopuszczalny przedział jest domknięty i wynosi od
`max(0, cel - minusHours)` do `cel + plusHours`. Każdy wynik wewnątrz tego
przedziału ma odchylenie `0`; dokładna wartość celu nie jest w nim dodatkowo
preferowana. Poza przedziałem odchylenie jest liczone od jego najbliższej
granicy i dzielone przez cel przed podniesieniem do kwadratu. Dzięki temu przy
niedoborze godzin proporcjonalny podział jest lepszy niż pozostawienie jednej
osoby z zerem, nawet jeśli zwykła suma brakujących godzin byłaby taka sama.
Osoby bez aktywnego celu nie otrzymują sztucznego celu; po kryteriach aktywnych
zasad korzystają z neutralnego rozkładu obciążenia. Jawny cel `0` nie bierze
udziału we względnym równoważeniu, aby uniknąć dzielenia przez zero, ale jego
górna granica nadal podlega trybowi reguły.

Po zbudowaniu propozycji solver wykonuje ograniczoną i deterministyczną korektę
pojedynczych automatycznych przydziałów oraz zamian stanowisk. Korekta działa
również przy pełnej obsadzie, nie zmienia przydziałów ręcznych i przyjmuje tylko
warianty zachowujące twarde ograniczenia. Jej limit jest raportowany osobno w
diagnostyce i nie stanowi deklaracji globalnego optimum.

`engine.maxNodes` i `engine.beamWidth` pozwalają ograniczyć wyszukiwanie.
Domyślne wartości to odpowiednio 25 000 rozwiniętych stanów i wiązka 128
stanów. Po osiągnięciu limitu solver zwraca najlepszy znaleziony poprawny
wariant, oznacza pozostałe wakaty kodem `SEARCH_LIMIT_REACHED` i ustawia
`diagnostics.searchLimitReached`.

Godziny są podsumowywane osobno dla każdego pracownika i jego granic okresu
rozliczeniowego. Jeżeli wejście nie pokrywa pełnej granicy potrzebnej do oceny
celu, solver nie dopowiada brakujących godzin i zwraca ograniczenie
`TARGET_HOURS_DATA_INCOMPLETE`.

### Ograniczenia pierwszej wersji

- beam search jest algorytmem ograniczonym, więc po osiągnięciu limitu nie
  deklaruje matematycznego optimum;
- solver nie optymalizuje kosztów finansowych;
- przerwy w trakcie pracy są informacją organizacyjną i nie wpływają na
  obliczenia;
- jakość kryteriów zależnych od historii jest ograniczona do historii
  przekazanej w wejściu; brak ciągłości pozostaje jednym zbiorczym
  ostrzeżeniem;
- wynik istnieje wyłącznie w pamięci; zapis, kontrola rewizji, publikowanie i
  akceptacja propozycji nie należą do tego etapu.

Wyłączenie profili zatrudnienia w ustawieniach generatora wyłącza wszystkie
profilowe odrzucenia, kary, ostrzeżenia ciągłości, ocenę celów i końcowe
równoważenie według celów. Nie wyłącza podstawowych warunków: aktywności
pracownika, posiadania stanowiska, minimum kompetencji, dyspozycyjności,
nakładania zmian ani ochrony ręcznych przydziałów.

Tryb `off` konkretnej reguły usuwa jej wpływ na dopuszczalność, ocenę i
ostrzeżenia. Tryb `suggestion` nie odrzuca kandydata, ale zapisuje ostrzeżenie i
karę uwzględnianą po obsadzie, prośbach o wolne i celu godzinowym. Tryb `hard`
odrzuca automatyczny przydział również podczas końcowych przeniesień i zamian.
Twarda górna granica celu `cel + plusHours` działa dla tygodnia, miesiąca i
okresu rozliczeniowego. Dolna granica nie jest twardym minimum i nie powoduje
tworzenia dodatkowych zmian. Informacje o przerwach w trakcie pracy nie są
regułą generatora. Starsze wartości `includedInWorkTime` i trybu przerw są
zachowywane zgodnościowo, ale nie zmieniają godzin, oceny ani ostrzeżeń.

`individualScheduleSettings` jest kopiowane do snapshotu pracownika, ale nie ma
obecnie zdefiniowanego kontraktu ani wpływu na generator. Nie należy traktować
tego pola jako działającego indywidualnego nadpisania bez osobnej decyzji
produktowej. W obecnym interfejsie nie ma formularza ani nazwanych opcji, które
zapisywałyby `employee.scheduleSettings`; pole jest jedynie zgodnościowo
kopiowane, jeżeli wystąpi w dokumencie pracownika.

Silnik nie zwraca Firestore Timestamp ani instrukcji publikacji. Adapter
zapisu powinien przed zastosowaniem sprawdzić `sourceWorkingRevision`, aby
nie nadpisać późniejszej ręcznej edycji. Zastosowanie wyniku powinno być
atomowe i ustawiać `assignmentSource: "AUTO"` wyłącznie na wskazanych
zwykłych zmianach.

## Elementy możliwe do wykorzystania bez zmian

- `getDateKeysInRange()` i walidacja kluczy dat;
- `getCompetencyStars()` do odczytu kompetencji;
- `getScaledEmploymentProfile()` i `getShiftHours()`;
- `resolveEffectiveAvailability()` ze snapshotu planowania;
- `ASSIGNMENT_SOURCES`, `SHIFT_ORIGINS`, `isManualAssignment()`,
  `isAutomaticAssignment()` i `isExtraShift()`;
- wersjonowany mechanizm `buildPlanningContextSnapshot()` / hydratacji;
- trwałe ID wakatów generowane z grupy oraz numeru slotu;
- snapshoty nazwy pracownika, stanowiska i modelu zapotrzebowania;
- rozdzielenie `workingShifts` i `publishedShifts`;
- transakcyjna kontrola rewizji używana już przez edycję i publikację.

## Elementy wymagające wydzielenia lub uzupełnienia

1. Ocena dyspozycyjności, nakładania i ranking kandydatów jest obecnie w
   `GrafikRoboczyView.vue`; powinna zostać przeniesiona do czystych funkcji
   zwracających kody i dane, nie polskie komunikaty jako jedyny wynik.
2. `getEmploymentRuleWarnings()` może dostarczyć część obliczeń, ale wymaga
   strukturalnego wyniku i historii. Nie pokrywa wszystkich reguł profilu.
3. `canGeneratorModifyShift()` musi objąć istniejące `AUTO`, nadal wykluczając
   `MANUAL` oraz `MANUAL_EXTRA`.
4. Wspólna funkcja czasu musi poprawnie porównywać zmiany nocne, granice dni,
   nakładanie i odpoczynek między dniami.
5. Potrzebny jest snapshot historii o ustalonym zakresie.
6. Tryby `hard`/`suggestion`/`off` potrzebują jednej centralnej interpretacji.
7. Potrzebny jest deterministyczny porządek kandydatów i rozstrzyganie
   remisów, aby ten sam snapshot dawał ten sam wynik.

## Decyzje potrzebne przed implementacją silnika

1. **Hierarchia celu globalnego.** Należy ustalić kolejność lub wagi:
   liczba obsadzonych wakatów, zgodność z celem godzin, kompetencje, prośby o
   wolne, równomierność i rotacja weekendów.
2. **Zakres historii.** Minimum techniczne musi pokryć cały rozpoczęty
   tydzień, odpoczynki i bieżące serie weekendów/dni. Trzeba ustalić stałe
   okno (np. kilka tygodni) albo wyliczać je z profili i okresu
   rozliczeniowego.
3. **Cel miesięczny i okres rozliczeniowy.** Granice oraz podział zakresu są
   już jednoznaczne. Nadal trzeba ustalić sposób oceny niedoboru celu, gdy
   wejście nie zawiera godzin z całego okresu.
4. **Wagi sugestii.** `preferred_off`, cel godzin, minimum tygodniowego
   odpoczynku i weekendy potrzebują porównywalnych kar.
5. **Niedobór danych historycznych.** Trzeba zdecydować, czy brak ciągłości
   blokuje generator, czy pozwala uruchomić go z jawnym ostrzeżeniem i
   ograniczoną oceną.

## Minimalny plan pierwszej implementacji

1. Dodać kontrakt i walidator wejścia w `src/domain/scheduleGenerator/`.
2. Wydzielić czyste operacje czasu oraz strukturalną ocenę pojedynczego
   kandydata; podłączyć je również do ręcznego modala.
3. Rozszerzyć snapshot o historię i wersję silnika, bez zmiany publikacji.
4. Zbudować listę stałych zmian `MANUAL` i wakatów modyfikowalnych
   (puste + `AUTO`).
5. Filtrować kandydatów twardymi regułami.
6. Wyliczać kary sugestii i uruchamiać globalne, deterministyczne
   wyszukiwanie jednego wariantu.
7. Zwracać propozycję oraz wyjaśnienia nieobsadzonych wakatów, bez zapisu.
8. Dodać osobny adapter podglądu, a dopiero po akceptacji — transakcyjny
   zapis `AUTO` z kontrolą rewizji.

## Proponowane fixture'y testowe

1. Jeden dzień, jedno stanowisko, jeden w pełni dostępny pracownik 5★.
2. Brak kompetencji oraz kompetencja poniżej progu automatycznego.
3. `unavailable`, `partial` obejmujące zmianę i `partial` za krótkie.
4. `preferred_off` kontra drugi kandydat o niższej kompetencji.
5. Dwie nienakładające się zmiany jednego dnia i dwie nakładające się.
6. Ręczny przydział zajmujący część limitu oraz wakat do automatycznego
   obsadzenia.
7. Istniejący `AUTO` przeliczany bez naruszenia `MANUAL`.
8. Limit dzienny, tydzień przecinający `dateFrom` i zmiana nocna.
9. Minimalny odpoczynek między końcem historii a pierwszym dniem grafiku.
10. Seria kolejnych dni i rotacja sobót/niedziel oparta o historię.
11. Reguła w każdym trybie: `hard`, `suggestion`, `off`.
12. Brak rozwiązania — wakat pozostaje pusty z kodami przyczyn.
13. Dwa równoważne rozwiązania — identyczny wynik dzięki deterministycznemu
    tie-breakowi.
14. Ten sam snapshot uruchomiony dwukrotnie — wejście pozostaje niezmienione.

## Zadania późniejsze, które nie blokują szkieletu silnika

- optymalizacja kosztów i rozszerzenie snapshotu o stawki;
- generowanie kilku alternatywnych wariantów;
- wydajnościowe dzielenie dużego problemu i uruchamianie w workerze;
- raporty kosztów i godzin według grup pracowniczych;
- automatyczna publikacja — nadal wykluczona z projektu generatora.
