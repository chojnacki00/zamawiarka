import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, nextTick } from 'vue'
import * as Vue from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createServer } from 'vite'

const node = (tag, text = '') => ({ tag, text, props: {}, children: [], parent: null, value: '', addEventListener () {}, removeEventListener () {}, focus () {}, contains (target) { return target === this } })
const renderer = createRenderer({
  patchProp (element, key, previous, next) { element.props[key] = next },
  insert (child, parent, anchor = null) { child.parent = parent; const index = anchor ? parent.children.indexOf(anchor) : -1; index >= 0 ? parent.children.splice(index, 0, child) : parent.children.push(child) },
  remove (child) { const index = child.parent?.children.indexOf(child) ?? -1; if (index >= 0) child.parent.children.splice(index, 1) },
  createElement: tag => node(tag), createText: text => node('#text', text), createComment: text => node('#comment', text),
  setText (target, text) { target.text = text }, setElementText (target, text) { target.text = text; target.children = [] },
  parentNode: target => target.parent, nextSibling (target) { const siblings = target.parent?.children || []; return siblings[siblings.indexOf(target) + 1] || null },
  querySelector: () => null, setScopeId () {}, cloneNode: target => ({ ...target, children: [...target.children] }),
  insertStaticContent (content, parent) { const target = node('#static', content); parent.children.push(target); return [target, target] }
})
const content = target => [target?.text || '', ...(target?.children || []).map(content)].join('')
const find = (target, predicate) => { if (!target) return null; if (predicate(target)) return target; for (const child of target.children || []) { const match = find(child, predicate); if (match) return match } return null }
const button = (target, label) => find(target, candidate => candidate.tag === 'button' && content(candidate).trim() === label)
const buttons = (target, label, result = []) => {
  if (!target) return result
  if (target.tag === 'button' && content(target).trim() === label) result.push(target)
  for (const child of target.children || []) buttons(child, label, result)
  return result
}
const click = async target => { assert.ok(target); assert.equal(typeof target.props?.onClick, 'function'); await target.props.onClick({ target }); await new Promise(resolve => setImmediate(resolve)); await nextTick() }
const setModelValue = async (target, value) => { const handler = target?.props?.['onUpdate:modelValue']; assert.ok(handler); target.value = value; Array.isArray(handler) ? handler.forEach(item => item(value)) : handler(value); await nextTick() }
const compileClientRender = (source, filename, id) => {
  const { descriptor } = parse(source, { filename })
  const script = compileScript(descriptor, { id })
  return new Function('Vue', compile(descriptor.template.content, { mode: 'function', prefixIdentifiers: true, bindingMetadata: script.bindings }).code)(Vue)
}

