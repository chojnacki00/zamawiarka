import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createRestaurantOwnerActivationAttempt,
  isRestaurantOwnerActivationRetryable
} from '../src/utils/restaurantOwnerActivation.js'

const deferred = () => {
  let resolve
  let reject
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

test('opóźniona aktywacja pozostaje pojedynczą operacją mimo ponownego wywołania', async () => {
  const acceptance = deferred()
  let accepts = 0
  let sessions = 0
  const user = {
    emailVerified: true,
    reload: async () => {},
    getIdToken: async () => 'token-testowy'
  }
  const attempt = createRestaurantOwnerActivationAttempt({
    acceptInvitation: async () => {
      accepts += 1
      await acceptance.promise
    },
    initializeSession: async () => { sessions += 1 }
  })

  const first = attempt.activate({ user, token: 'invitation-token' })
  const second = attempt.activate({ user, token: 'invitation-token' })

  assert.equal(first, second)
  assert.equal(attempt.isPending(), true)
  assert.equal(accepts, 0)
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(accepts, 1)

  acceptance.resolve()
  assert.deepEqual(await first, { activated: true, reason: null })
  assert.equal(sessions, 1)
  assert.equal(attempt.isPending(), false)
})

test('sukces wymaga potwierdzonego e-maila, przyjęcia zaproszenia i inicjalizacji sesji', async () => {
  const order = []
  const user = {
    emailVerified: true,
    reload: async () => { order.push('reload') },
    getIdToken: async force => { order.push(`token:${force}`) }
  }
  const attempt = createRestaurantOwnerActivationAttempt({
    acceptInvitation: async token => { order.push(`accept:${token}`) },
    initializeSession: async receivedUser => {
      assert.equal(receivedUser, user)
      order.push('session')
    }
  })

  assert.deepEqual(
    await attempt.activate({ user, token: 'owner-token' }),
    { activated: true, reason: null }
  )
  assert.deepEqual(order, [
    'reload',
    'token:true',
    'accept:owner-token',
    'session'
  ])
})

test('brak potwierdzenia nie przyjmuje zaproszenia, a błąd pozwala na sensowne ponowienie', async () => {
  let accepts = 0
  const unverifiedUser = {
    emailVerified: false,
    reload: async () => {},
    getIdToken: async () => { throw new Error('nie powinno zostać wywołane') }
  }
  const attempt = createRestaurantOwnerActivationAttempt({
    acceptInvitation: async () => { accepts += 1 },
    initializeSession: async () => {}
  })

  assert.deepEqual(
    await attempt.activate({ user: unverifiedUser, token: 'owner-token' }),
    { activated: false, reason: 'email-not-verified' }
  )
  assert.equal(accepts, 0)

  assert.equal(isRestaurantOwnerActivationRetryable({ code: 'functions/unavailable' }), true)
  assert.equal(isRestaurantOwnerActivationRetryable({ code: 'functions/deadline-exceeded' }), false)
  assert.equal(isRestaurantOwnerActivationRetryable({ code: 'functions/permission-denied' }), false)
})

test('po przejściowym błędzie można ponowić tę samą aktywację', async () => {
  let attempts = 0
  const user = {
    emailVerified: true,
    reload: async () => {},
    getIdToken: async () => 'token-testowy'
  }
  const attempt = createRestaurantOwnerActivationAttempt({
    acceptInvitation: async () => {
      attempts += 1
      if (attempts === 1) {
        const error = new Error('Brak połączenia')
        error.code = 'functions/unavailable'
        throw error
      }
    },
    initializeSession: async () => {}
  })

  await assert.rejects(
    attempt.activate({ user, token: 'owner-token' }),
    error => error?.code === 'functions/unavailable'
  )
  assert.equal(attempt.isPending(), false)
  assert.deepEqual(
    await attempt.activate({ user, token: 'owner-token' }),
    { activated: true, reason: null }
  )
  assert.equal(attempts, 2)
})
