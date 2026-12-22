import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, nextTick } from 'vue'
import * as Vue from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createServer } from 'vite'

let documentRoot = { activeElement: null }

const node = (tag, text = '') => {
  const target = {
    tag,
    text,
    props: {},
    children: [],
    parent: null,
    value: '',
    listeners: {},
    addEventListener (name, handler) { this.listeners[name] = handler },
    removeEventListener (name) { delete this.listeners[name] },
    getRootNode () { return documentRoot },
    focus () {}
  }
  return target
}

const renderer = createRenderer({
  patchProp (element, key, previous, next) { element.props[key] = next },
  insert (child, parent, anchor = null) {
    child.parent = parent
    const index = anchor ? parent.children.indexOf(anchor) : -1
    if (index >= 0) parent.children.splice(index, 0, child)
    else parent.children.push(child)
  },
  remove (child) {
    const index = child.parent?.children.indexOf(child) ?? -1
    if (index >= 0) child.parent.children.splice(index, 1)
  },
  createElement: tag => node(tag),
  createText: text => node('#text', text),
  createComment: text => node('#comment', text),
  setText (target, text) { target.text = text },
  setElementText (target, text) {
    target.text = text
    target.children = []
  },
  parentNode: target => target.parent,
  nextSibling (target) {
    const siblings = target.parent?.children || []
    return siblings[siblings.indexOf(target) + 1] || null
  },
  setScopeId () {},
  cloneNode: target => ({ ...target, children: [...target.children] }),
  insertStaticContent (content, parent, anchor) {
    const target = node('#static', content)
    const index = anchor ? parent.children.indexOf(anchor) : -1
    if (index >= 0) parent.children.splice(index, 0, target)
    else parent.children.push(target)
    return [target, target]
  }
})

const content = target => [
  target?.text || '',
  ...(target?.children || []).map(content)
].join('')

const find = (target, predicate) => {
  if (!target) return null
  if (predicate(target)) return target
  for (const child of target.children || []) {
    const match = find(child, predicate)
    if (match) return match
  }
  return null
}

const findAll = (target, predicate, result = []) => {
  if (!target) return result
  if (predicate(target)) result.push(target)
  for (const child of target.children || []) findAll(child, predicate, result)
  return result
}

const button = (target, label) => find(target, candidate => (
  candidate.tag === 'button' && content(candidate).trim() === label
))

const buttonByAria = (target, label) => find(target, candidate => (
  candidate.tag === 'button' && candidate.props?.['aria-label'] === label
))

const click = async target => {
  assert.ok(target, 'Oczekiwany przycisk nie został wyrenderowany.')
  assert.equal(typeof target.props?.onClick, 'function')
  await target.props.onClick({ target })
  await nextTick()
}

const setModelValue = async (target, value) => {
  assert.ok(target, 'Oczekiwane pole formularza nie zostało wyrenderowane.')
  const handler = target.props?.['onUpdate:modelValue']
  assert.ok(handler, 'Pole nie udostępnia obsługi v-model.')
  target.value = value
  if (Array.isArray(handler)) handler.forEach(item => item(value))
  else handler(value)
  await nextTick()
}

const compileClientRender = (source, filename, id) => {
  const { descriptor } = parse(source, { filename })
  const script = compileScript(descriptor, { id })
  const compiled = compile(descriptor.template.content, {
    mode: 'function',
    prefixIdentifiers: true,
    bindingMetadata: script.bindings
  })
  return new Function('Vue', compiled.code)(Vue)
}