test('lista otwartych obecności kończy wpis teraz albo atomowo z korektą', async () => {
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const listeners = new Map()
  globalThis.window = { setInterval, clearInterval }
  globalThis.document = { visibilityState: 'visible', addEventListener: (name, handler) => listeners.set(name, handler), removeEventListener: name => listeners.delete(name) }
  const vite = await createServer({ appType: 'custom', server: { middlewareMode: true } })
  let app = null
  try {
    const viewPath = 'src/views/CzasPracyAktualnieView.vue'
    const confirmationPath = 'src/components/common/AppConfirmationDialog.vue'
    const dateTimePath = 'src/components/workTime/WorkTimeDateTimeRow.vue'
    const entryEditorPath = 'src/components/workTime/WorkTimeEntryEditor.vue'
    const [viewModule, confirmationModule, dateTimeModule, entryEditorModule] = await Promise.all([
      vite.ssrLoadModule(`/${viewPath}`), vite.ssrLoadModule(`/${confirmationPath}`), vite.ssrLoadModule(`/${dateTimePath}`), vite.ssrLoadModule(`/${entryEditorPath}`)
    ])
    confirmationModule.default.render = compileClientRender(fs.readFileSync(confirmationPath, 'utf8'), confirmationPath, 'open-team-confirmation')
    confirmationModule.default.ssrRender = undefined
    dateTimeModule.default.render = compileClientRender(fs.readFileSync(dateTimePath, 'utf8'), dateTimePath, 'open-team-date-time')
    dateTimeModule.default.ssrRender = undefined
    entryEditorModule.default.render = compileClientRender(fs.readFileSync(entryEditorPath, 'utf8'), entryEditorPath, 'open-team-entry-editor')
    entryEditorModule.default.ssrRender = undefined
    const component = { ...viewModule.default, render: compileClientRender(fs.readFileSync(viewPath, 'utf8'), viewPath, 'open-team-view'), ssrRender: undefined }
    const { useAccountSessionStore } = await vite.ssrLoadModule('/src/stores/accountSessionStore.js')
    const { useWorkTimeStore } = await vite.ssrLoadModule('/src/stores/workTimeStore.js')
    const pinia = createPinia()
    const account = useAccountSessionStore(pinia)
    account.authUser = { uid: 'manager-open-team', emailVerified: true }
    account.currentRestaurantId = 'restaurant-open-team'
    account.currentMembership = { id: 'manager-open-team', authUid: 'manager-open-team', restaurantId: 'restaurant-open-team', employeeId: 'manager-open-team', role: 'employee', status: 'active', permissionProfileId: 'manager-profile' }
    account.currentEmployee = { id: 'manager-open-team', imie: 'Marta', nazwisko: 'Manager', aktywny: true }
    account.permissions = { can_use_work_time: true, can_manage_team_work_time: true, can_correct_work_time: true }
    account.currentDeviceSession = { status: 'active' }
    account.localPinConfigured = true
    account.isPinLocked = false
    account.isMembershipContextReady = true
    const store = useWorkTimeStore(pinia)
    store.restaurantTimeZone = 'Europe/Warsaw'
    store.openTeamCalculatedAtMillis = Date.now()
    store.openTeamReceivedAtMillis = Date.now()
    store.openTeamLoadedContextKey = 'loaded'
    store.openTeamEntries = [{
      employee: { id: 'employee-open', imie: 'Anna', nazwisko: 'Żuraw', aktywny: true, archived: false },
      entry: { id: 'entry-open', revision: 3, startedAtMillis: Date.now() - 3_600_000, effectiveStartedAtMillis: Date.now() - 3_600_000, description: 'Zmiana' }
    }]
    store.loadOpenTeam = async () => store.openTeamEntries
    const ended = []
    store.endOpenTeamEntry = async payload => { ended.push(payload); store.openTeamEntries = [] }
    const corrected = []
    store.saveOpenTeamCorrection = async payload => { corrected.push(payload) }
    const router = createRouter({ history: createMemoryHistory(), routes: [{ path: '/czas-pracy', component: { render: () => null } }, { path: '/czas-pracy/rejestracja', component: { render: () => null } }, { path: '/czas-pracy/aktualnie-w-pracy', component: { render: () => null } }] })
    await router.push('/czas-pracy/aktualnie-w-pracy'); await router.isReady()
    const root = node('#root')
    app = renderer.createApp(component); app.use(pinia); app.use(router); app.provide(Vue.ssrContextKey, { modules: new Set() }); app.mount(root); await nextTick()

    assert.match(content(root), /Żuraw Anna/u)
    assert.match(content(root), /Czas obecności/u)
    await click(button(root, 'Pokaż akcje'))
    await click(button(root, 'Zakończ obecność'))
    await click(button(root, 'Anuluj'))
    assert.equal(ended.length, 0)
    await click(button(root, 'Zakończ obecność'))
    await click(buttons(root, 'Zakończ obecność').at(-1))
    assert.equal(ended.length, 1)
    assert.deepEqual(ended[0], { employeeId: 'employee-open', entryId: 'entry-open', expectedRevision: 3 })

    store.$patch({ openTeamEntries: [{ employee: { id: 'employee-open', imie: 'Anna', nazwisko: 'Żuraw', aktywny: true }, entry: { id: 'entry-open-2', revision: 1, startedAtMillis: Date.now() - 3_600_000, effectiveStartedAtMillis: Date.now() - 3_600_000 } }] })
    await nextTick()
    assert.match(content(root), /Żuraw Anna/u)
    await click(button(root, 'Pokaż akcje'))
    await click(button(root, 'Edytuj obecność'))
    const textareas = []
    const collect = target => { if (target.tag === 'textarea') textareas.push(target); (target.children || []).forEach(collect) }
    collect(root)
    await setModelValue(textareas.at(0), 'Zmieniony opis')
    await click(button(root, 'Zapisz'))
    await click(button(root, 'Potwierdź i zapisz'))
    assert.equal(corrected.length, 1)
    assert.equal(corrected[0].employeeId, 'employee-open')
    assert.equal(corrected[0].expectedRevision, 1)
    assert.equal(corrected[0].reason, null)
    assert.equal(corrected[0].description, 'Zmieniony opis')
    assert.equal(corrected[0].endedAtMillis, null)
  } finally {
    if (app) app.unmount()
    await vite.close()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
  }
})
