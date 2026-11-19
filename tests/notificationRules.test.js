import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import test from 'node:test'
import { createMemoryHistory, createRouter } from 'vue-router'
import {
  NOTIFICATION_TYPES,
  buildAvailabilityPeriodOpenedEvent,
  buildAvailabilityPeriodOpenedEventId,
  buildLegacySchedulePublishedEventId,
  buildSchedulePublishedEvent,
  buildSchedulePublishedEventId,
  getNextSchedulePublicationNotification,
  resolveNotificationTarget
} from '../src/utils/notificationRules.js'
import {
  consumeNotificationTarget,
  openNotificationRoute,
  rememberNotificationRoute,
  rememberNotificationTarget,
  resumeNotificationRouteAfterPin
} from '../src/utils/notificationNavigation.js'

const require = createRequire(import.meta.url)
const {
  selectRecipientMembers,
  subscriptionAcceptsEvent,
  buildNotificationContent,
  buildTargetUrl,
  formatAvailabilityDateRange,
  historyEventWasCleared,
  isInvalidPushSubscriptionError,
  shouldRetryPushDelivery,
  shouldSkipDelivery
} = require('../functions/notificationDomain.js')

const memoryStorage = () => {
  const values = new Map()
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key)
  }
}

test('każda publikacja ma stabilny identyfikator sekwencji i bezpieczny cel', () => {
  const firstIdentity = getNextSchedulePublicationNotification({
    scheduleId: 'schedule-1',
    previousSequence: 0
  })
  const secondIdentity = getNextSchedulePublicationNotification({
    scheduleId: 'schedule-1',
    previousSequence: firstIdentity.publicationSequence,
    wasPreviouslyPublished: true
  })
  const firstEvent = buildSchedulePublishedEvent({
    restaurantId: 'restaurant-a',
    scheduleId: 'schedule-1',
    publicationSequence: firstIdentity.publicationSequence,
    createdAt: 'timestamp',
    createdByAuthUid: 'manager-1'
  })
  const secondEvent = buildSchedulePublishedEvent({
    restaurantId: 'restaurant-a',
    scheduleId: 'schedule-1',
    publicationSequence: secondIdentity.publicationSequence,
    isRepublish: secondIdentity.isRepublish,
    createdAt: 'timestamp',
    createdByAuthUid: 'manager-1'
  })
  assert.equal(firstIdentity.eventId, buildSchedulePublishedEventId('schedule-1', 1))
  assert.equal(secondIdentity.eventId, buildSchedulePublishedEventId('schedule-1', 2))
  assert.notEqual(firstIdentity.eventId, secondIdentity.eventId)
  assert.equal(buildLegacySchedulePublishedEventId('schedule-1'), 'schedule_published__schedule-1')
  assert.equal(firstEvent.title, 'Opublikowano grafik')
  assert.equal(secondEvent.title, 'Ponownie opublikowano grafik')
  assert.equal(secondEvent.sourceRevision, 2)
  assert.equal(firstEvent.type, NOTIFICATION_TYPES.SCHEDULE_PUBLISHED)
  assert.deepEqual(resolveNotificationTarget(firstEvent.target), {
    name: 'GrafikKalendarzZmian',
    path: '/grafik/kalendarz',
    query: { scheduleId: 'schedule-1', fromNotification: '1' }
  })
  assert.equal(buildTargetUrl(firstEvent.target), '/grafik/kalendarz?scheduleId=schedule-1')
})

test('kolejne otwarcia okresu dostają odrębne stabilne identyfikatory', () => {
  const first = buildAvailabilityPeriodOpenedEvent({
    restaurantId: 'restaurant-a',
    periodId: 'period-1',
    openSequence: 1,
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31',
    createdAt: 'timestamp'
  })
  const second = buildAvailabilityPeriodOpenedEvent({
    restaurantId: 'restaurant-a',
    periodId: 'period-1',
    openSequence: 2,
    dateFrom: '2027-01-01',
    dateTo: '2027-01-31',
    createdAt: 'timestamp'
  })
  assert.equal(first.id, buildAvailabilityPeriodOpenedEventId('period-1', 1))
  assert.equal(second.id, buildAvailabilityPeriodOpenedEventId('period-1', 2))
  assert.notEqual(first.id, second.id)
  assert.deepEqual(first.dateRange, {
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31'
  })
})

