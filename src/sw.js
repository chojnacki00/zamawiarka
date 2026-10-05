import { cleanupOutdatedCaches, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { createHandlerBoundToURL } from 'workbox-precaching'

precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()

registerRoute(new NavigationRoute(
  createHandlerBoundToURL('/index.html'),
  { denylist: [/^\/__/] }
))

const allowedTargetPaths = new Set([
  '/grafik/kalendarz',
  '/grafik/dyspozycyjnosc/kalendarz'
])

const testPushDiagnosticsEnabled = import.meta.env.MODE === 'test'
const SW_DIAGNOSTIC_VERSION = 'notifications-push-v1'

const workerPath = value => {
  try {
    const url = new URL(String(value || ''), self.location.origin)
    return `${url.pathname}${url.search}`
  } catch {
    return ''
  }
}

const logPushDiagnostic = (phase, details = {}) => {
  if (!testPushDiagnosticsEnabled) return
  console.info('[GastroManager:test][Service Worker Push]', phase, details)
}

const normalizeTargetUrl = value => {
  try {
    const url = new URL(String(value || ''), self.location.origin)
    if (url.origin !== self.location.origin || !allowedTargetPaths.has(url.pathname)) {
      return '/'
    }
    url.searchParams.set('fromNotification', '1')
    return `${url.pathname}${url.search}`
  } catch {
    return '/'
  }
}

self.addEventListener('message', event => {
  if (event.data?.type === 'SKIP_WAITING') self.skipWaiting()
  if (event.data?.type === 'GM_SW_DIAGNOSTICS_REQUEST') {
    event.source?.postMessage?.({
      type: 'GM_SW_DIAGNOSTICS_RESPONSE',
      version: SW_DIAGNOSTIC_VERSION,
      pushHandler: true,
      workerScope: workerPath(self.registration.scope)
    })
  }
})

self.addEventListener('push', event => {
  event.waitUntil((async () => {
    let payload = {}
    try {
      payload = event.data?.json?.() || {}
    } catch {
      payload = {}
    }

    const eventId = String(payload.eventId || '').trim()
    const targetUrl = normalizeTargetUrl(payload.targetUrl)
    const windows = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    })
    const visibleWindows = windows.filter(
      client => client.visibilityState === 'visible'
    )

    logPushDiagnostic('odebrano-zdarzenie', {
      hasPayload: Boolean(event.data),
      hasEventId: Boolean(eventId),
      clientsCount: windows.length,
      visibleClientsCount: visibleWindows.length,
      workerScope: workerPath(self.registration.scope)
    })

    visibleWindows.forEach(client => {
      client.postMessage({
        type: 'GM_NOTIFICATION_RECEIVED',
        eventId,
        source: 'web-push'
      })
    })

    const notificationOptions = {
      icon: '/icon.png',
      badge: '/icon.png',
      tag: eventId || undefined,
      renotify: false,
      data: { eventId, targetUrl }
    }
    const body = String(payload.body || '').trim()
    if (body) notificationOptions.body = body

    try {
      await self.registration.showNotification(
        String(payload.title || 'GastroManager'),
        notificationOptions
      )
      logPushDiagnostic('showNotification-zakończone', {
        hasEventId: Boolean(eventId)
      })
    } catch (error) {
      if (testPushDiagnosticsEnabled) {
        console.error(
          '[GastroManager:test][Service Worker Push] showNotification-błąd',
          { name: String(error?.name || 'Error') }
        )
      }
      throw error
    }
  })())
})

self.addEventListener('notificationclick', event => {
  event.notification.close()
  event.waitUntil((async () => {
    const targetUrl = normalizeTargetUrl(event.notification.data?.targetUrl)
    const windows = await self.clients.matchAll({
      type: 'window',
      includeUncontrolled: true
    })
    const existingWindow = windows[0]
    if (existingWindow) {
      existingWindow.postMessage({
        type: 'GM_NOTIFICATION_CLICKED',
        targetUrl
      })
      await existingWindow.focus()
      return
    }
    await self.clients.openWindow(targetUrl)
  })())
})