test('formularze etapu 4 zapisują opis bez powodu i anulują wpis z audytem', async () => {
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const originalDocumentConstructor = globalThis.Document
  const listeners = new Map()
  class MockDocument {
    constructor () { this.activeElement = null }
  }
  documentRoot = new MockDocument()
  globalThis.Document = MockDocument
  globalThis.window = {
    setInterval,
    clearInterval
  }
  globalThis.document = {
    visibilityState: 'visible',
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: name => listeners.delete(name)
  }

  const vite = await createServer({
    appType: 'custom',
    server: { middlewareMode: true }
  })
  let app = null

  try {
    const viewPath = 'src/views/CzasPracyHistoriaView.vue'
    const dateTimePath = 'src/components/workTime/WorkTimeDateTimeRow.vue'
    const entryEditorPath = 'src/components/workTime/WorkTimeEntryEditor.vue'
    const [viewModule, dateTimeModule, entryEditorModule] = await Promise.all([
      vite.ssrLoadModule(`/${viewPath}`),
      vite.ssrLoadModule(`/${dateTimePath}`),
      vite.ssrLoadModule(`/${entryEditorPath}`)
    ])
    dateTimeModule.default.render = compileClientRender(
      fs.readFileSync(dateTimePath, 'utf8'),
      'WorkTimeDateTimeRow.vue',
      'work-time-history-date-time'
    )
    dateTimeModule.default.ssrRender = undefined
    entryEditorModule.default.render = compileClientRender(
      fs.readFileSync(entryEditorPath, 'utf8'),
      'WorkTimeEntryEditor.vue',
      'work-time-history-entry-editor'
    )
    entryEditorModule.default.ssrRender = undefined
    const component = {
      ...viewModule.default,
      render: compileClientRender(
        fs.readFileSync(viewPath, 'utf8'),
        'CzasPracyHistoriaView.vue',
        'work-time-stage-4-interaction'
      ),
      ssrRender: undefined
    }
    const { useAccountSessionStore } = await vite.ssrLoadModule(
      '/src/stores/accountSessionStore.js'
    )
    const { useWorkTimeStore } = await vite.ssrLoadModule(
      '/src/stores/workTimeStore.js'
    )

    const pinia = createPinia()
    const accountStore = useAccountSessionStore(pinia)
    accountStore.authUser = { uid: 'employee-stage-4', emailVerified: true }
    accountStore.currentRestaurantId = 'restaurant-stage-4'
    accountStore.currentMembership = {
      id: 'employee-stage-4',
      authUid: 'employee-stage-4',
      restaurantId: 'restaurant-stage-4',
      employeeId: 'employee-stage-4',
      role: 'employee',
      status: 'active',
      permissionProfileId: 'profile-stage-4'
    }
    accountStore.currentEmployee = {
      id: 'employee-stage-4',
      imie: 'Anna',
      nazwisko: 'Testowa',
      aktywny: true
    }
    accountStore.permissions = {
      can_use_work_time: true,
      can_correct_work_time: true
    }
    accountStore.currentDeviceSession = { status: 'active' }
    accountStore.localPinConfigured = true
    accountStore.isPinLocked = false
    accountStore.isMembershipContextReady = true

    const store = useWorkTimeStore(pinia)
    const now = Date.now()
    store.history = [{
      id: 'entry-stage-4',
      employeeId: 'employee-stage-4',
      effectiveStartedAtMillis: now - 4 * 60 * 60 * 1000,
      effectiveEndedAtMillis: now - 60 * 60 * 1000,
      registeredStartedAtMillis: now - 4 * 60 * 60 * 1000,
      registeredEndedAtMillis: now - 60 * 60 * 1000,
      durationMilliseconds: 3 * 60 * 60 * 1000,
      restaurantTimeZone: 'Europe/Warsaw',
      source: 'self_device',
      description: 'Opis początkowy',
      revision: 0,
      corrections: [],
      isOpen: false,
      isCancelled: false,
      isManual: false,
      correctionState: 'none'
    }]
    store.historySummary = {
      calculatedAtMillis: now,
      totalMilliseconds: 3 * 60 * 60 * 1000,
      runningMilliseconds: 0,
      includesOpenEntry: false,
      rangeStartMillis: now - 31 * 24 * 60 * 60 * 1000,
      rangeEndMillis: now + 60_000
    }
    store.loadTeamEmployees = async () => []
    const loadedRanges = []
    store.loadHistory = async ({ range } = {}) => {
      if (range) store.appliedHistoryRange = range
      if (range) loadedRanges.push({ ...range })
      return { entries: store.history, summary: store.historySummary }
    }
    const added = []
    const corrected = []
    const cancelled = []
    store.addMissingEntry = async payload => added.push(payload)
    store.saveCorrection = async payload => corrected.push(payload)
    store.cancelEntry = async payload => cancelled.push(payload)

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/czas-pracy/historia', component: { render: () => null } }]
    })
    await router.push('/czas-pracy/historia')
    await router.isReady()

    const root = node('#root')
    app = renderer.createApp(component)
    app.use(pinia)
    app.use(router)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await nextTick()

    const filterDateInputs = findAll(root, candidate => (
      candidate.tag === 'input' && candidate.props?.type === 'date'
    ))
    const filterTimeInputs = findAll(root, candidate => (
      candidate.tag === 'input' && candidate.props?.type === 'text'
    ))
    await setModelValue(filterDateInputs[0], '2028-02-10')
    assert.equal(filterDateInputs[1].value, '2028-02-29')
    assert.equal(filterTimeInputs[1].value, '23:59')
    await setModelValue(filterDateInputs[1], '2028-02-20')
    await setModelValue(filterTimeInputs[1], '18:30')
    await setModelValue(filterTimeInputs[0], '07:15')
    assert.equal(filterDateInputs[1].value, '2028-02-20')
    assert.equal(filterTimeInputs[1].value, '18:30')
    await click(button(root, 'Zastosuj'))
    assert.equal(loadedRanges.at(-1).dateTo, '2028-02-20')
    assert.equal(loadedRanges.at(-1).timeTo, '18:30')
    assert.equal(loadedRanges.at(-1).includeCancelled, true)

    await click(buttonByAria(root, 'Pokaż szczegóły wpisu'))
    assert.match(content(root), /Szczegóły obecności/u)
    assert.equal(button(root, 'Anuluj wpis'), null)
    assert.equal(button(root, 'Zamknij'), null)
    await click(buttonByAria(root, 'Zamknij'))

    await click(button(root, '+ Dodaj obecność'))
    const addDateInputs = findAll(root, candidate => (
      candidate.tag === 'input' && candidate.props?.type === 'date'
    )).slice(-2)
    const addTimeInputs = findAll(root, candidate => (
      candidate.tag === 'input' && candidate.props?.type === 'text'
    )).slice(-2)
    const initialAddEndTime = addTimeInputs[1].value
    await setModelValue(addDateInputs[0], '2026-01-10')
    assert.equal(addDateInputs[1].value, '2026-01-10')
    assert.equal(addTimeInputs[1].value, initialAddEndTime)
    await setModelValue(addTimeInputs[0], '08:00')
    await setModelValue(addTimeInputs[1], '16:00')
    const addTextarea = find(root, candidate => candidate.tag === 'textarea')
    await setModelValue(addTextarea, 'Opis ręcznie dodanej obecności')
    await click(button(root, 'Zapisz'))
    assert.match(content(root), /Potwierdź zapis/u)
    await click(button(root, 'Potwierdź zapis'))
    assert.equal(added.length, 1)
    assert.equal(added[0].description, 'Opis ręcznie dodanej obecności')
    assert.equal(added[0].reason, null)

    await click(buttonByAria(root, 'Edytuj godziny i opis'))
    const correctionDates = findAll(root, candidate => (
      candidate.tag === 'input' && candidate.props?.type === 'date'
    )).slice(-2)
    const correctionEndDate = correctionDates[1].value
    const correctionStartDate = correctionDates[0].value
    await setModelValue(correctionDates[0], '2026-01-09')
    assert.equal(correctionDates[1].value, correctionEndDate)
    await setModelValue(correctionDates[0], correctionStartDate)
    const correctionTextarea = findAll(root, candidate => (
      candidate.tag === 'textarea'
    )).at(-1)
    await setModelValue(correctionTextarea, 'Opis zmieniony bez korekty godzin')
    await click(button(root, 'Zapisz'))
    assert.doesNotMatch(content(root), /Powód korekty godzin/u)
    await click(button(root, 'Potwierdź i zapisz'))
    assert.equal(corrected.length, 1)
    assert.equal(corrected[0].description, 'Opis zmieniony bez korekty godzin')
    assert.equal(corrected[0].reason, null)

    store.history = [...store.history, {
      id: 'entry-stage-4-open',
      employeeId: 'employee-stage-4',
      effectiveStartedAtMillis: now - 30 * 60 * 1000,
      effectiveEndedAtMillis: null,
      durationMilliseconds: null,
      restaurantTimeZone: 'Europe/Warsaw',
      source: 'self_device',
      description: 'Otwarty opis',
      revision: 2,
      corrections: [],
      isOpen: true,
      isCancelled: false,
      isManual: false,
      correctionState: 'none'
    }]
    await nextTick()
    const editButtons = findAll(root, candidate => (
      candidate.tag === 'button' && candidate.props?.['aria-label'] === 'Edytuj godziny i opis'
    ))
    await click(editButtons.at(-1))
    assert.match(content(root), /Zakończ obecność/u)
    const openDescription = find(root, candidate => candidate.tag === 'textarea')
    await setModelValue(openDescription, 'Otwarty opis po zmianie')
    await click(button(root, 'Zapisz'))
    await click(button(root, 'Potwierdź i zapisz'))
    assert.equal(corrected.length, 2)
    assert.equal(corrected[1].entryId, 'entry-stage-4-open')
    assert.equal(corrected[1].endedAtMillis, null)
    assert.equal(corrected[1].reason, null)

    await click(buttonByAria(root, 'Anuluj wpis'))
    const cancelTextarea = findAll(root, candidate => (
      candidate.tag === 'textarea'
    )).at(-1)
    await setModelValue(cancelTextarea, 'Wpis dodano omyłkowo')
    await click(button(root, 'Potwierdź anulowanie'))
    assert.deepEqual(cancelled, [{
      entryId: 'entry-stage-4',
      expectedRevision: 0,
      reason: 'Wpis dodano omyłkowo'
    }])
  } finally {
    if (app) app.unmount()
    await vite.close()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    globalThis.Document = originalDocumentConstructor
    documentRoot = { activeElement: null }
  }
})