test('backend buduje krótki i trwały opis zakresu okresu dyspozycji', () => {
  assert.equal(formatAvailabilityDateRange({
    dateFrom: '2026-12-01',
    dateTo: '2026-12-31'
  }), '1–31.12.26')
  assert.equal(formatAvailabilityDateRange({
    dateFrom: '2026-11-28',
    dateTo: '2026-12-05'
  }), '28.11–5.12.26')
  assert.equal(formatAvailabilityDateRange({
    dateFrom: '2026-12-28',
    dateTo: '2027-01-03'
  }), '28.12.26–3.01.27')
  assert.deepEqual(buildNotificationContent({
    type: NOTIFICATION_TYPES.AVAILABILITY_PERIOD_OPENED,
    dateRange: {
      dateFrom: '2026-12-01',
      dateTo: '2026-12-31'
    }
  }), {
    title: 'Otwarto okres dyspozycji 1–31.12.26',
    body: ''
  })
})

test('backend wybiera administratora oraz aktywnych pracowników objętych grafikiem', () => {
  const members = [
    { authUid: 'a', employeeId: 'e1', role: 'employee', status: 'active' },
    { authUid: 'b', employeeId: 'e2', role: 'employee', status: 'active' },
    { authUid: 'c', employeeId: 'e3', role: 'employee', status: 'blocked' },
    { authUid: 'owner', role: 'owner', status: 'active' }
  ]
  const employeesById = new Map([
    ['e1', { aktywny: true }],
    ['e2', { aktywny: false }],
    ['e3', { aktywny: true }]
  ])
  const recipients = selectRecipientMembers({
    eventType: NOTIFICATION_TYPES.SCHEDULE_PUBLISHED,
    members,
    employeesById,
    scheduleEmployeeIds: ['e1', 'e2', 'foreign-employee']
  })
  assert.deepEqual(recipients.map(item => item.authUid), ['a', 'owner'])
})

test('otwarcie okresu trafia do administratora i aktywnych pracowników', () => {
  const recipients = selectRecipientMembers({
    eventType: NOTIFICATION_TYPES.AVAILABILITY_PERIOD_OPENED,
    members: [
      { authUid: 'a', employeeId: 'e1', role: 'employee', status: 'active' },
      { authUid: 'b', employeeId: 'e2', role: 'employee', status: 'active' },
      { authUid: 'owner', role: 'owner', status: 'active' }
    ],
    employeesById: new Map([
      ['e1', { aktywny: true }],
      ['e2', { aktywny: true, archived: true }]
    ])
  })
  assert.deepEqual(recipients.map(item => item.authUid), ['a', 'owner'])
})

test('backend respektuje preferencję rodzaju osobno dla subskrypcji', () => {
  const subscription = {
    preferences: {
      schedulePublished: false,
      availabilityPeriodOpened: true
    }
  }
  assert.equal(subscriptionAcceptsEvent(
    subscription,
    NOTIFICATION_TYPES.SCHEDULE_PUBLISHED
  ), false)
  assert.equal(subscriptionAcceptsEvent(
    subscription,
    NOTIFICATION_TYPES.AVAILABILITY_PERIOD_OPENED
  ), true)
  assert.equal(subscriptionAcceptsEvent({}, NOTIFICATION_TYPES.SCHEDULE_PUBLISHED), true)
})

