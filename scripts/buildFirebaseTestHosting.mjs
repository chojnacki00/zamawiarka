import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { loadAndValidateFirebaseTestConfig } from './firebaseTestConfig.mjs'

const config = await loadAndValidateFirebaseTestConfig()
console.log(
  `Budowanie aplikacji wyłącznie dla testowego Hostingu: ${config.projectId}.`
)

const vitePath = resolve(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js')
const child = spawn(process.execPath, [vitePath, 'build', '--mode', 'test'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    VITE_ALLOW_FIREBASE_TEST_HOSTING_BUILD: 'true'
  },
  stdio: 'inherit'
})

child.on('error', error => {
  console.error('Nie udało się uruchomić testowego builda:', error.message)
  process.exitCode = 1
})

child.on('exit', code => {
  process.exitCode = code ?? 1
})
