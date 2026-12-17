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
import { deleteApp, getApps } from 'firebase/app'

const createHostNode = (tag, text = '') => ({
  tag,
  text,
  props: {},
  children: [],
  parent: null,
  focus () {}
})
const renderer = createRenderer({
  patchProp (element, key, previous, next) {
    element.props[key] = next
  },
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
  createElement: tag => createHostNode(tag),
  createText: text => createHostNode('#text', text),
  createComment: text => createHostNode('#comment', text),
  setText (node, text) {
    node.text = text
  },
  setElementText (node, text) {
    node.text = text
    node.children = []
  },
  parentNode: node => node.parent,
  nextSibling (node) {
    const siblings = node.parent?.children || []
    return siblings[siblings.indexOf(node) + 1] || null
  },
  setScopeId () {},
  cloneNode: node => ({ ...node, children: [...node.children] }),
  insertStaticContent (content, parent, anchor) {
    const node = createHostNode('#static', content)
    const index = anchor ? parent.children.indexOf(anchor) : -1
    if (index >= 0) parent.children.splice(index, 0, node)
    else parent.children.push(node)
    return [node, node]
  }
})
const findNode = (node, predicate) => {
  if (!node) return null
  if (predicate(node)) return node
  for (const child of node.children || []) {
    const found = findNode(child, predicate)
    if (found) return found
  }
  return null
}

const compileClientRender = (source, filename, id) => {
  const { descriptor } = parse(source, { filename })
  const bindings = descriptor.script || descriptor.scriptSetup
    ? compileScript(descriptor, { id }).bindings
    : {}
  const compiled = compile(descriptor.template.content, {
    mode: 'function',
    prefixIdentifiers: true,
    bindingMetadata: bindings
  })
  return new Function('Vue', compiled.code)(Vue)
}

const click = async button => {
  assert.ok(button, 'Nie znaleziono przycisku klawiatury PIN.')
  assert.equal(typeof button.props?.onClick, 'function')
  await button.props.onClick({ currentTarget: button, target: button })
  await nextTick()
}

test('przycisk 0 wpisuje zero na początku i w środku PIN-u', async () => {
  const previousWindow = globalThis.window
  globalThis.window = {
    addEventListener () {},
    removeEventListener () {}
  }
  const vite = await createServer({
    appType: 'custom',
    server: { middlewareMode: true }
  })
  let app = null
  try {
    const gearModule = await vite.ssrLoadModule(
      '/src/components/common/SettingsGearIcon.vue'
    )
    gearModule.default.render = compileClientRender(
      fs.readFileSync('src/components/common/SettingsGearIcon.vue', 'utf8'),
      'SettingsGearIcon.vue',
      'settings-gear-pin-keypad-test'
    )
    gearModule.default.ssrRender = undefined

    const viewModule = await vite.ssrLoadModule(
      '/src/views/LocalPinLockView.vue'
    )
    const { useAccountSessionStore } = await vite.ssrLoadModule(
      '/src/stores/accountSessionStore.js'
    )
    const component = {
      ...viewModule.default,
      render: compileClientRender(
        fs.readFileSync('src/views/LocalPinLockView.vue', 'utf8'),
        'LocalPinLockView.vue',
        'local-pin-keypad-test'
      ),
      ssrRender: undefined
    }
    const pinia = createPinia()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [
        { path: '/', component: { render: () => null } },
        { path: '/pin', component: { render: () => null } }
      ]
    })
    await router.push('/pin')
    await router.isReady()

    const submittedPins = []
    const sessionStore = useAccountSessionStore(pinia)
    sessionStore.unlockWithLocalPin = async pin => {
      submittedPins.push(pin)
      return { ok: false }
    }

    const root = createHostNode('#root')
    app = renderer.createApp(component)
    app.use(pinia)
    app.use(router)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await nextTick()

    const digitButton = digit => findNode(root, node => (
      node.tag === 'button' && node.props?.['aria-label'] === `Cyfra ${digit}`
    ))
    const submitButton = () => findNode(root, node => (
      node.tag === 'button' &&
      node.props?.['aria-label'] === 'Odblokuj aplikację'
    ))

    for (const digit of [0, 3, 0, 2]) await click(digitButton(digit))
    assert.equal(submitButton().props.disabled, false)
    await click(submitButton())
    assert.equal(submittedPins[0], '0302')

    for (const digit of [2, 3, 0, 4]) await click(digitButton(digit))
    assert.equal(submitButton().props.disabled, false)
    await click(submitButton())
    assert.equal(submittedPins[1], '2304')
  } finally {
    app?.unmount()
    await vite.close()
    await Promise.all(getApps().map(firebaseApp => deleteApp(firebaseApp)))
    globalThis.window = previousWindow
  }
})