test('backend zapisuje historię przed sprawdzeniem aktywnych subskrypcji push', async () => {
  const source = await readFile(
    new URL('../functions/index.js', import.meta.url),
    'utf8'
  )
  const recipientLoopStart = source.indexOf('for (const member of recipients)')
  const deliveryBlock = source.slice(
    recipientLoopStart,
    source.indexOf('const deleteMemberSubscriptions', recipientLoopStart)
  )
  assert.ok(deliveryBlock.indexOf('await createHistory') >= 0)
  assert.ok(
    deliveryBlock.indexOf('await createHistory') <
      deliveryBlock.indexOf(".collection('notificationSubscriptions')")
  )
})

test('cel powiadomienia czeka bezpiecznie na odblokowanie PIN-em', () => {
  const storage = memoryStorage()
  assert.equal(rememberNotificationTarget({
    target: { name: 'availability_period', periodId: 'period-1' },
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage,
    now: 1000
  }), true)
  assert.deepEqual(consumeNotificationTarget({
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage,
    now: 2000
  }), {
    path: '/grafik/dyspozycyjnosc/kalendarz',
    query: { periodId: 'period-1', fromNotification: '1' }
  })
  assert.equal(consumeNotificationTarget({
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage
  }), null)
  assert.equal(rememberNotificationTarget({
    target: { name: 'external', url: 'https://example.com' },
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage
  }), false)
})

test('cel z zimnego startu PWA wygasa i jest zużywany tylko raz', () => {
  const durableStorage = memoryStorage()
  assert.equal(rememberNotificationTarget({
    target: { name: 'published_schedule', scheduleId: 'schedule-1' },
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage: durableStorage,
    now: 10_000
  }), true)
  assert.deepEqual(consumeNotificationTarget({
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage: durableStorage,
    now: 10_000 + 29 * 60 * 1000
  }), {
    path: '/grafik/kalendarz',
    query: { scheduleId: 'schedule-1', fromNotification: '1' }
  })
  assert.equal(consumeNotificationTarget({
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage: durableStorage
  }), null)

  assert.equal(rememberNotificationTarget({
    target: { name: 'published_schedule', scheduleId: 'schedule-2' },
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage: durableStorage,
    now: 20_000
  }), true)
  assert.equal(consumeNotificationTarget({
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage: durableStorage,
    now: 20_000 + 31 * 60 * 1000
  }), null)
})

test('trasa z klikniętego systemowego push przetrwa ekran PIN', () => {
  const durableStorage = memoryStorage()
  assert.equal(rememberNotificationRoute({
    route: {
      path: '/grafik/dyspozycyjnosc/kalendarz',
      query: {
        periodId: 'period-cold-start',
        fromNotification: '1',
        unsafe: 'ignored'
      }
    },
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage: durableStorage,
    now: 5000
  }), true)
  assert.deepEqual(consumeNotificationTarget({
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage: durableStorage,
    now: 6000
  }), {
    path: '/grafik/dyspozycyjnosc/kalendarz',
    query: {
      periodId: 'period-cold-start',
      fromNotification: '1'
    }
  })
})

test('kliknięcie push w zablokowanej PWA przechodzi przez PIN do właściwego okresu', async () => {
  const storage = memoryStorage()
  const context = {
    authUid: 'employee-1',
    restaurantId: 'restaurant-a'
  }
  let isPinLocked = true
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/pin', component: { template: '<div />' } },
      {
        path: '/grafik/dyspozycyjnosc/kalendarz',
        component: { template: '<div />' }
      }
    ]
  })
  router.beforeEach(to => {
    if (isPinLocked && to.path !== '/pin') {
      rememberNotificationRoute({
        route: to,
        ...context,
        storage,
        now: 1000
      })
      return '/pin'
    }
    return true
  })

  await router.push('/pin')
  const clickedRoute = router.resolve(
    '/grafik/dyspozycyjnosc/kalendarz?periodId=period-push&fromNotification=1'
  )
  assert.equal(await openNotificationRoute({
    router,
    route: clickedRoute,
    isPinLocked,
    ...context,
    storage,
    now: 1000
  }), true)
  assert.equal(router.currentRoute.value.path, '/pin')

  const unlockWithLocalPin = async () => {
    isPinLocked = false
    return { ok: true }
  }
  assert.deepEqual(await unlockWithLocalPin(), { ok: true })
  const resumedTarget = await resumeNotificationRouteAfterPin({
    router,
    ...context,
    storage,
    now: 1500
  })

  assert.equal(router.currentRoute.value.path, '/grafik/dyspozycyjnosc/kalendarz')
  assert.equal(router.currentRoute.value.query.periodId, 'period-push')
  assert.deepEqual(resumedTarget, {
    path: '/grafik/dyspozycyjnosc/kalendarz',
    query: { periodId: 'period-push', fromNotification: '1' }
  })
})

