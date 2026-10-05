import assert from 'node:assert/strict'
import test from 'node:test'
import {
  classifyNotificationError,
  getNotificationErrorMessage,
  NOTIFICATION_ERROR_KINDS
} from '../src/utils/notificationErrors.js'
import { buildNotificationBellLabel } from '../src/utils/notificationPreferences.js'

test('błędy powiadomień rozróżniają konfigurację, dostęp, połączenie i zapis', () => {
  assert.equal(classifyNotificationError({
    code: 'notifications/not-configured'
  }), NOTIFICATION_ERROR_KINDS.CONFIGURATION)
  assert.equal(classifyNotificationError({
    code: 'permission-denied'
  }), NOTIFICATION_ERROR_KINDS.PERMISSION)
  assert.equal(classifyNotificationError({
    code: 'unavailable'
  }), NOTIFICATION_ERROR_KINDS.CONNECTION)
  assert.equal(classifyNotificationError({}, {
    operation: 'write'
  }), NOTIFICATION_ERROR_KINDS.WRITE)
})

test('komunikaty nie ujawniają surowego komunikatu Firebase', () => {
  const permission = getNotificationErrorMessage({
    code: 'permission-denied',
    message: 'Missing or insufficient permissions.'
  }, { operation: 'write' })
  const history = getNotificationErrorMessage({
    code: 'permission-denied'
  }, { operation: 'history' })
  assert.match(permission, /Dostęp został odrzucony/)
  assert.match(history, /historii powiadomień/)
  assert.doesNotMatch(permission, /Missing|insufficient/)
})

test('opis dzwonka uwzględnia rzeczywisty push i liczbę nieprzeczytanych', () => {
  assert.equal(buildNotificationBellLabel({
    pushEnabled: false,
    unreadCount: 3
  }), 'Historia powiadomień. Push wyłączony. 3 nieprzeczytane powiadomienia.')
  assert.equal(buildNotificationBellLabel({
    pushEnabled: true,
    unreadCount: 0
  }), 'Historia powiadomień. Push włączony. Brak nieprzeczytanych.')
  assert.match(buildNotificationBellLabel({
    pushEnabled: true,
    unreadCount: 22
  }), /22 nieprzeczytane powiadomienia/)
  assert.match(buildNotificationBellLabel({
    pushState: 'checking',
    unreadCount: 1
  }), /Sprawdzanie stanu push/)
  assert.match(buildNotificationBellLabel({
    pushState: 'error',
    unreadCount: 0
  }), /Nie udało się potwierdzić stanu push/)
})
