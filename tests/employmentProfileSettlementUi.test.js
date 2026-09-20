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
  assert.match(source, /type="month"/)
  assert.match(source, /type="date"/)
  assert.match(source, /Otwórz wybór miesiąca rozpoczęcia cyklu/)
  assert.match(source, /Otwórz kalendarz daty rozpoczęcia cyklu/)
  assert.match(source, /@click\.prevent\.stop="openSettlementPeriodStartMonthPicker"/)
  assert.match(source, /@click\.prevent\.stop="openSettlementPeriodStartDatePicker"/)
  assert.match(source, /input\.showPicker\(\)/)
  assert.match(source, /kolejne okresy po \$\{formatSettlementPeriodLength/)
  assert.doesNotMatch(
    source,
    /nie jest przesuwana na poniedziałek/
  )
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