test('oczekujący cel push nie przechodzi do innego konta ani restauracji', () => {
  const storage = memoryStorage()
  assert.equal(rememberNotificationTarget({
    target: { name: 'published_schedule', scheduleId: 'schedule-1' },
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage,
    now: 1000
  }), true)
  assert.equal(consumeNotificationTarget({
    authUid: 'employee-2',
    restaurantId: 'restaurant-a',
    storage,
    now: 1500
  }), null)
  assert.equal(consumeNotificationTarget({
    authUid: 'employee-1',
    restaurantId: 'restaurant-a',
    storage,
    now: 1600
  }), null)
})

test('centrum powiadomień nie zostawia trasy po zwykłym otwarciu w odblokowanej aplikacji', async () => {
  const [source, routerSource] = await Promise.all([
    readFile(
      new URL('../src/stores/notificationStore.js', import.meta.url),
      'utf8'
    ),
    readFile(new URL('../src/router.js', import.meta.url), 'utf8')
  ])
  const prepareOpenBlock = source.slice(
    source.indexOf('const prepareOpen'),
    source.indexOf('const setInstallationSettings')
  )
  assert.doesNotMatch(prepareOpenBlock, /rememberNotificationTarget/)
  assert.match(
    routerSource,
    /if \(localPinRedirect === LOCAL_PIN_LOCK_PATH\) \{[\s\S]*rememberNotificationRoute/
  )
})

test('pierwsza publikacja i publikacja zmian zapisują osobne zdarzenia sekwencji', async () => {
  const source = await readFile(
    new URL('../src/stores/scheduleDraftsStore.js', import.meta.url),
    'utf8'
  )
  const firstPublicationBlock = source.slice(
    source.indexOf('const publishSchedule = async'),
    source.indexOf('const publishScheduleChanges = async')
  )
  const changesBlock = source.slice(
    source.indexOf('const publishScheduleChanges = async'),
    source.indexOf('const unpublishSchedule = async')
  )
  assert.match(firstPublicationBlock, /buildSchedulePublishedEvent/)
  assert.match(firstPublicationBlock, /transaction\.get\(notificationEventRef\)/)
  assert.match(firstPublicationBlock, /notificationPublicationSequence/)
  assert.match(changesBlock, /buildSchedulePublishedEvent/)
  assert.match(changesBlock, /notificationPublicationSequence/)
  assert.match(changesBlock, /transaction\.set\([\s\S]*notificationEventRef/)
})

test('backend rozpoznaje wyłącznie trwałe błędy nieaktualnej subskrypcji', () => {
  assert.equal(isInvalidPushSubscriptionError({ statusCode: 404 }), true)
  assert.equal(isInvalidPushSubscriptionError({ statusCode: 410 }), true)
  assert.equal(isInvalidPushSubscriptionError({ statusCode: 429 }), false)
  assert.equal(isInvalidPushSubscriptionError({ code: 'network-error' }), false)
})

test('ponowienie triggera nie wysyła drugi raz dostawy oznaczonej jako wysłana', () => {
  assert.equal(shouldSkipDelivery({ status: 'sent' }), true)
  assert.equal(shouldSkipDelivery({ status: 'failed' }), false)
  assert.equal(shouldSkipDelivery({ status: 'invalid_subscription' }), false)
  assert.equal(shouldSkipDelivery(null), false)
})

test('wyczyszczona historia nie wraca po ponowieniu starego zdarzenia', () => {
  const clearedAt = { seconds: 200, nanoseconds: 0 }
  assert.equal(historyEventWasCleared({
    eventCreatedAt: { seconds: 199, nanoseconds: 999000000 },
    clearedAt
  }), true)
  assert.equal(historyEventWasCleared({
    eventCreatedAt: { seconds: 200, nanoseconds: 0 },
    clearedAt
  }), true)
  assert.equal(historyEventWasCleared({
    eventCreatedAt: { seconds: 201, nanoseconds: 0 },
    clearedAt
  }), false)
  assert.equal(historyEventWasCleared({
    eventCreatedAt: null,
    clearedAt
  }), true)
  assert.equal(historyEventWasCleared({
    eventCreatedAt: { seconds: 1, nanoseconds: 0 },
    clearedAt: null
  }), false)
})

test('backend respektuje znacznik czyszczenia przed odtworzeniem historii', async () => {
  const source = await readFile(
    new URL('../functions/index.js', import.meta.url),
    'utf8'
  )
  const historyBlock = source.slice(
    source.indexOf('const createHistory = async'),
    source.indexOf('const sendToSubscription = async')
  )
  assert.match(historyBlock, /notificationState[^]*history/)
  assert.match(historyBlock, /historyEventWasCleared/)
  assert.match(historyBlock, /historySnapshot\.exists/)
  assert.match(source, /if \(historyResult\.suppressed\) continue/)
})

test('backend ogranicza ponowienia Web Push do dwóch prób', () => {
  assert.equal(shouldRetryPushDelivery({
    error: { statusCode: 503 },
    attempt: 1,
    maxAttempts: 2
  }), true)
  assert.equal(shouldRetryPushDelivery({
    error: { statusCode: 503 },
    attempt: 2,
    maxAttempts: 2
  }), false)
  assert.equal(shouldRetryPushDelivery({
    error: { statusCode: 410 },
    attempt: 1,
    maxAttempts: 2
  }), false)
})

test('funkcje powiadomień mają jawne ograniczenia kosztów i bez platformowej pętli retry', async () => {
  const source = await readFile(
    new URL('../functions/index.js', import.meta.url),
    'utf8'
  )
  assert.match(source, /DELIVERY_RUNTIME_OPTIONS[\s\S]*minInstances: 0[\s\S]*maxInstances: 2[\s\S]*concurrency: 1[\s\S]*timeoutSeconds: 60[\s\S]*retry: false/)
  assert.match(source, /CLEANUP_RUNTIME_OPTIONS[\s\S]*minInstances: 0[\s\S]*maxInstances: 1[\s\S]*concurrency: 1[\s\S]*timeoutSeconds: 60[\s\S]*retry: false/)
  assert.doesNotMatch(source, /retry: true/)
})

test('docelowe widoki obsługują identyfikator z powiadomienia i brak dokumentu', async () => {
  const [publishedCalendar, availabilityCalendar] = await Promise.all([
    readFile(
      new URL('../src/views/grafik/GrafikKalendarzZmianView.vue', import.meta.url),
      'utf8'
    ),
    readFile(
      new URL('../src/views/grafik/GrafikKalendarzDyspozycjiView.vue', import.meta.url),
      'utf8'
    )
  ])
  assert.match(publishedCalendar, /requestedScheduleId/)
  assert.match(publishedCalendar, /Grafik wskazany w powiadomieniu nie jest już dostępny/)
  assert.match(availabilityCalendar, /route\.query\.periodId/)
  assert.match(availabilityCalendar, /Okres dyspozycji wskazany w powiadomieniu nie jest już dostępny/)
})
