import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  isStandaloneWebApp,
  parseActivationInvitationLink
} from '../src/utils/installedAppActivation.js'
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
  const [login, account, entry, team] = await Promise.all([
    readFile(new URL('../src/views/LoginView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/AccountAccessView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/ActivationInvitationEntry.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/UstawieniaZespoluView.vue', import.meta.url), 'utf8')
  ])

  assert.match(login, /<ActivationInvitationEntry :disabled="isLoggingIn"/)
  assert.match(account, /sessionStore\.deviceApprovalRequired[\s\S]*<ActivationInvitationEntry :disabled="isBusy"/)
  assert.match(entry, /parseActivationInvitationLink/)
  assert.match(entry, /router\.push\(route\)/)
  assert.match(entry, /Aktywuj dostęp na tym urządzeniu/)
  assert.match(entry, /Aplikacja dodana do ekranu głównego wymaga osobnej aktywacji/)
  assert.match(entry, /Użyj linku zaproszenia/)
  assert.doesNotMatch(entry, /ekranu początkowego/)
  assert.doesNotMatch(entry, /localStorage|sessionStorage/)
  assert.match(team, /Skopiuj link i otwórz go w przeglądarce lub zeskanuj kod QR\. Jeśli aktywujesz aplikację z ekranu głównego telefonu, wklej link na jej ekranie aktywacji\./)
})
