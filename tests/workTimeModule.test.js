import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { PERMISSION_KEYS } from '../src/config/permissions.js'

test('moduł Czas pracy ma chronione trasy oraz działające wejście i historię', async () => {
  const [home, router, access, view] = await Promise.all([
    readFile(new URL('../src/views/HomeView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/router.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/utils/accessControl.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyView.vue', import.meta.url), 'utf8')
  ])

  assert.ok(PERMISSION_KEYS.includes('can_use_work_time'))
  assert.ok(PERMISSION_KEYS.includes('can_manage_team_work_time'))
  assert.ok(PERMISSION_KEYS.includes('can_correct_work_time'))
  assert.match(home, /hasPermission\('can_use_work_time'\)/u)
  assert.match(home, /Czas pracy/u)
  assert.match(router, /path: '\/czas-pracy'/u)
  assert.match(access, /'\/czas-pracy': \['can_use_work_time'\]/u)
  assert.match(access, /'\/czas-pracy\/rejestracja': \['can_use_work_time'\]/u)
  assert.match(access, /'\/czas-pracy\/historia': \['can_use_work_time'\]/u)
  assert.match(access, /'\/czas-pracy\/aktualnie-w-pracy'/u)
  assert.match(router, /path: '\/czas-pracy\/ustawienia'/u)
  assert.match(view, /Start\/Stop/u)
  assert.match(view, /Moja historia/u)
  assert.match(view, /max-width:380px/u)
  assert.match(view, /grid-ios work-time-grid/u)
})

test('Aktualnie w pracy korzysta z osobnego kafelka, jednej listy, lokalnego timera i wspólnej korekty', async () => {
  const [menu, registration, history, current, editor, store, service, backend] = await Promise.all([
    readFile(new URL('../src/views/CzasPracyView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyRejestracjaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyHistoriaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyAktualnieView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/workTime/WorkTimeEntryEditor.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/stores/workTimeStore.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/services/workTime.js', import.meta.url), 'utf8'),
    readFile(new URL('../functions/workTime.js', import.meta.url), 'utf8')
  ])
  assert.match(menu, /Aktualnie w pracy/u)
  assert.match(menu, /store\.openTeamEntries\.length/u)
  assert.match(menu, /loadOpenTeam/u)
  assert.doesNotMatch(registration, /czas-pracy\/aktualnie-w-pracy/u)
  assert.match(registration, /registration-topbar/u)
  assert.match(registration, /position:sticky/u)
  assert.match(current, /compareEmployeeSelectItems/u)
  assert.match(current, /setInterval/u)
  assert.match(current, /clearInterval/u)
  assert.match(current, /visibilitychange/u)
  assert.match(current, /Edytuj obecność/u)
  for (const source of [registration, history, current]) assert.match(source, /WorkTimeEntryEditor/u)
  assert.match(editor, /Zakończ obecność/u)
  assert.match(editor, /endedAtMillis/u)
  assert.match(store, /loadOpenTeam/u)
  assert.match(store, /openTeamStale/u)
  assert.match(service, /listOpenWorkTimeEntries/u)
  assert.match(backend, /const listOpenWorkTimeEntries/u)
  assert.match(backend, /expectedRevision/u)
})

test('Ustawienia Czasu pracy prowadzą właściciela do terminali QR', async () => {
  const [menu, settings, access] = await Promise.all([
    readFile(new URL('../src/views/CzasPracyView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyUstawieniaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/utils/accessControl.js', import.meta.url), 'utf8')
  ])
  assert.match(menu, /authorizationStore\.isOwner/u)
  assert.match(menu, /czas-pracy\/ustawienia/u)
  assert.match(settings, /Terminale QR/u)
  assert.match(settings, /czas-pracy\/ustawienia\/terminale-qr/u)
  assert.doesNotMatch(settings, /type="checkbox"/u)
  assert.match(access, /'\/czas-pracy\/ustawienia'/u)
})

