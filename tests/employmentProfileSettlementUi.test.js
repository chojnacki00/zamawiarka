import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'

const readView = () => readFile(
  new URL(
    '../src/views/grafik/GrafikProfileZatrudnieniaView.vue',
    import.meta.url
  ),
  'utf8'
)

test('formularz okresu rozliczeniowego pokazuje cztery docelowe warianty', async () => {
  const source = await readView()

  assert.doesNotMatch(source, /<option value="day">/)
  assert.match(source, /<option value="week">Tygodnie<\/option>/)
  assert.match(source, /<option value="month">Miesiące<\/option>/)
  assert.match(source, /Miesiąc rozpoczęcia cyklu/)
  assert.match(source, /Data rozpoczęcia cyklu tygodniowego/)
  assert.match(source, /Poniedziałek–niedziela/)
  assert.match(source, /od pierwszego do ostatniego dnia miesiąca/)
  assert.doesNotMatch(source, /type="month"/)
  assert.match(source, /type="date"/)
  assert.match(source, /Wybierz miesiąc/)
  assert.match(source, /Styczeń/)
  assert.match(source, /Grudzień/)
  assert.match(source, /aria-haspopup="dialog"/)
  assert.match(source, /aria-label="Poprzedni rok"/)
  assert.match(source, /aria-label="Następny rok"/)
  assert.match(source, /startMonthPickerYearEditing/)
  assert.match(source, /selected\?\.year \|\| now\.getFullYear\(\)/)
  assert.match(source, /type="number"/)
  assert.match(source, /monthPickerMinimumYear/)
  assert.match(source, /monthPickerMaximumYear/)
  assert.match(source, /@keydown\.esc\.prevent\.stop="closeMonthPicker"/)
  assert.match(source, /@click\.self="closeMonthPicker"/)
  assert.match(source, /settlementPeriodStartMonthTrigger\.value\?\.focus\(\)/)
  assert.match(source, /:aria-selected="isMonthSelected\(index\)"/)
  assert.match(source, /Otwórz kalendarz daty rozpoczęcia cyklu/)
  assert.match(source, /@click\.prevent\.stop="openSettlementPeriodStartDatePicker"/)
  assert.match(source, /input\.showPicker\(\)/)
  assert.match(source, /return `\$\{polishMonthNames\[monthIndex\]\} \$\{match\[1\]\}`/)
  assert.match(source, /kolejne okresy po \$\{formatSettlementPeriodLength/)
  assert.doesNotMatch(
    source,
    /nie jest przesuwana na poniedziałek/
  )
})

test('formularz potwierdza zapis początku cyklu w przyszłości', async () => {
  const source = await readView()

  assert.match(
    source,
    /Początek cyklu rozliczeniowego przypada w przyszłości\. Automatyczny generator nie będzie mógł rozliczać grafików obejmujących wcześniejsze daty\. Czy zapisać profil\?/
  )
  assert.match(source, /isSettlementPeriodStartInFuture/)
  assert.match(source, /saveProfile\(\{ confirmFutureStart: true \}\)/)
})

test('formularz czyści początek po zmianie jednostki albo długości', async () => {
  const source = await readView()

  assert.match(
    source,
    /updateSettlementPeriodConfiguration\([\s\S]*?\{ amount \}/
  )
  assert.match(
    source,
    /updateSettlementPeriodConfiguration\([\s\S]*?\{ unit \}/
  )
})

test('formularz przedstawia przerwy wyłącznie jako informację organizacyjną', async () => {
  const source = await readView()

  assert.match(source, /Przerwy są informacją organizacyjną/)
  assert.match(source, /Nie wpływają na układanie grafiku/)
  assert.match(source, /ani zliczanie godzin/)
  assert.match(source, /ręcznym przypisywaniu zmian/)
  assert.doesNotMatch(source, /Przerwa wliczana do czasu pracy/)
  assert.doesNotMatch(source, /v-model="breakRule\.includedInWorkTime"/)
  assert.doesNotMatch(source, /przyszłego rejestratora czasu pracy/)
})
