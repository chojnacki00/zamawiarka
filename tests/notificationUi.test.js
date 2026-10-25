import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('ustawienia PIN pokazują przełącznik konkretnego urządzenia', async () => {
  const [view, setting, service] = await Promise.all([
    read('../src/views/LocalPinLockView.vue'),
    read('../src/components/DeviceNotificationSetting.vue'),
    read('../src/services/webPushNotifications.js')
  ])
  assert.match(view, /<DeviceNotificationSetting/)
  assert.match(setting, /Powiadomienia na tym urządzeniu/)
  assert.match(setting, /Nowy grafik/)
  assert.match(setting, /Otwarty okres dyspozycji/)
  assert.match(service, /Notification\.requestPermission/)
  assert.match(setting, /ustawieniach systemowych|ustawieniach powiadomień/)
})

test('PIN ma pionową listę akcji, a ustawienia własne listę wyłącznie administratora', async () => {
  const [pinView, settingsView, ownerView, access] = await Promise.all([
    read('../src/views/LocalPinLockView.vue'),
    read('../src/views/UstawieniaView.vue'),
    read('../src/views/UstawieniaWlasneView.vue'),
    read('../src/utils/accessControl.js')
  ])
  assert.match(pinView, /class="settings-menu"/)
  assert.match(pinView, /settings-menu-item danger[\s\S]*Odłącz urządzenie/)
  assert.match(pinView, /settings-menu-icon notifications[\s\S]*Powiadomienia/)
  assert.ok(
    pinView.indexOf('>Powiadomienia</span>') <
      pinView.indexOf('>Odłącz urządzenie</span>')
  )
  assert.doesNotMatch(pinView, /settings-tabs/)
  assert.match(settingsView, /authorizationStore\.isOwner[\s\S]*Ustawienia własne/)
  assert.match(ownerView, /section === 'list'/)
  assert.match(ownerView, /Ustawienia powiadomień/)
  assert.match(ownerView, /section = 'notifications'/)
  assert.match(ownerView, /<DeviceNotificationSetting/)
  assert.match(access, /OWNER_ONLY_ROUTES[\s\S]*\/ustawienia\/wlasne/)
})

