import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, nextTick } from 'vue'
import * as Vue from 'vue'
import { createServer } from 'vite'

const createHostNode = (tag, text = '') => ({
  tag,
  text,
  props: {},
  children: [],
  parent: null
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
  createElement: tag => createHostNode(tag),
  createText: text => createHostNode('#text', text),
  createComment: text => createHostNode('#comment', text),
  setText (node, text) { node.text = text },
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

const text = node => [
  node?.text || '',
  ...(node?.children || []).map(text)
].join('')

const find = (node, predicate) => {
  if (!node) return null
  if (predicate(node)) return node
  for (const child of node.children || []) {
    const match = find(child, predicate)
    if (match) return match
  }
  return null
}

const button = (root, label) => find(root, node => (
  node.tag === 'button' && text(node).includes(label)
))

const click = async node => {
  assert.ok(node)
  assert.equal(typeof node.props?.onClick, 'function')
  await node.props.onClick({})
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

const setBrowserEnvironment = navigatorValue => {
  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: navigatorValue
  })
  Object.defineProperty(globalThis, 'matchMedia', {
    configurable: true,
    value: () => ({ matches: false })
  })
}

test('mobilna aktywacja rozwija instrukcję i kopiuje link, a standalone jej nie pokazuje', async () => {
  const navigatorDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'navigator')
  const matchMediaDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'matchMedia')
  const copied = []
  const vite = await createServer({
    appType: 'custom',
    server: { middlewareMode: true, hmr: false }
  })
  let mobileApp = null
  let standaloneApp = null

  try {
    const file = 'src/components/EmployeeActivationInstallGuide.vue'
    const module = await vite.ssrLoadModule(`/${file}`)
    const component = {
      ...module.default,
      render: compileClientRender(
        fs.readFileSync(file, 'utf8'),
        'EmployeeActivationInstallGuide.vue',
        'employee-activation-install-guide-interaction'
      ),
      ssrRender: undefined
    }
    const invitationLink = 'https://app.example/aktywacja?t=token-testowy'

    setBrowserEnvironment({
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      maxTouchPoints: 5,
      clipboard: { writeText: async value => copied.push(value) }
    })
    const mobileRoot = createHostNode('#root')
    mobileApp = renderer.createApp(component, { invitationLink })
    mobileApp.provide(Vue.ssrContextKey, { modules: new Set() })
    mobileApp.mount(mobileRoot)
    await nextTick()

    assert.match(text(mobileRoot), /Chcesz korzystać z aplikacji z ikonki na telefonie/)
    assert.match(text(mobileRoot), /Skopiuj link zaproszenia/)
    assert.match(text(mobileRoot), /Dodaj do ekranu głównego/)
    assert.match(text(mobileRoot), /Uruchom ikonkę/)
    assert.match(text(mobileRoot), /Użyj linku zaproszenia i wklej ten sam link/)
    assert.match(text(mobileRoot), /Dokończ aktywację/)
    assert.match(text(mobileRoot), /masz już konto, przejdziesz do logowania hasłem/)
    assert.doesNotMatch(text(mobileRoot), /ekranu początkowego/)
    assert.doesNotMatch(text(mobileRoot), /iPhone — Safari/)
    await click(button(mobileRoot, 'Skopiuj link zaproszenia'))
    assert.deepEqual(copied, [invitationLink])
    assert.match(text(mobileRoot), /Link skopiowany/)
    await click(button(mobileRoot, 'Jak dodać do ekranu głównego?'))
    assert.match(text(mobileRoot), /iPhone — Safari/)
    assert.match(text(mobileRoot), /Android — Chrome/)

    setBrowserEnvironment({
      standalone: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',
      maxTouchPoints: 5,
      clipboard: { writeText: async value => copied.push(value) }
    })
    const standaloneRoot = createHostNode('#root')
    standaloneApp = renderer.createApp(component, { invitationLink })
    standaloneApp.provide(Vue.ssrContextKey, { modules: new Set() })
    standaloneApp.mount(standaloneRoot)
    await nextTick()
    assert.doesNotMatch(text(standaloneRoot), /Chcesz korzystać z aplikacji z ikonki/)
  } finally {
    mobileApp?.unmount()
    standaloneApp?.unmount()
    await vite.close()
    if (navigatorDescriptor) {
      Object.defineProperty(globalThis, 'navigator', navigatorDescriptor)
    } else {
      delete globalThis.navigator
    }
    if (matchMediaDescriptor) {
      Object.defineProperty(globalThis, 'matchMedia', matchMediaDescriptor)
    } else {
      delete globalThis.matchMedia
    }
  }
})
