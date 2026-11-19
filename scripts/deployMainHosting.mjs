import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { loadAndValidateFirebaseMainConfig } from './firebaseMainConfig.mjs'
import {
  assertMainHostingDeploymentTarget,
  buildMainHostingDeployArguments
} from './firebaseMainDeployment.mjs'

const confirmation = process.argv.slice(2)
  .find(value => value.startsWith('--confirm-project='))
  ?.slice('--confirm-project='.length)
const target = assertMainHostingDeploymentTarget(confirmation)
const webConfig = await loadAndValidateFirebaseMainConfig()
if (webConfig.projectId !== target) {
  throw new Error('Build aplikacji głównej i cel wdrożenia wskazują różne projekty.')
}
const firebaseCli = fileURLToPath(new URL(
  '../node_modules/firebase-tools/lib/bin/firebase.js',
  import.meta.url
))
const run = (command, args) => new Promise((resolve, reject) => {
  const child = spawn(command, args, { cwd: process.cwd(), stdio: 'inherit' })
  child.on('error', reject)
  child.on('exit', code => {
    if (code === 0) resolve()
    else reject(new Error(`Polecenie zakończyło się kodem ${code ?? 1}.`))
  })
})
console.log(`Jawna publikacja aplikacji głównej: ${target}, witryna gastromanager-app.`)
await run(process.execPath, [
  fileURLToPath(new URL('./buildFirebaseMainHosting.mjs', import.meta.url))
])
await run(process.execPath, [
  firebaseCli,
  ...buildMainHostingDeployArguments(target)
])
