import { spawn } from 'node:child_process'
import {
  DEVELOPMENT_ALL_CALLABLES,
  DEVELOPMENT_CALLABLE_PREFLIGHT_ORIGIN,
  DEVELOPMENT_FIREBASE_MANAGED_CALLABLES,
  assertCallablePreflight,
  assertPublicRunInvoker,
  buildAddPublicInvokerArguments,
  buildCallableClientUrl,
  buildFunctionDescribeArguments,
  buildGetRunIamPolicyArguments,
  resolveCallableService
} from './firebaseDevelopmentCallableAccess.mjs'
import { assertDevelopmentFirebaseProject } from '../src/utils/firebaseProjectPolicy.js'

const valueOf = name => process.argv.slice(2)
  .find(value => value.startsWith(`${name}=`))
  ?.slice(name.length + 1) || ''
const hasFlag = name => process.argv.slice(2).includes(name)
const projectId = assertDevelopmentFirebaseProject(valueOf('--confirm-project'), {
  operation: 'Konfiguracja dostępu do callable'
})
const apply = hasFlag('--apply')
const includePilot = hasFlag('--include-pilot')
const callableNames = includePilot
  ? DEVELOPMENT_ALL_CALLABLES
  : DEVELOPMENT_FIREBASE_MANAGED_CALLABLES
const gcloudCommand = 'gcloud'

const runCapture = (command, args) => new Promise((resolve, reject) => {
  const executable = process.platform === 'win32'
    ? process.env.ComSpec || 'cmd.exe'
    : command
  const executableArguments = process.platform === 'win32'
    ? ['/d', '/s', '/c', command, ...args]
    : args
  const child = spawn(executable, executableArguments, {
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
      `Polecenie gcloud zakończyło się kodem ${code ?? 1}: ${stderr.trim()}`
    ))
  })
})

const readJson = async args => {
  const result = await runCapture(gcloudCommand, args)
  try {
    return JSON.parse(result.stdout)
  } catch {
    throw new Error('gcloud zwrócił nieprawidłowy JSON.')
  }
}

const failures = []
for (const functionName of callableNames) {
  try {
    const description = await readJson(buildFunctionDescribeArguments({
      projectId,
      functionName
    }))
    const { serviceName } = resolveCallableService({ description, functionName })

    if (apply) {
      await runCapture(gcloudCommand, buildAddPublicInvokerArguments({
        projectId,
        serviceName
      }))
    }

    const policy = await readJson(buildGetRunIamPolicyArguments({
      projectId,
      serviceName
    }))
    assertPublicRunInvoker({ policy, functionName })

    const response = await fetch(buildCallableClientUrl({
      projectId,
      functionName
    }), {
      method: 'OPTIONS',
      headers: {
        Origin: DEVELOPMENT_CALLABLE_PREFLIGHT_ORIGIN,
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'content-type'
      }
    })
    assertCallablePreflight({
      functionName,
      status: response.status,
      headers: response.headers
    })
    console.log(`${functionName}: ACTIVE, publiczny invoker i CORS preflight — OK.`)
  } catch (error) {
    const message = String(error?.message || error)
    failures.push(`${functionName}: ${message}`)
    console.error(`${functionName}: BŁĄD — ${message}`)
  }
}

if (failures.length) {
  console.error(
    `Kontrola callable wykryła ${failures.length} problemów. ` +
    'Szczegóły znajdują się powyżej.'
  )
  process.exitCode = 1
} else {
  console.log(
    apply
      ? 'Dostęp transportowy callable został ustawiony i zweryfikowany.'
      : 'Dostęp transportowy callable został zweryfikowany bez zmian w chmurze.'
  )
}
