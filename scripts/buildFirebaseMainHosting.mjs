import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import { loadAndValidateFirebaseMainConfig } from './firebaseMainConfig.mjs'

const config = await loadAndValidateFirebaseMainConfig()
console.log(`Budowanie aplikacji głównej dla projektu: ${config.projectId}.`)

const vitePath = resolve(process.cwd(), 'node_modules', 'vite', 'bin', 'vite.js')
const child = spawn(process.execPath, [vitePath, 'build', '--mode', 'main'], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    VITE_ALLOW_FIREBASE_MAIN_HOSTING_BUILD: 'true'
  },
  stdio: 'inherit'
})

child.on('error', error => {
  console.error('Nie udało się uruchomić builda aplikacji głównej:', error.message)
  process.exitCode = 1
})
child.on('exit', code => { process.exitCode = code ?? 1 })
