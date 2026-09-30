import { spawn } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'
import { buildFirebaseTestHttpsConfig } from './firebaseTestHttpsConfig.mjs'
import { loadAndValidateFirebaseTestConfig } from './firebaseTestConfig.mjs'

const cwd = process.cwd()
const readHostOverride = args => {
  let selectedHost = ''
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index]
    if (argument.startsWith('--host=')) {
      selectedHost = argument.slice('--host='.length)
      continue
    }
    if (argument === '--host') {
      selectedHost = args[index + 1] || ''
      index += 1
      continue
    }
    throw new Error(`Nieznany argument lokalnego HTTPS: ${argument}`)
  }
  return selectedHost
}

let firebaseConfig
let httpsConfig
try {
  const environment = loadEnv('test', cwd, '')
  const hostOverride = readHostOverride(process.argv.slice(2))
  if (hostOverride) {
    environment.GASTROMANAGER_TEST_HTTPS_HOST = hostOverride
  }
  firebaseConfig = await loadAndValidateFirebaseTestConfig({ cwd })
  httpsConfig = buildFirebaseTestHttpsConfig({
    environment,
    cwd,
    networkInterfaces: networkInterfaces()
  })
  const certificate = new X509Certificate(readFileSync(httpsConfig.certPath))
  const certificateMatch = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(httpsConfig.host)
    ? certificate.checkIP(httpsConfig.host)
    : certificate.checkHost(httpsConfig.host)
  if (!certificateMatch) {
    throw new Error(
      `Lokalny certyfikat HTTPS nie obejmuje wybranego hosta ${httpsConfig.host}. Utwórz certyfikat obejmujący oba używane adresy sieciowe.`
    )
  }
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
if (httpsConfig.hostSelection.source === 'automatic') {
  console.log(
    `Automatycznie wybrano interfejs ${httpsConfig.hostSelection.interfaceName}: ${httpsConfig.host}.`
  )
} else {
  console.log(`Użyto jawnie wybranego hosta: ${httpsConfig.host}.`)
}
console.log(`Lokalny adres HTTPS dla telefonu: ${httpsConfig.publicAppUrl}`)
console.log('Certyfikat i klucz są wczytywane z lokalnych plików poza repozytorium.')

const child = spawn(process.execPath, [viteCli, '--mode', 'test'], {
  cwd,
  env: {
    ...process.env,
    GASTROMANAGER_TEST_HTTPS_RUN: 'true',
    GASTROMANAGER_TEST_HTTPS_HOST: httpsConfig.host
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
