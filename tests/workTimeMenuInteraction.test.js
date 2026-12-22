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

const node = (tag, text = '') => ({ tag, text, props: {}, children: [], parent: null })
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
const compileClientRender = (source, filename, id) => {
  const { descriptor } = parse(source, { filename })
  const script = compileScript(descriptor, { id })
  return new Function('Vue', compile(descriptor.template.content, { mode: 'function', prefixIdentifiers: true, bindingMetadata: script.bindings }).code)(Vue)
}

test('menu Czasu pracy pokazuje osobny kafelek Aktualnie w pracy z licznikiem i właściwym dostępem', async () => {
  const originalWindow = globalThis.window
  const originalDocument = globalThis.document
  const listeners = new Map()
  globalThis.window = { setInterval, clearInterval }
  globalThis.document = { visibilityState: 'visible', addEventListener: (name, handler) => listeners.set(name, handler), removeEventListener: name => listeners.delete(name) }
  const vite = await createServer({ appType: 'custom', server: { middlewareMode: true } })
  let app = null
  try {
    const viewPath = 'src/views/CzasPracyView.vue'
    const viewModule = await vite.ssrLoadModule(`/${viewPath}`)
    const component = { ...viewModule.default, render: compileClientRender(fs.readFileSync(viewPath, 'utf8'), viewPath, 'work-time-menu'), ssrRender: undefined }
    const { useAccountSessionStore } = await vite.ssrLoadModule('/src/stores/accountSessionStore.js')
    const { useWorkTimeStore } = await vite.ssrLoadModule('/src/stores/workTimeStore.js')
    const pinia = createPinia()
    const account = useAccountSessionStore(pinia)
    account.authUser = { uid: 'menu-manager', emailVerified: true }
    account.currentRestaurantId = 'menu-restaurant'
    account.currentMembership = { id: 'menu-manager', authUid: 'menu-manager', restaurantId: 'menu-restaurant', employeeId: 'menu-manager', role: 'employee', status: 'active', permissionProfileId: 'menu-profile' }
    account.currentEmployee = { id: 'menu-manager', imie: 'Marta', nazwisko: 'Manager' }
    account.permissions = { can_use_work_time: true, can_manage_team_work_time: true }
    account.currentDeviceSession = { status: 'active' }
    account.localPinConfigured = true
    account.isPinLocked = false
    account.isMembershipContextReady = true
    const store = useWorkTimeStore(pinia)
    store.openTeamEntries = [{ entry: { id: 'one' } }, { entry: { id: 'two' } }]
    let loads = 0
    store.loadOpenTeam = async () => { loads += 1; return store.openTeamEntries }
    const router = createRouter({ history: createMemoryHistory(), routes: [
      { path: '/czas-pracy', component: { render: () => null } },
      { path: '/czas-pracy/aktualnie-w-pracy', component: { render: () => null } },
      { path: '/czas-pracy/rejestracja', component: { render: () => null } },
      { path: '/czas-pracy/historia', component: { render: () => null } },
      { path: '/', component: { render: () => null } }
    ] })
    await router.push('/czas-pracy'); await router.isReady()
    const root = node('#root')
    app = renderer.createApp(component); app.use(pinia); app.use(router); app.provide(Vue.ssrContextKey, { modules: new Set() }); app.mount(root); await nextTick()
    const tile = find(root, candidate => candidate.tag === 'button' && /Aktualnie w pracy \(2\)/u.test(content(candidate)))
    assert.ok(tile)
    assert.match(String(tile.props?.class), /ios-menu-tile/u)
    assert.equal(loads, 1)
    await tile.props.onClick(); await nextTick()
    assert.equal(router.currentRoute.value.path, '/czas-pracy/aktualnie-w-pracy')

    account.permissions = { can_use_work_time: true }
    await nextTick()
    assert.equal(find(root, candidate => candidate.tag === 'button' && /Aktualnie w pracy/u.test(content(candidate))), null)
  } finally {
    if (app) app.unmount()
    await vite.close()
    globalThis.window = originalWindow
    globalThis.document = originalDocument
  }
})
