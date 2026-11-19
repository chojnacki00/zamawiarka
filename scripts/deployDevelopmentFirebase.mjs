import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadAndValidateFirebaseTestConfig } from './firebaseTestConfig.mjs'
import {
  assertDevelopmentFunctionsActive,
  assertDevelopmentDeploymentTarget,
  buildDevelopmentDeployArguments,
  buildDevelopmentFunctionsListArguments
} from './firebaseDevelopmentDeployment.mjs'

const valueOf = name => {
  const argument = process.argv.slice(2)
    .find(value => value.startsWith(`${name}=`))
  return argument?.slice(name.length + 1) || ''
}
const target = assertDevelopmentDeploymentTarget(valueOf('--confirm-project'))
const scope = valueOf('--scope')
const run = (command, args) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { cwd: process.cwd(), stdio: 'inherit' })
  child.on('error', reject)
  child.on('exit', code => {
    if (code === 0) resolve()
    else reject(new Error(`Polecenie zakończyło się kodem ${code ?? 1}.`))
  })
})
const runCapture = (command, args) => new Promise((resolve, reject) => {
  const child = spawn(command, args, {
    cwd: process.cwd(),
    stdio: ['ignore', 'pipe', 'pipe']
  })
  let stdout = ''
  let stderr = ''
  child.stdout.on('data', chunk => { stdout += chunk })
  child.stderr.on('data', chunk => { stderr += chunk })
  child.on('error', reject)
  child.on('exit', code => {
    if (code === 0) resolve({ stdout, stderr })
    else reject(new Error(
      `Kontrola wdrożenia zakończyła się kodem ${code ?? 1}: ${stderr.trim()}`
    ))
  })
})
if (scope === 'hosting') {
  const webConfig = await loadAndValidateFirebaseTestConfig()
  if (webConfig.projectId !== target) {
    throw new Error('Build Hostingu i cel wdrożenia wskazują różne projekty.')
  }
  await run(process.execPath, [
    fileURLToPath(new URL('./buildFirebaseTestHosting.mjs', import.meta.url))
  ])
}

const firebaseCli = fileURLToPath(new URL(
  '../node_modules/firebase-tools/lib/bin/firebase.js',
  import.meta.url
))
const args = buildDevelopmentDeployArguments({ projectId: target, scope })
console.log(`Potwierdzony projekt rozwojowy: ${target}. Zakres: ${scope}.`)

await run(process.execPath, [firebaseCli, ...args])
if (scope === 'functions') {
  const verification = await runCapture(process.execPath, [
    firebaseCli,
    ...buildDevelopmentFunctionsListArguments(target)
  ])
  let response
  try {
    response = JSON.parse(verification.stdout)
  } catch {
    throw new Error('Firebase CLI zwrócił nieprawidłowy wynik functions:list.')
  }
  assertDevelopmentFunctionsActive(response)
  console.log('Wszystkie funkcje zbiorczego wdrożenia mają stan ACTIVE.')
  console.log('Ustawiam i sprawdzam publiczny transport wyłącznie dla callable.')
  await run(process.execPath, [
    fileURLToPath(new URL(
      './configureDevelopmentCallableAccess.mjs',
      import.meta.url
    )),
    `--confirm-project=${target}`,
    '--apply'
  ])
}
