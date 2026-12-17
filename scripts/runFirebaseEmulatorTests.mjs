import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

await import('./verifyFirebaseEmulatorConfig.mjs')

const modes = {
  rules: {
    only: 'firestore',
    command: 'node --test --test-concurrency=1 tests/firestoreRules.emulator.test.js tests/notificationRules.emulator.test.js'
  },
  rulesSecurityLimits: {
    only: 'firestore',
    command: 'node --test --test-concurrency=1 --test-name-pattern="pierwsza aktywacja|akceptacja odrzuca|zaproszenie jest jednorazowe|wygasłe i anulowane|manager zespołu tworzy zaproszenie urządzenia|zwykły pracownik nie tworzy zaproszenia urządzenia|zaproszenie urządzenia odrzuca|manager z can_manage_employees blokuje|manager zespołu nie eskaluje|manager zespołu przypisuje profile|maksymalnie 16 stanowiskami|właściciel i manager ról|manager profili nie edytuje|zmiana cudzego przypisania|dostęp podstawowy Czasu pracy|batch i transakcja" tests/firestoreRules.emulator.test.js',
    failOnExpressionLimit: true
  },
  workTimePermissions: {
    only: 'firestore',
    command: 'node --test --test-concurrency=1 --test-name-pattern="dostęp podstawowy Czasu pracy" tests/firestoreRules.emulator.test.js',
    failOnExpressionLimit: true
  },
  pinBoundary: {
    only: 'firestore',
    command: 'node --test --test-concurrency=1 --test-name-pattern="lokalna blokada PIN" tests/notificationRules.emulator.test.js'
  },
  forgottenPin: {
    only: 'firestore',
    command: 'node --test --test-concurrency=1 --test-name-pattern="zapomniany PIN wymaga nowego zaproszenia" tests/firestoreRules.emulator.test.js'
  },
  a2transition: {
    only: 'firestore',
    command: 'node --test --test-concurrency=1 tests/a2TransitionRules.emulator.test.js tests/a2EmployeeWriteRules.emulator.test.js'
  },
  auth: {
    only: 'auth,firestore,functions',
    command: 'node --test tests/employeeAuthEmulator.test.js'
  },
  availability: {
    only: 'auth,firestore,functions',
    command: 'node --test --test-concurrency=1 tests/scheduleAvailabilityBackend.emulator.test.js'
  },
  workTime: {
    only: 'auth,firestore,functions',
    command: 'node --test --test-concurrency=1 tests/workTimeBackend.emulator.test.js'
  },
  backup: {
    only: 'auth,firestore,functions',
    command: 'node --test --test-concurrency=1 tests/backupBackend.emulator.test.js'
  },
  backupWorkTime: {
    only: 'auth,firestore,functions',
    command: 'node --test --test-concurrency=1 --test-name-pattern="restore nie obejmuje ani nie usuwa rejestru Czasu pracy" tests/backupBackend.emulator.test.js'
  },
  platform: {
    only: 'auth,firestore,functions',
    command: 'node --test --test-concurrency=1 tests/platformAdministrationBackend.emulator.test.js'
  },
  all: {
    only: 'auth,firestore,functions',
    command: 'node --test --test-concurrency=1 tests/firestoreRules.emulator.test.js tests/notificationRules.emulator.test.js tests/employeeAuthEmulator.test.js tests/scheduleAvailabilityBackend.emulator.test.js tests/workTimeBackend.emulator.test.js tests/backupBackend.emulator.test.js tests/platformAdministrationBackend.emulator.test.js'
  }
}

const mode = modes[process.argv[2]]
if (!mode) {
  console.error('Nieznany zestaw testów Emulatorów Firebase.')
  process.exit(1)
}

const firebaseCliPath = fileURLToPath(new URL(
  '../node_modules/firebase-tools/lib/bin/firebase.js',
  import.meta.url
))
const childEnvironment = { ...process.env }
delete childEnvironment.DEBUG

let expressionLimitReached = false

const sanitizeLine = line => {
  if (line.includes('maximum of 1000 expressions')) {
    expressionLimitReached = true
  }

  return line.replace(
    /https?:\/\/[^\s]*\/emulator\/action\?[^\s]*/g,
    '[link weryfikacyjny Auth ukryty]'
  )
  .replace(/oobCode=[^&\s]+/g, 'oobCode=[ukryty]')
}

const forwardSanitizedOutput = (stream, target) => {
  let pending = ''
  stream.setEncoding('utf8')
  stream.on('data', chunk => {
    pending += chunk
    const lines = pending.split(/(?<=\n)/)
    pending = lines.pop() || ''
    lines.forEach(line => target.write(sanitizeLine(line)))
  })
  stream.on('end', () => {
    if (pending) target.write(sanitizeLine(pending))
  })
}

const child = spawn(process.execPath, [
  firebaseCliPath,
  'emulators:exec',
  '--only',
  mode.only,
  '--project',
  'demo-gastromanager',
  '--log-verbosity',
  'SILENT',
  mode.command
], {
  cwd: process.cwd(),
  env: childEnvironment,
  stdio: ['inherit', 'pipe', 'pipe']
})

forwardSanitizedOutput(child.stdout, process.stdout)
forwardSanitizedOutput(child.stderr, process.stderr)

child.on('error', error => {
  console.error('Nie udało się uruchomić Emulatorów Firebase:', error.message)
  process.exitCode = 1
})

child.on('close', (code, signal) => {
  if (signal) {
    console.error(`Testy Emulatorów przerwane sygnałem ${signal}.`)
    process.exitCode = 1
    return
  }
  if (mode.failOnExpressionLimit && expressionLimitReached) {
    console.error(
      'Test bezpieczeństwa wykrył przekroczenie limitu 1000 wyrażeń reguł.'
    )
    process.exitCode = 1
    return
  }
  process.exitCode = code ?? 1
})
