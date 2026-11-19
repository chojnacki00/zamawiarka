import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createBlockedAccessRecheckController } from '../src/utils/blockedAccessRecheck.js'

const deferred = () => {
  let resolve
  const promise = new Promise(next => { resolve = next })
  return { promise, resolve }
}

test('powrót widocznej PWA ponawia kontrolę tylko dla blokady restauracji', async () => {
  let applicable = true
  let visibilityState = 'hidden'
  let calls = 0
  const controller = createBlockedAccessRecheckController({
    isApplicable: () => applicable,
    getVisibilityState: () => visibilityState,
    recheck: async () => {
      calls += 1
      return true
    }
  })

  assert.equal(await controller.handleVisibilityChange(), false)
  assert.equal(calls, 0)

  visibilityState = 'visible'
  assert.equal(await controller.handleVisibilityChange(), true)
  assert.equal(calls, 1)

  applicable = false
  assert.equal(await controller.handlePageShow(), false)
  assert.equal(calls, 1)
})

test('równoczesny pageshow i visibilitychange wykonują jedną kontrolę', async () => {
  const response = deferred()
  let calls = 0
  const controller = createBlockedAccessRecheckController({
    isApplicable: () => true,
    getVisibilityState: () => 'visible',
    recheck: async () => {
      calls += 1
      await response.promise
      return true
    }
  })

  const pageShow = controller.handlePageShow()
  const visibilityChange = controller.handleVisibilityChange()
  assert.equal(controller.isPending(), true)
  assert.equal(pageShow, visibilityChange)
  assert.equal(calls, 0)

  response.resolve()
  assert.equal(await pageShow, true)
  assert.equal(calls, 1)
  assert.equal(controller.isPending(), false)
})