test('historia etapu 4 ma roboczy filtr, pełne podsumowanie i timer sprzątany przy wyjściu', async () => {
  const [history, store] = await Promise.all([
    readFile(new URL('../src/views/CzasPracyHistoriaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/stores/workTimeStore.js', import.meta.url), 'utf8')
  ])
  assert.doesNotMatch(history, /Bieżący miesiąc/u)
  assert.match(history, /getCurrentWorkTimeMonthRange/u)
  assert.match(history, /getWorkTimeMonthEndDate/u)
  assert.match(history, /Łączny czas w wybranym zakresie/u)
  assert.match(history, /W tym trwająca obecność/u)
  assert.match(history, /setInterval/u)
  assert.match(history, /clearInterval/u)
  assert.match(history, /visibilitychange/u)
  assert.match(history, /@media\(max-width:375px\)/u)
  assert.match(history, /@media\(max-width:320px\)/u)
  assert.match(store, /historySummary/u)
  assert.match(store, /rangeStartMillis/u)
  assert.match(store, /rangeEndMillis/u)
})

test('widoki Czasu pracy rozróżniają zwykłego pracownika, managera i właściciela', async () => {
  const [menu, registration, history, store] = await Promise.all([
    readFile(new URL('../src/views/CzasPracyView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyRejestracjaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyHistoriaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/stores/workTimeStore.js', import.meta.url), 'utf8')
  ])

  assert.match(menu, /can_manage_team_work_time/u)
  assert.match(menu, /Historia obecności/u)
  assert.match(menu, /Moja historia/u)
  for (const source of [registration, history]) {
    assert.match(source, /store\.canManageTeamWorkTime/u)
    assert.match(source, /EmployeeSearchSelect/u)
    assert.match(source, /Wybierz pracownika/u)
    assert.match(source, /store\.requiresSelection/u)
  }
  assert.match(store, /authorizationStore\.isOwner/u)
  assert.match(store, /selectedEmployeeId\.value \|\| ownEmployeeId\.value/u)
  assert.match(store, /const defaultEmployeeId = ownEmployeeId\.value/u)
})

test('zmiana osoby i cofnięcie uprawnienia unieważniają stare odpowiedzi i czyszczą dane zespołu', async () => {
  const [store, cleanup] = await Promise.all([
    readFile(new URL('../src/stores/workTimeStore.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/utils/businessSessionCleanup.js', import.meta.url), 'utf8')
  ])

  assert.match(store, /generation \+= 1/u)
  assert.match(store, /requestGeneration !== generation/u)
  assert.match(store, /currentContextKey\(\) !== contextKey/u)
  assert.match(store, /clearTargetData\(\)[\s\S]*selectedEmployeeId\.value = normalized/u)
  assert.match(store, /const clearTeamData/u)
  assert.match(cleanup, /can_manage_team_work_time/u)
  assert.match(cleanup, /clearTeamData\(\)/u)
  assert.match(cleanup, /canViewOpenTeamWorkTime/u)
  assert.match(cleanup, /clearOpenTeamData\(\)/u)
})

test('Start/Stop ma opcjonalny opis wewnątrz potwierdzenia', async () => {
  const registration = await readFile(
    new URL('../src/views/CzasPracyRejestracjaView.vue', import.meta.url),
    'utf8'
  )
  assert.match(registration, /Opis zmiany/u)
  assert.match(registration, /\(opcjonalnie\)/u)
  assert.doesNotMatch(registration, /Powód rozpoczęcia za pracownika/u)
  assert.doesNotMatch(registration, /Powód zakończenia za pracownika/u)
  assert.match(registration, /AppConfirmationDialog/u)
  assert.match(registration, /confirmation === 'start'/u)
  assert.match(registration, /selectedEmployeeName/u)
})

test('etap 4 pokazuje zwarty audyt, anulowanie i licznik otwartej obecności', async () => {
  const [registration, history, editor, service, store] = await Promise.all([
    readFile(new URL('../src/views/CzasPracyRejestracjaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/CzasPracyHistoriaView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/workTime/WorkTimeEntryEditor.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/services/workTime.js', import.meta.url), 'utf8'),
    readFile(new URL('../src/stores/workTimeStore.js', import.meta.url), 'utf8')
  ])
  assert.match(registration, /work-time-running-duration/u)
  assert.match(registration, /stateCalculatedAtMillis/u)
  assert.match(registration, /WorkTimeEntryEditor/u)
  assert.match(editor, /Edytuj obecność/u)
  assert.match(history, /<dt>Otwarto<\/dt>/u)
  assert.match(history, /<dt>Zamknięto<\/dt>/u)
  assert.doesNotMatch(history, /Pokaż anulowane/u)
  assert.match(history, /history-modal-sticky-header/u)
  assert.match(history, /scroll-area history-content/u)
  assert.match(history, /Szczegóły obecności/u)
  assert.match(history, /Potwierdź anulowanie/u)
  assert.match(service, /cancelWorkTimeEntry/u)
  assert.match(store, /const cancelEntry/u)
})

