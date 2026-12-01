import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  isStandaloneWebApp,
  parseActivationInvitationLink
} from '../src/utils/installedAppActivation.js'
import {
  copyEmployeeActivationInvitationLink,
  isMobileActivationBrowser,
  shouldShowEmployeeActivationInstallGuide
} from '../src/utils/employeeActivationInstallation.js'
import { buildPwaOptions } from '../vite.config.js'

test('manifest uruchamia wszystkie trasy aplikacji we własnym widoku od strony głównej', () => {
  const options = buildPwaOptions({ enableDev: true })

  assert.equal(options.manifest.id, '/')
  assert.equal(options.manifest.start_url, '/')
  assert.equal(options.manifest.scope, '/')
  assert.equal(options.manifest.display, 'standalone')
  assert.equal(options.manifest.lang, 'pl')
  assert.equal(options.devOptions.enabled, true)
  assert.equal(buildPwaOptions().devOptions.enabled, false)
})

test('metadane Apple zachowują samodzielny widok jako zgodnościowy fallback', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')

  assert.match(html, /<html lang="pl">/)
  assert.match(html, /name="apple-mobile-web-app-capable" content="yes"/)
  assert.match(html, /name="apple-mobile-web-app-status-bar-style" content="default"/)
  assert.match(html, /name="apple-mobile-web-app-title" content="GastroManager"/)
})

test('aplikacja rozpoznaje tryb standalone z manifestu i starszego API Apple', () => {
  assert.equal(isStandaloneWebApp({
    matchMedia: query => ({ matches: query === '(display-mode: standalone)' }),
    navigatorObject: {}
  }), true)
  assert.equal(isStandaloneWebApp({
    matchMedia: () => ({ matches: false }),
    navigatorObject: { standalone: true }
  }), true)
  assert.equal(isStandaloneWebApp({
    matchMedia: () => ({ matches: false }),
    navigatorObject: {}
  }), false)
})

test('instrukcja instalacji pojawia się tylko w mobilnej przeglądarce, nie w standalone', () => {
  const iphone = {
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
    maxTouchPoints: 5
  }
  const android = {
    userAgentData: { mobile: true },
    userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/130'
  }

  assert.equal(isMobileActivationBrowser({ navigatorObject: iphone }), true)
  assert.equal(isMobileActivationBrowser({ navigatorObject: android }), true)
  assert.equal(shouldShowEmployeeActivationInstallGuide({
    navigatorObject: iphone,
    matchMedia: () => ({ matches: false })
  }), true)
  assert.equal(shouldShowEmployeeActivationInstallGuide({
    navigatorObject: { ...iphone, standalone: true },
    matchMedia: () => ({ matches: false })
  }), false)
  assert.equal(shouldShowEmployeeActivationInstallGuide({
    navigatorObject: android,
    matchMedia: query => ({ matches: query === '(display-mode: standalone)' })
  }), false)
  assert.equal(shouldShowEmployeeActivationInstallGuide({
    navigatorObject: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
    matchMedia: () => ({ matches: false })
  }), false)
})

test('kopiowanie przekazuje pełny link wyłącznie do schowka', async () => {
  const copied = []
  const link = 'https://app.example/aktywacja?t=sekretny-token-testowy'
  await copyEmployeeActivationInvitationLink({
    value: link,
    clipboard: { writeText: async value => copied.push(value) }
  })

  assert.deepEqual(copied, [link])
  await assert.rejects(
    copyEmployeeActivationInvitationLink({ value: '', clipboard: {} }),
    /Brak linku zaproszenia/u
  )
})

test('pełny link zaproszenia otwiera aktywację wewnątrz tej samej aplikacji', () => {
  assert.deepEqual(parseActivationInvitationLink({
    value: 'https://192.0.0.185:5173/aktywacja?t=testowy-token',
    currentOrigin: 'https://192.0.0.185:5173'
  }), {
    path: '/aktywacja',
    query: { t: 'testowy-token' }
  })
})

test('wejście odrzuca obcy host, złą trasę i brak tokenu', () => {
  for (const value of [
    'https://obcy.example/aktywacja?t=testowy-token',
    'https://192.0.0.185:5173/login?t=testowy-token',
    'https://192.0.0.185:5173/aktywacja'
  ]) {
    assert.throws(() => parseActivationInvitationLink({
      value,
      currentOrigin: 'https://192.0.0.185:5173'
    }))
  }
})

test('logowanie i niezatwierdzone urządzenie udostępniają ten sam bezpieczny wpis linku', async () => {
  const [login, account, entry, team, activation, installGuide] = await Promise.all([
    readFile(new URL('../src/views/LoginView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/AccountAccessView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/ActivationInvitationEntry.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/UstawieniaZespoluView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/ActivationView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/EmployeeActivationInstallGuide.vue', import.meta.url), 'utf8')
  ])

  assert.match(login, /<ActivationInvitationEntry :disabled="isLoggingIn"/)
  assert.match(account, /sessionStore\.deviceApprovalRequired[\s\S]*<ActivationInvitationEntry :disabled="isBusy"/)
  assert.match(entry, /parseActivationInvitationLink/)
  assert.match(entry, /router\.push\(route\)/)
  assert.match(entry, /Aktywuj dostęp na tym urządzeniu/)
  assert.match(entry, /Wklej tutaj otrzymany,[\s\S]*niewykorzystany link zaproszenia/)
  assert.match(entry, /Jeśli konto zostało już utworzone,[\s\S]*nie zakładaj kolejnego konta/)
  assert.match(entry, /Użyj linku zaproszenia/)
  assert.doesNotMatch(entry, /ekranu początkowego/)
  assert.doesNotMatch(entry, /localStorage|sessionStorage/)
  assert.match(team, /Skopiuj link i otwórz go w przeglądarce lub zeskanuj kod QR\. Jeśli aktywujesz aplikację z ekranu głównego telefonu, wklej link na jej ekranie aktywacji\./)
  assert.match(activation, /<EmployeeActivationInstallGuide :invitation-link="invitationLink"/)
  assert.match(activation, /waitForActivationAuthState/)
  assert.match(activation, /auth\/email-already-in-use[\s\S]*step\.value = 'login'/)
  assert.match(activation, /Zaproszenie nie zostało wykorzystane — spróbuj ponownie/)
  assert.match(installGuide, /Chcesz korzystać z aplikacji z ikonki na telefonie\?/)
  assert.match(installGuide, /Jak dodać do ekranu głównego\?/)
  assert.match(installGuide, /iPhone — Safari/)
  assert.match(installGuide, /Android — Chrome/)
  assert.match(installGuide, /Do ekranu głównego/)
  assert.doesNotMatch(installGuide, /ekranu początkowego/)
  assert.match(installGuide, /Uruchom ikonkę/)
  assert.match(installGuide, /Użyj linku zaproszenia i wklej ten sam link/)
  assert.match(installGuide, /masz już konto,[\s\S]*logowania hasłem/)
  assert.match(installGuide, /ten sam niewykorzystany link/)
  assert.match(installGuide, /Skopiuj link zaproszenia/)
  assert.doesNotMatch(installGuide, /localStorage|sessionStorage/)
})
