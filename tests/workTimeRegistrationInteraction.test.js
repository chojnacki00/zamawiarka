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
let documentBody = null

const node = (tag, text = '') => ({
  tag,
  text,
  props: {},
  children: [],
  parent: null,
  value: '',
  addEventListener () {},
  removeEventListener () {},
  contains (target) { return target === this },
  focus () { documentRoot.activeElement = this },
  getBoundingClientRect () {
    return { top: 100, bottom: 148, left: 20, right: 300, width: 280, height: 48 }
  },
  getRootNode () { return documentRoot },
  scrollIntoView () {}
})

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
  setElementText (target, text) { target.text = text; target.children = [] },
  parentNode: target => target.parent,
  nextSibling (target) {
    const siblings = target.parent?.children || []
    return siblings[siblings.indexOf(target) + 1] || null
  },
  querySelector: selector => selector === 'body' ? documentBody : null,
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
  await new Promise(resolve => setImmediate(resolve))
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

test('Start/Stop obsługuje potwierdzenia, opis, licznik, błąd i uprawnienia widoku', async () => {
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const originalDocumentConstructor = globalThis.Document
  const listeners = new Map()
  class MockDocument { constructor () { this.activeElement = null } }
  documentRoot = new MockDocument()
  documentBody = node('body')
  globalThis.Document = MockDocument
  globalThis.window = {
    innerHeight: 800,
    addEventListener () {},
    removeEventListener () {},
    setInterval,
    clearInterval
  }
  globalThis.document = {
    body: documentBody,
    documentElement: { clientWidth: 375, clientHeight: 800 },
    visibilityState: 'visible',
    addEventListener: (name, handler) => listeners.set(name, handler),
    removeEventListener: name => listeners.delete(name)
  }

  const vite = await createServer({ appType: 'custom', server: { middlewareMode: true } })
  let app = null

  try {
    const viewPath = 'src/views/CzasPracyRejestracjaView.vue'
    const confirmationPath = 'src/components/common/AppConfirmationDialog.vue'
    const selectPath = 'src/components/common/EmployeeSearchSelect.vue'
    const dateTimePath = 'src/components/workTime/WorkTimeDateTimeRow.vue'
    const entryEditorPath = 'src/components/workTime/WorkTimeEntryEditor.vue'
    const actionBadgePath = 'src/components/workTime/WorkTimeActionBadge.vue'
    const scannerPath = 'src/components/workTime/WorkTimeQrScanner.vue'
    const [viewModule, confirmationModule, selectModule, dateTimeModule, entryEditorModule, actionBadgeModule, scannerModule] = await Promise.all([
      vite.ssrLoadModule(`/${viewPath}`),
      vite.ssrLoadModule(`/${confirmationPath}`),
      vite.ssrLoadModule(`/${selectPath}`),
      vite.ssrLoadModule(`/${dateTimePath}`),
      vite.ssrLoadModule(`/${entryEditorPath}`),
      vite.ssrLoadModule(`/${actionBadgePath}`),
      vite.ssrLoadModule(`/${scannerPath}`)
    ])
    confirmationModule.default.render = compileClientRender(
      fs.readFileSync(confirmationPath, 'utf8'),
      'AppConfirmationDialog.vue',
      'work-time-registration-confirmation'
    )
    confirmationModule.default.ssrRender = undefined
    selectModule.default.render = compileClientRender(
      fs.readFileSync(selectPath, 'utf8'),
      'EmployeeSearchSelect.vue',
      'work-time-registration-select'
    )
    selectModule.default.ssrRender = undefined
    dateTimeModule.default.render = compileClientRender(
      fs.readFileSync(dateTimePath, 'utf8'),
      'WorkTimeDateTimeRow.vue',
      'work-time-registration-date-time'
    )
    dateTimeModule.default.ssrRender = undefined
    entryEditorModule.default.render = compileClientRender(
      fs.readFileSync(entryEditorPath, 'utf8'),
      'WorkTimeEntryEditor.vue',
      'work-time-registration-entry-editor'
    )
    entryEditorModule.default.ssrRender = undefined
    actionBadgeModule.default.render = compileClientRender(
      fs.readFileSync(actionBadgePath, 'utf8'),
      'WorkTimeActionBadge.vue',
      'work-time-registration-action-badge'
    )
    actionBadgeModule.default.ssrRender = undefined
    scannerModule.default.render = compileClientRender(
      fs.readFileSync(scannerPath, 'utf8'),
      'WorkTimeQrScanner.vue',
      'work-time-registration-scanner'
    )
    scannerModule.default.ssrRender = undefined
    const component = {
      ...viewModule.default,
      render: compileClientRender(
        fs.readFileSync(viewPath, 'utf8'),
        'CzasPracyRejestracjaView.vue',
        'work-time-registration-interaction'
      ),
      ssrRender: undefined
    }
    const { useAccountSessionStore } = await vite.ssrLoadModule('/src/stores/accountSessionStore.js')
    const { useWorkTimeStore } = await vite.ssrLoadModule('/src/stores/workTimeStore.js')
    const pinia = createPinia()
    const accountStore = useAccountSessionStore(pinia)
    accountStore.authUser = { uid: 'employee-start-stop', emailVerified: true }
    accountStore.currentRestaurantId = 'restaurant-start-stop'
    accountStore.currentMembership = {
      id: 'employee-start-stop',
      authUid: 'employee-start-stop',
      restaurantId: 'restaurant-start-stop',
      employeeId: 'employee-start-stop',
      role: 'employee',
      status: 'active',
      permissionProfileId: 'profile-start-stop'
    }
    accountStore.currentEmployee = {
      id: 'employee-start-stop',
      imie: 'Anna',
      nazwisko: 'Testowa',
      aktywny: true
    }
    accountStore.permissions = {
      can_use_work_time: true,
      can_register_work_time_without_qr: true
    }
    accountStore.currentDeviceSession = { status: 'active' }
    accountStore.localPinConfigured = true
    accountStore.isPinLocked = false
    accountStore.isMembershipContextReady = true

    const store = useWorkTimeStore(pinia)
    store.teamEmployees = [{ id: 'employee-start-stop', imie: 'Anna', nazwisko: 'Testowa', aktywny: true }]
    store.restaurantTimeZone = 'Europe/Warsaw'
    store.stateCalculatedAtMillis = Date.now()
    store.stateReceivedAtMillis = Date.now()
    store.loadTeamEmployees = async () => store.teamEmployees
    store.refreshState = async () => null
    const starts = []
    let ends = 0
    store.start = async description => {
      starts.push(description)
      const startedAtMillis = Date.now() - 65_000
      store.openEntry = {
        id: 'open-start-stop',
        effectiveStartedAtMillis: startedAtMillis,
        startedAtMillis,
        description,
        revision: 0
      }
      store.stateCalculatedAtMillis = Date.now()
      store.stateReceivedAtMillis = Date.now()
    }
    store.end = async () => { ends += 1; store.openEntry = null }

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/czas-pracy', component: { render: () => null } },
        { path: '/czas-pracy/rejestracja', component: { render: () => null } }
      ]
    })
    await router.push('/czas-pracy/rejestracja')
    await router.isReady()
    const root = node('#root')
    app = renderer.createApp(component)
    app.use(pinia)
    app.use(router)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await nextTick()

    assert.ok(button(root, 'START'))
    assert.equal(find(root, candidate => content(candidate).trim() === 'Pracownik'), null)
    assert.equal(buttonByAria(root, 'Edytuj godzinę wejścia i opis'), null)

    await click(button(root, 'START'))
    assert.ok(find(root, candidate => (
      String(candidate.props?.class || '').includes('work-time-confirm-action') &&
      content(candidate).trim() === 'START'
    )))
    await click(button(root, 'Anuluj'))
    assert.equal(starts.length, 0)
    assert.ok(button(root, 'START'))

    await click(button(root, 'START'))
    const description = find(root, candidate => candidate.tag === 'textarea')
    await setModelValue(description, 'Zmiana poranna')
    await click(button(root, 'Rozpocznij pracę'))
    assert.deepEqual(starts, ['Zmiana poranna'])
    assert.ok(button(root, 'STOP'))
    assert.match(content(root), /Praca trwa od:/u)
    assert.match(content(root), /0 godz\. 01 min/u)

    await click(button(root, 'STOP'))
    assert.ok(find(root, candidate => (
      String(candidate.props?.class || '').includes('work-time-confirm-action') &&
      content(candidate).trim() === 'STOP'
    )))
    await click(button(root, 'Anuluj'))
    assert.equal(ends, 0)
    assert.ok(button(root, 'STOP'))

    await click(button(root, 'STOP'))
    await click(button(root, 'Zakończ pracę'))
    assert.equal(ends, 1)
    assert.ok(button(root, 'START'))
    assert.doesNotMatch(content(root), /Praca trwa od:/u)

    store.start = async () => {
      store.errorMessage = 'Nie udało się zapisać rozpoczęcia.'
      throw new Error(store.errorMessage)
    }
    await click(button(root, 'START'))
    await click(button(root, 'Rozpocznij pracę'))
    assert.equal(button(root, 'STOP'), null)
    assert.equal(store.openEntry, null)
    assert.match(content(root), /Nie udało się zapisać rozpoczęcia/u)

    accountStore.permissions = {
      can_use_work_time: true,
      can_manage_team_work_time: true,
      can_correct_work_time: true
    }
    await nextTick()
    store.teamEmployees = [{ id: 'employee-start-stop', imie: 'Anna', nazwisko: 'Testowa', aktywny: true }]
    store.openEntry = {
      id: 'open-managed',
      effectiveStartedAtMillis: Date.now() - 60_000,
      startedAtMillis: Date.now() - 60_000,
      revision: 0
    }
    store.errorMessage = ''
    const corrections = []
    store.saveCorrection = async payload => { corrections.push(payload) }
    await nextTick()
    assert.match(content(root), /Pracownik/u)
    await click(buttonByAria(root, 'Edytuj godzinę wejścia i opis'))
    assert.match(content(root), /Edytuj obecność/u)
    const editorDescription = find(root, candidate => candidate.tag === 'textarea')
    await setModelValue(editorDescription, 'Zmieniony opis')
    await click(button(root, 'Zapisz'))
    assert.match(content(root), /Potwierdź zmianę/u)
    assert.ok(button(root, 'Potwierdź i zapisz'))
    await click(button(root, 'Potwierdź i zapisz'))
    assert.equal(corrections.length, 1)
    assert.equal(corrections[0].endedAtMillis, null)
    assert.equal(corrections[0].description, 'Zmieniony opis')
    assert.doesNotMatch(content(root), /Edytuj obecność/u)

    accountStore.permissions = { can_use_work_time: true }
    store.openEntry = null
    store.errorMessage = ''
    await nextTick()
    await click(button(root, 'START'))
    assert.match(content(root), /Zeskanuj kod QR/u)
    assert.equal(starts.length, 1)
    await click(buttonByAria(root, 'Zamknij skaner'))
    assert.doesNotMatch(content(root), /Zeskanuj kod QR/u)
  } finally {
    if (app) app.unmount()
    await vite.close()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    globalThis.Document = originalDocumentConstructor
    documentRoot = { activeElement: null }
    documentBody = null
  }
})