test('rejestracja pokazuje responsywne START/STOP dopiero po odczycie stanu', async () => {
  const source = await readFile(
    new URL('../src/views/CzasPracyRejestracjaView.vue', import.meta.url),
    'utf8'
  )

  assert.match(source, />START<\/button>/u)
  assert.match(source, />STOP<\/button>/u)
  assert.match(source, /width:clamp\(180px,58vw,230px\)/u)
  assert.match(source, /max-width:calc\(100vw - 64px\)/u)
  assert.match(source, /aspect-ratio:1/u)
  assert.match(source, /border-radius:50%/u)
  assert.match(source, /:focus-visible/u)
  assert.doesNotMatch(source, />Poza pracą</u)
  assert.doesNotMatch(source, /work-time-presence/u)
  assert.ok(source.indexOf('store.isLoadingState') < source.indexOf('store.openEntry'))
  assert.ok(source.indexOf('store.errorMessage') < source.indexOf('store.openEntry'))
})

test('Czas pracy jest pierwszym zachowanym kafelkiem menu głównego', async () => {
  const source = await readFile(
    new URL('../src/views/HomeView.vue', import.meta.url),
    'utf8'
  )
  const gridStart = source.indexOf('grid-template-columns: 1fr 1fr')
  const workTime = source.indexOf("navigateWithEffect('/czas-pracy')", gridStart)
  const ordering = source.indexOf("navigateWithEffect('/zamawiarka')", gridStart)
  const profitability = source.indexOf("navigateWithEffect('/rentownosc')", gridStart)
  const schedule = source.indexOf("navigateWithEffect('/grafik')", gridStart)
  assert.ok(gridStart >= 0)
  assert.ok(workTime > gridStart)
  assert.ok(workTime < ordering)
  assert.ok(ordering < profitability)
  assert.ok(profitability < schedule)
  assert.match(source.slice(workTime - 300, workTime), /hasPermission\('can_use_work_time'\)/u)
})

test('profile pokazują nawigację, przypisane osoby i osobne potwierdzenie zmiany profilu', async () => {
  const source = await readFile(
    new URL('../src/views/UstawieniaProfiliView.vue', import.meta.url),
    'utf8'
  )

  assert.match(source, />Przypisane osoby</u)
  assert.match(source, />Ustawienia profilu</u)
  assert.match(source, />Zmień profil</u)
  assert.match(source, /compareEmployeeSelectItems/u)
  assert.match(source, /AppConfirmationDialog/u)
  assert.match(source, /cancelEmployeePendingInvitations/u)
  assert.match(source, /updateEmployeePermissionProfile/u)
})

test('dzwonek powiadomień przewija się z ekranem głównym', async () => {
  const source = await readFile(
    new URL('../src/components/NotificationCenter.vue', import.meta.url),
    'utf8'
  )

  const centerRule = source.match(/\.notification-center\s*\{[^}]+\}/u)?.[0] || ''
  assert.match(centerRule, /position:\s*absolute/u)
  assert.doesNotMatch(centerRule, /position:\s*(fixed|sticky)/u)
})

test('zmiana profilu pokazuje krótkie potwierdzenie i czyści timer przy wyjściu', async () => {
  const source = await readFile(
    new URL('../src/views/UstawieniaProfiliView.vue', import.meta.url),
    'utf8'
  )

  assert.match(source, />Zmień<\/button>/u)
  assert.match(source, /Profil pracownika został zmieniony\./u)
  assert.match(source, /window\.setTimeout\([\s\S]*?,\s*2000\)/u)
  assert.match(source, /onBeforeUnmount\(hideAssignmentSuccess\)/u)
  assert.match(source, /window\.clearTimeout\(assignmentSuccessTimer\)/u)
  assert.doesNotMatch(
    source,
    /profileActionMessage\.value\s*=\s*['"]Profil pracownika został zmieniony/u
  )
})
