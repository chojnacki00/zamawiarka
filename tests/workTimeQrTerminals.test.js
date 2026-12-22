import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const source = path => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const require = createRequire(import.meta.url)
const {
  MIN_SUPPORTED_TERMINAL_PROTOCOL_VERSION,
  TERMINAL_LAST_SEEN_WRITE_INTERVAL_MS,
  TERMINAL_PROTOCOL_VERSION,
  deleteTerminalAuthUsers,
  isTerminalAuthPermissionError,
  shouldWriteTerminalLastSeen
} = require('../functions/workTimeTerminals.js')
const {
  TERMINAL_ACTIVATION_POLL_DELAYS_MS,
  getTerminalActivationPollDelay
} = await import('../src/utils/workTimeTerminalPolling.js')
const {
  copyWorkTimeTerminalValue,
  resolveWorkTimeTerminalPageUrl
} = await import('../src/utils/workTimeTerminalPresentation.js')
const {
  createExclusiveTerminalOperationRunner
} = await import('../src/utils/workTimeTerminalOperation.js')

test('lastSeenAt terminala ma pięciominutowy próg zapisu', () => {
  const timestamp = millis => ({ toMillis: () => millis })
  assert.equal(TERMINAL_LAST_SEEN_WRITE_INTERVAL_MS, 5 * 60 * 1000)
  assert.equal(shouldWriteTerminalLastSeen({
    lastSeenAt: null,
    currentMillis: 1_000_000
  }), true)
  assert.equal(shouldWriteTerminalLastSeen({
    lastSeenAt: timestamp(1_000_000),
    currentMillis: 1_000_000 + TERMINAL_LAST_SEEN_WRITE_INTERVAL_MS - 1
  }), false)
  assert.equal(shouldWriteTerminalLastSeen({
    lastSeenAt: timestamp(1_000_000),
    currentMillis: 1_000_000 + TERMINAL_LAST_SEEN_WRITE_INTERVAL_MS
  }), true)
})

test('protokół terminala zachowuje zgodność klienta sprzed wersjonowania', async () => {
  assert.equal(TERMINAL_PROTOCOL_VERSION, 1)
  assert.equal(MIN_SUPPORTED_TERMINAL_PROTOCOL_VERSION, 1)
  const [service, backend] = await Promise.all([
    source('src/services/workTimeTerminals.js'),
    source('functions/workTimeTerminals.js')
  ])
  assert.match(service, /export const TERMINAL_PROTOCOL_VERSION = 1/u)
  assert.match(service, /browserLocalPersistence/u)
  assert.match(service, /TERMINAL_APP_NAME = 'work-time-qr-terminal'/u)
  assert.match(service, /INSTALLATION_SECRET_KEY = 'gm\.workTimeTerminal\.installationSecret\.v1'/u)
  assert.match(service, /protocolVersion: TERMINAL_PROTOCOL_VERSION/u)
  assert.match(backend, /value == null \? 1 : Number\(value\)/u)
  assert.match(backend, /minimumSupportedProtocolVersion/u)
})

test('odpytywanie aktywacji wydłuża odstęp i kończy się wraz z ważnością kodu', () => {
  assert.deepEqual(TERMINAL_ACTIVATION_POLL_DELAYS_MS, [
    2_000,
    3_000,
    5_000,
    8_000,
    13_000,
    20_000,
    30_000
  ])
  assert.equal(getTerminalActivationPollDelay({ attempt: 0 }), 2_000)
  assert.equal(getTerminalActivationPollDelay({ attempt: 3 }), 8_000)
  assert.equal(getTerminalActivationPollDelay({ attempt: 99 }), 30_000)
  assert.equal(getTerminalActivationPollDelay({
    attempt: 4,
    expiresAtMillis: 10_500,
    nowMillis: 10_000
  }), 500)
  assert.equal(getTerminalActivationPollDelay({
    attempt: 0,
    expiresAtMillis: 10_000,
    nowMillis: 10_000
  }), null)
})