test('centrum pokazuje dzwonek tylko na stronie głównej bez wewnętrznego banera', async () => {
  const [app, component, store] = await Promise.all([
    read('../src/App.vue'),
    read('../src/components/NotificationCenter.vue'),
    read('../src/stores/notificationStore.js')
  ])
  assert.match(app, /const showNotificationBell = computed\(\(\) => route\.path === '\/'\)/)
  assert.match(app, /:show-bell="showNotificationBell"/)
  assert.match(app, /const appContext = \{[\s\S]*showNotificationBell/)
  assert.match(component, /v-if="showBell"/)
  assert.match(component, /notification-bell-slash/)
  assert.match(component, /pushIsExplicitlyDisabled/)
  assert.match(component, /push-checking/)
  assert.match(component, /push-error/)
  assert.match(component, /:aria-label="bellLabel"/)
  assert.match(store, /pushState/)
  assert.doesNotMatch(component, /notification-banner/)
  assert.doesNotMatch(component, /store\.banner/)
  assert.doesNotMatch(store, /showBannerOnce|firestore-history|visibilityState/)
  const settingsChangedBlock = component.slice(
    component.indexOf('const handleNotificationSettingsChanged'),
    component.indexOf('const clearHistoryActionState')
  )
  assert.doesNotMatch(settingsChangedBlock, /refreshPushState/)
  assert.match(store, /readAt: serverTimestamp\(\)/)
  assert.match(store, /orderBy\('createdAt', 'desc'\)/)
})

test('centrum bezpiecznie zarządza całą historią bez zmiany subskrypcji', async () => {
  const [component, store] = await Promise.all([
    read('../src/components/NotificationCenter.vue'),
    read('../src/stores/notificationStore.js')
  ])
  assert.match(component, /Oznacz wszystkie jako przeczytane/)
  assert.match(component, /Wyczyścić historię powiadomień/)
  assert.match(component, /class="notification-clear-action"/)
  assert.match(component, /aria-label="Wyczyść powiadomienia"/)
  assert.match(component, /<polyline points="3 6 5 6 21 6"/)
  assert.match(component, /await store\.markAllAsRead\(\)/)
  assert.match(component, /await store\.clearHistory\(\)/)
  assert.match(component, /const closePanel = \(\) => \{[\s\S]*clearTransientPanelState\(\)/)
  assert.match(component, /const togglePanel = \(\) => \{[\s\S]*clearTransientPanelState\(\)/)
  assert.match(component, /openClearConfirmation[\s\S]*notificationPanel\.value\?\.scrollTo/)
  assert.ok(
    component.indexOf('v-if="clearConfirmationVisible"') <
      component.indexOf('class="notification-actions"')
  )
  assert.match(component, /\.notification-actions \{[^}]*justify-content: flex-end/)
  assert.match(component, /\.notification-panel h2 \{[^}]*color: #0f172a[^}]*font-weight: 900/)
  assert.match(store, /HISTORY_WRITE_BATCH_SIZE = 400/)
  assert.match(store, /notificationState[^]*history/)
  assert.match(store, /where\('createdAt', '<=', clearedAt\)/)
  const clearBlock = store.slice(
    store.indexOf('const clearHistory'),
    store.indexOf('const prepareOpen')
  )
  assert.doesNotMatch(clearBlock, /notificationSubscriptions/)
})

test('błąd preferencji przywraca stan, a historia ma osobny pusty i błędny stan', async () => {
  const [setting, center] = await Promise.all([
    read('../src/components/DeviceNotificationSetting.vue'),
    read('../src/components/NotificationCenter.vue')
  ])
  assert.match(setting, /preferences\.value = previous/)
  assert.match(setting, /state\.value = previousState/)
  assert.match(setting, /Preferencje zostały zapisane/)
  assert.doesNotMatch(setting, /Włączenie poprosi system o zgodę/)
  assert.doesNotMatch(setting, /Włączone dla tej instalacji/)
  assert.doesNotMatch(setting, /Zapisywanie ustawienia/)
  assert.match(setting, /PUSH_DEVICE_STATES\.BLOCKED/)
  assert.match(setting, /PUSH_DEVICE_STATES\.UNSUPPORTED/)
  assert.match(center, /store\.error/)
  assert.match(center, /!store\.items\.length[\s\S]*Brak powiadomień/)
})

test('Service Worker zawsze pokazuje systemowe powiadomienie, a globalny odbiornik zachowuje kliknięcie przez PIN', async () => {
  const [source, center, app] = await Promise.all([
    read('../src/sw.js'),
    read('../src/components/NotificationCenter.vue'),
    read('../src/App.vue')
  ])
  assert.match(source, /visibilityState === 'visible'/)
  assert.match(source, /GM_NOTIFICATION_RECEIVED/)
  assert.match(source, /GM_NOTIFICATION_CLICKED/)
  assert.match(source, /existingWindow\.postMessage/)
  assert.match(source, /source: 'web-push'/)
  assert.match(source, /Service Worker Push/)
  assert.match(source, /GM_SW_DIAGNOSTICS_REQUEST/)
  assert.match(source, /GM_SW_DIAGNOSTICS_RESPONSE/)
  const pushBlock = source.slice(
    source.indexOf("self.addEventListener('push'"),
    source.indexOf("self.addEventListener('notificationclick'")
  )
  assert.match(pushBlock, /visibleWindows\.forEach/)
  assert.match(pushBlock, /await self\.registration\.showNotification/)
  assert.doesNotMatch(pushBlock, /visibleWindow[\s\S]*return/)
  assert.match(source, /if \(body\) notificationOptions\.body = body/)
  assert.match(source, /allowedTargetPaths/)
  assert.doesNotMatch(center, /showBannerOnce|notification-banner/)
  assert.match(app, /const handleServiceWorkerNotificationClick = event =>/)
  assert.match(app, /event\.data\?\.type !== 'GM_NOTIFICATION_CLICKED'/)
  assert.match(app, /openNotificationRoute\(\{/)
  assert.match(
    app,
    /navigator\.serviceWorker\?\.addEventListener\([\s\S]*'message',[\s\S]*handleServiceWorkerNotificationClick/
  )
  assert.match(
    app,
    /navigator\.serviceWorker\?\.removeEventListener\([\s\S]*'message',[\s\S]*handleServiceWorkerNotificationClick/
  )
})

test('centrum pokazuje zakres okresu w jednym wierszu bez pustego opisu', async () => {
  const source = await read('../src/components/NotificationCenter.vue')
  assert.match(source, /<span v-if="item\.body">\{\{ item\.body \}\}<\/span>/)
  assert.match(source, /compact: !item\.body/)
  assert.match(source, /notification-item\.compact strong[^}]*clamp\(12px, 3\.5vw, 14px\)/)
  assert.doesNotMatch(source, /notification-item strong[^}]*text-overflow: ellipsis/)
})

test('centrum ma spójne ikony, wyróżnioną listę i właściwe akcje', async () => {
  const source = await read('../src/components/NotificationCenter.vue')
  assert.match(source, /class="notification-panel-close"/)
  assert.match(source, /\.notification-panel-close[^}]*background: #ef4444/)
  assert.match(source, /class="notification-list"/)
  assert.match(source, /class="notification-event-icon"/)
  assert.match(source, /item\.type === 'schedule_published'/)
  assert.match(source, /<rect x="3" y="4" width="18" height="18"/)
  assert.match(source, /<circle cx="12" cy="12" r="10"/)
  assert.match(source, /\.notification-item\.unread \{[^}]*border-left: 4px solid #2563eb/)
  assert.doesNotMatch(source, /\.notification-item\.unread \{[^}]*border-right/)
  assert.match(source, /\.notification-actions \{[^}]*justify-content: flex-end/)
  assert.match(source, /\.notification-clear-action \{[^}]*width: 42px[^}]*border-radius: 50%/)
  assert.ok(
    source.indexOf('class="notification-clear-action"') <
      source.indexOf('v-if="clearConfirmationVisible"')
  )
})
