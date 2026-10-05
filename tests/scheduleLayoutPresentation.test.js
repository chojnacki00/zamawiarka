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
  assert.match(source, /\.schedule-list-status\s*\{[\s\S]*?max-width:\s*100%/)
  assert.match(source, /schedule-status-published[\s\S]*border-color:\s*#86efac/)
  assert.match(source, /schedule-status-unpublished[\s\S]*border-color:\s*#93c5fd/)
  assert.match(source, /\.schedule-list-item\s*\{[\s\S]*?border:\s*2px solid[\s\S]*?box-sizing:\s*border-box/)
  assert.match(source, /schedule-list-counts\s*\{[\s\S]*grid-template-columns:[\s\S]*?\.55fr[\s\S]*?1\.35fr/)
  assert.match(source, /schedule-list-counts span\s*\{[\s\S]*white-space:\s*nowrap/)
  assert.ok(
    source.indexOf('schedule-list-item-name') <
      source.indexOf('schedule-list-updated-at') &&
    source.indexOf('schedule-list-updated-at') <
      source.indexOf('schedule-list-status-row') &&
    source.indexOf('schedule-list-status-row') <
      source.indexOf('schedule-list-counts') &&
    source.indexOf('schedule-list-counts') <
      source.indexOf('schedule-list-unpublished-changes')
  )
})

test('modal publikacji mieści się na wąskim ekranie i ma czerwony przycisk zamknięcia', async () => {
  const source = await readSource('src/views/grafik/GrafikRoboczyView.vue')
  assert.match(source, /class="modal-close-button publication-close-button"/)
  assert.match(source, /\.publication-dialog\s*\{[\s\S]*?inline-size:\s*min\(440px, 100%\)/)
  assert.match(source, /\.publication-dialog\s*\{[\s\S]*?min-width:\s*0/)
  assert.match(source, /\.publication-dialog > \*\s*\{[\s\S]*?min-inline-size:\s*0/)
  assert.match(source, /\.publication-date-field\s*\{[\s\S]*?inline-size:\s*230px[\s\S]*?max-inline-size:\s*calc\(100% - 2px\)/)
  assert.match(source, /label\.publication-date-field > input\[type="date"\]\s*\{[\s\S]*?inline-size:\s*230px[\s\S]*?max-inline-size:\s*100%/)
  assert.match(source, /label\.publication-date-field > input\[type="date"\]\s*\{[\s\S]*?min-inline-size:\s*0/)
  assert.match(source, /label\.publication-date-field > input\[type="date"\]\s*\{[\s\S]*?-webkit-min-logical-width:\s*0/)
  assert.match(source, /\.publication-close-button\s*\{[\s\S]*?background:\s*#ef4444/)
  assert.match(source, /\.publication-close-button\s*\{[\s\S]*?margin-right:\s*0/)
  assert.match(source, /\.publication-actions\s*\{[\s\S]*?grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\)/)
  assert.doesNotMatch(source, /\.publication-dialog\s*\{[^}]*overflow-x:\s*hidden/)

  const dateFieldWidth = 230
  for (const viewportWidth of [320, 375]) {
    const availableModalContentWidth = viewportWidth - (2 * 12) - (2 * 20)
    assert.ok(dateFieldWidth <= availableModalContentWidth)
  }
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