test('terminal QR ma osobną publiczną trasę i osobny kontekst Auth', async () => {
  const [router, access, service] = await Promise.all([
    source('src/router.js'),
    source('src/utils/routeAccess.js'),
    source('src/services/workTimeTerminals.js')
  ])
  assert.match(router, /path: '\/terminal-qr'.*name: 'TerminalQr'/u)
  assert.match(access, /route\?\.name === 'TerminalQr'/u)
  assert.match(service, /TERMINAL_APP_NAME = 'work-time-qr-terminal'/u)
  assert.match(service, /initializeApp\(firebaseConfig, TERMINAL_APP_NAME\)/u)
  assert.match(service, /browserLocalPersistence/u)
  assert.match(service, /signInWithCustomToken/u)
  assert.doesNotMatch(service, /localStorage\.setItem\([^,]+activationCode/u)
  assert.match(service, /clearPendingTerminalActivation/u)
  assert.match(service, /signOut\(terminalAuth\)/u)
  assert.doesNotMatch(service, /signOut\(auth\)/u)
})

test('adres terminala pochodzi z konfiguracji środowiska i można go skopiować', async () => {
  assert.equal(resolveWorkTimeTerminalPageUrl({
    configuredUrl: 'https://development.example.test/'
  }), 'https://development.example.test/terminal-qr')
  const copied = []
  await copyWorkTimeTerminalValue({
    value: 'KOD-123',
    clipboard: { writeText: async value => copied.push(value) }
  })
  assert.deepEqual(copied, ['KOD-123'])
  await assert.rejects(
    () => copyWorkTimeTerminalValue({ value: 'KOD-123', clipboard: null }),
    /Schowek jest niedostępny/u
  )
})

test('operacja terminala od razu blokuje ponowne kliknięcie i odblokowuje ponowienie po błędzie', async () => {
  const changes = []
  const runner = createExclusiveTerminalOperationRunner({ onChange: value => changes.push(value) })
  let resolveSlow
  const slow = runner.run('approve:terminal-1', () => new Promise(resolve => { resolveSlow = resolve }))

  assert.equal(runner.activeKey, 'approve:terminal-1')
  assert.deepEqual(changes, ['approve:terminal-1'])
  assert.deepEqual(await runner.run('approve:terminal-1', async () => 'duplicate'), {
    started: false,
    value: undefined
  })

  resolveSlow('ok')
  assert.deepEqual(await slow, { started: true, value: 'ok' })
  assert.equal(runner.activeKey, '')

  await assert.rejects(
    () => runner.run('rename:terminal-1', async () => { throw new Error('test failure') }),
    /test failure/u
  )
  assert.equal(runner.activeKey, '')
  assert.deepEqual(await runner.run('rename:terminal-1', async () => 'retry'), {
    started: true,
    value: 'retry'
  })
})

test('błąd braku uprawnień Admin Auth jest rozpoznawany bez ujawniania danych aktywacji', () => {
  assert.equal(isTerminalAuthPermissionError({
    code: 'auth/insufficient-permission'
  }), true)
  assert.equal(isTerminalAuthPermissionError({
    code: 'auth/user-not-found'
  }), false)
})

test('sprzątanie konta Auth po usunięciu terminala można bezpiecznie ponowić', async () => {
  const calls = []
  let firstAttempt = true
  const auth = {
    deleteUser: async authUid => {
      calls.push(authUid)
      if (authUid === 'terminal-a' && firstAttempt) {
        firstAttempt = false
        const error = new Error('chwilowa awaria')
        error.code = 'auth/internal-error'
        throw error
      }
      if (authUid === 'terminal-b') {
        const error = new Error('konto już usunięte')
        error.code = 'auth/user-not-found'
        throw error
      }
    }
  }

  const failed = await deleteTerminalAuthUsers({
    auth,
    authUids: ['terminal-a', 'terminal-b', 'terminal-a']
  })
  assert.equal(failed.length, 1)
  assert.equal(failed[0].authUid, 'terminal-a')
  assert.equal(failed[0].error.code, 'auth/internal-error')
  assert.deepEqual(calls, ['terminal-a', 'terminal-b'])

  const retried = await deleteTerminalAuthUsers({
    auth,
    authUids: failed.map(item => item.authUid)
  })
  assert.deepEqual(retried, [])
  assert.deepEqual(calls, ['terminal-a', 'terminal-b', 'terminal-a'])
})

test('tylko terminalowe callable używające Admin Auth mają dedykowany runtime', async () => {
  const [index, terminalBackend, iamGuide] = await Promise.all([
    source('functions/index.js'),
    source('functions/workTimeTerminals.js'),
    source('docs/czas-pracy-terminale-qr-iam.md')
  ])
  assert.match(
    index,
    /WORK_TIME_TERMINAL_AUTH_RUNTIME_OPTIONS\s*=\s*Object\.freeze\(\{[\s\S]*serviceAccount:\s*'gm-terminal-auth-runtime@'/u
  )
  assert.match(index, /initializeApp\(\)/u)
  assert.doesNotMatch(index, /serviceAccountId/u)

  for (const functionName of [
    'approveWorkTimeQrTerminalActivation',
    'getWorkTimeQrTerminalActivationStatus',
    'revokeWorkTimeQrTerminal',
    'deleteWorkTimeQrTerminal'
  ]) {
    assert.match(
      index,
      new RegExp(
        `exports\\.${functionName} = onCall\\(\\s*` +
        'WORK_TIME_TERMINAL_AUTH_RUNTIME_OPTIONS,',
        'u'
      )
    )
  }

  for (const functionName of [
    'listWorkTimeQrTerminals',
    'createWorkTimeQrTerminalActivation',
    'claimWorkTimeQrTerminalActivation',
    'renameWorkTimeQrTerminal',
    'getWorkTimeQrTerminalContext',
    'createWorkTimeTerminalQrCode'
  ]) {
    assert.match(
      index,
      new RegExp(
        `exports\\.${functionName} = onCall\\(\\s*WORK_TIME_RUNTIME_OPTIONS,`,
        'u'
      )
    )
  }

  assert.match(index, /BACKUP_OPERATION_READ_RUNTIME_OPTIONS[\s\S]*serviceAccount:\s*'gm-backup-runtime@'/u)

  const authOperations = [...terminalBackend.matchAll(/\bauth\.(\w+)\(/gu)]
    .map(match => match[1])
  assert.ok(authOperations.includes('deleteUser'))
  assert.doesNotMatch(terminalBackend, /\bauth\.(getUserByEmail|listUsers|revokeRefreshTokens)\(/u)
  assert.match(
    iamGuide,
    /firebaseauth\.users\.create,firebaseauth\.users\.update,firebaseauth\.users\.get,firebaseauth\.users\.delete/u
  )
  assert.match(iamGuide, /--add-permissions=firebaseauth\.users\.get,firebaseauth\.users\.delete/u)
})

test('widok zarządzania obejmuje zgodę, blokadę, usuwanie, ponowną aktywację i stan kontaktu', async () => {
  const [settings, terminals, help] = await Promise.all([
    source('src/views/CzasPracyUstawieniaView.vue'),
    source('src/views/CzasPracyTerminaleQrView.vue'),
    source('src/help/topics/czas-pracy-terminale-qr.md')
  ])
  assert.match(settings, /Terminale QR/u)
  assert.match(terminals, /Dodaj terminal/u)
  assert.match(terminals, /Zatwierdź terminal/u)
  assert.match(terminals, /Urządzenie czeka na Twoje zatwierdzenie/u)
  assert.match(terminals, /pendingActivations\.value = result\.pendingActivations \|\| \[\]/u)
  assert.match(terminals, /approvePendingActivation\(pending\)/u)
  assert.match(terminals, /v-if="pendingActivations\.length"/u)
  assert.match(terminals, /Generowanie…/u)
  assert.match(terminals, /Zatwierdzanie…/u)
  assert.match(terminals, /Blokowanie…/u)
  assert.match(terminals, /Zapisywanie…/u)
  assert.match(terminals, /Usuwanie…/u)
  assert.match(terminals, /Usunąć terminal „\{\{ targetTerminal\?\.name \}\}”\?/u)
  assert.match(terminals, /Aktywuj ponownie/u)
  assert.match(terminals, /Ostatni kontakt/u)
  assert.match(terminals, /Kopiuj kod/u)
  assert.match(terminals, /Kopiuj link/u)
  assert.match(terminals, /Otwórz w nowej karcie/u)
  assert.match(terminals, /target="_blank" rel="noopener noreferrer"/u)
  assert.match(terminals, /resolveWorkTimeTerminalPageUrl/u)
  assert.match(terminals, /copySuccessMessage/u)
  assert.match(terminals, /copy-success-icon">✓/u)
  assert.match(terminals, /window\.setTimeout\(\(\) => \{[\s\S]*copySuccessMessage\.value = ''[\s\S]*\}, 2000\)/u)
  assert.match(terminals, /onBeforeUnmount\(\(\) => \{[\s\S]*clearCopySuccess\(\)/u)
  assert.match(terminals, /z-index:2400/u)
  assert.match(terminals, /max-height:min\(680px,calc\(100dvh - 32px\)\)/u)
  assert.match(terminals, /watch\(canManageTerminals/u)
  assert.match(terminals, /clearTerminalManagementState\(\)/u)
  assert.match(terminals, /loadGeneration \+= 1/u)
  assert.match(help, /access: can_manage_work_time_qr_terminals/u)
  assert.match(help, /nie ma dostępu do danych zespołu/u)
})

test('ekran terminala nie udostępnia operacji obecności ani danych zespołu', async () => {
  const [view, service, backend] = await Promise.all([
    source('src/views/WorkTimeQrTerminalView.vue'),
    source('src/services/workTimeTerminals.js'),
    source('functions/workTimeTerminals.js')
  ])
  assert.match(view, /Aktywacja terminala QR/u)
  assert.match(view, /Wpisz kod wygenerowany w ustawieniach Czasu pracy\./u)
  assert.match(view, /Oczekiwanie na zatwierdzenie/u)
  assert.match(view, /Dostęp terminala został zablokowany/u)
  assert.match(view, /Wpisz nowy kod/u)
  assert.match(view, /clearTerminalSession\(\)/u)
  assert.match(view, /Kod wygasł/u)
  assert.match(view, /clearPendingTerminalActivation\(\)/u)
  assert.match(view, /mode\.value === 'waiting'[\s\S]*pollActivation\(pending\.activationId\)/u)
  assert.match(view, /@media\(max-width:380px\)/u)
  assert.doesNotMatch(service, /startOwnWorkTime|endOwnWorkTime|listWorkTimeEmployees/u)
  assert.match(view, /QRCode\.toDataURL\(result\.qrCredential/u)
  assert.match(view, /refreshTimer = window\.setTimeout\([\s\S]*loadQr/u)
  assert.match(view, /clockTimer = window\.setInterval\(\(\) => \{ now\.value = Date\.now\(\) \}, 1000\)/u)
  assert.doesNotMatch(view, /setInterval\([^)]*(createTerminalQrCode|getTerminalContext|checkTerminalActivation)/u)
  assert.match(view, /pollTimer = window\.setTimeout\(check, delay\)/u)
  assert.match(view, /await checkTerminalActivation\(activationId\)[\s\S]*window\.setTimeout\(check, delay\)/u)
  assert.match(view, /onBeforeUnmount\([\s\S]*clearTimers\(\)/u)
  assert.match(view, /cancelWaiting[\s\S]*clearTimers\(\)/u)
  assert.match(backend, /QR_LIFETIME_MS = 2 \* 60 \* 1000/u)
  assert.match(backend, /QR_REFRESH_AFTER_MS = 90 \* 1000/u)
  assert.match(backend, /transaction\.create\(tokenRef/u)
  assert.match(backend, /writeTerminalLastSeenIfDue\(\{ access, currentTime: issuedAt \}\)/u)
  assert.match(backend, /lastUpdateTime: access\.terminalUpdateTime/u)
  assert.match(backend, /auth-runtime-not-configured/u)
  assert.match(backend, /repeated: true/u)
})

test('listy wdrożeniowe zawierają wyłącznie nowe callable terminala', async () => {
  const [deployment, transport] = await Promise.all([
    source('scripts/firebaseDevelopmentDeployment.mjs'),
    source('scripts/firebaseDevelopmentCallableAccess.mjs')
  ])
  const names = [
    'listWorkTimeQrTerminals',
    'createWorkTimeQrTerminalActivation',
    'claimWorkTimeQrTerminalActivation',
    'approveWorkTimeQrTerminalActivation',
    'getWorkTimeQrTerminalActivationStatus',
    'renameWorkTimeQrTerminal',
    'revokeWorkTimeQrTerminal',
    'deleteWorkTimeQrTerminal',
    'getWorkTimeQrTerminalContext',
    'createWorkTimeTerminalQrCode'
  ]
  for (const name of names) {
    assert.match(deployment, new RegExp(`'${name}'`, 'u'))
    assert.match(transport, new RegExp(`'${name}'`, 'u'))
  }
  assert.doesNotMatch(transport, /cleanupCompletedBackupOperations/u)
})
