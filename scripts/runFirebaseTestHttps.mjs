import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import { buildFirebaseTestHttpsConfig } from './firebaseTestHttpsConfig.mjs'
import { loadAndValidateFirebaseTestConfig } from './firebaseTestConfig.mjs'

const cwd = process.cwd()
let firebaseConfig
let httpsConfig
try {
  firebaseConfig = await loadAndValidateFirebaseTestConfig({ cwd })
  httpsConfig = buildFirebaseTestHttpsConfig({
    environment: loadEnv('test', cwd, ''),
    cwd
  })
} catch (error) {
  console.error(error.message)
  process.exit(1)
}
const viteCli = fileURLToPath(
  new URL('../node_modules/vite/bin/vite.js', import.meta.url)
)

console.log(
  `Konfiguracja projektu testowego jest poprawna: ${firebaseConfig.projectId}.`
)
console.log(`Lokalny adres HTTPS dla telefonu: ${httpsConfig.publicAppUrl}`)
console.log('Certyfikat i klucz są wczytywane z lokalnych plików poza repozytorium.')

const child = spawn(process.execPath, [viteCli, '--mode', 'test'], {
  cwd,
  env: {
    ...process.env,
    GASTROMANAGER_TEST_HTTPS_RUN: 'true'
  },
  stdio: 'inherit'
})

child.once('error', error => {
  console.error(`Nie udało się uruchomić lokalnego HTTPS: ${error.message}`)
  process.exitCode = 1
})

child.once('exit', (code, signal) => {
  if (signal) {
    process.exitCode = 1
    return
  }
  process.exitCode = code ?? 1
})
