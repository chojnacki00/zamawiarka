import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  buildPublicationVacanciesMessage,
  formatPartiallyAssignedRequirements,
  formatUnfilledVacancies
} from '../src/utils/schedulePublicationPresentation.js'
import {
  getPublishedShiftCardPresentation
} from '../src/utils/publishedScheduleCalendar.js'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('komunikat publikacji poprawnie odmienia wakaty i opisuje częściową obsadę', () => {
  assert.equal(formatUnfilledVacancies(1), '1 nieobsadzony wakat')
  assert.equal(formatUnfilledVacancies(2), '2 nieobsadzone wakaty')
  assert.equal(formatUnfilledVacancies(5), '5 nieobsadzonych wakatów')
  assert.equal(formatUnfilledVacancies(12), '12 nieobsadzonych wakatów')
  assert.equal(formatUnfilledVacancies(22), '22 nieobsadzone wakaty')
  assert.equal(
    formatPartiallyAssignedRequirements(2),
    '2 wymagane zmiany obsadzone tylko częściowo'
  )
  assert.equal(buildPublicationVacanciesMessage({
    unfilledCount: 2,
    partiallyAssignedCount: 1
  }), 'W publikowanym zakresie: 2 nieobsadzone wakaty oraz 1 wymagana zmiana obsadzona tylko częściowo. Pracownicy zobaczą tylko przypisane zmiany.')
})

test('lista grafików utrzymuje status w granicach karty', async () => {
  const source = await readSource('src/views/grafik/GrafikiListaView.vue')
  assert.match(source, /\.schedule-list-open-area\s*\{[\s\S]*?box-sizing:\s*border-box/)
  assert.match(source, /\.schedule-list-item-top[\s\S]*?flex-wrap:\s*wrap/)
  assert.match(source, /\.schedule-list-status\s*\{[\s\S]*?max-width:\s*100%/)
})

test('edytor renderuje zwarty nagłówek tabeli i współdzieloną publikację zmian', async () => {
  const source = await readSource('src/views/grafik/GrafikRoboczyView.vue')
  const listSource = await readSource('src/views/grafik/GrafikiListaView.vue')

  assert.doesNotMatch(source, /<div class="matrix-toolbar">/)
  assert.match(source, /class="corner-vacancies-toggle"/)
  assert.match(source, /<span class="corner-label">Pracownik<\/span>/)
  assert.match(source, /class="publish-latest-changes-button"/)
  assert.match(source, /<SchedulePublishChangesDialog/)
  assert.match(listSource, /<SchedulePublishChangesDialog/)
  assert.match(source, /\.schedule-workspace-screen \.day-head\.day-incomplete\s*\{[\s\S]*?background:\s*#fee2e2/)
  assert.match(source, /\.schedule-workspace-screen \.unfilled-row > td\s*\{[\s\S]*?border-top:\s*3px solid #c7d2fe/)
})

test('kalendarz zachowuje pełne godziny i nie ucina warstw kafelków', async () => {
  const presentation = getPublishedShiftCardPresentation({
    id: 'midnight-shift',
    from: '10:00',
    to: '00:00',
    positionNameSnapshot: 'Pizzer'
  })
  assert.equal(presentation.timeLabel, '10:00–00:00')

  const source = await readSource('src/views/grafik/GrafikKalendarzZmianView.vue')
  assert.doesNotMatch(source, /class="shift-card-time compact-time"/)
  assert.match(source, /grid-template-rows:\s*repeat\(6, minmax\(72px, 1fr\)\)/)
  assert.match(source, /grid-template-rows:\s*repeat\(6, minmax\(94px, 1fr\)\)/)
  assert.match(source, /\.extra-symbol\s*\{[\s\S]*?background:\s*#4c1d95/)
})
