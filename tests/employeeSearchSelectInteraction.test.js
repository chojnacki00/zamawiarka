import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, defineComponent, h, nextTick, ref } from 'vue'
import * as Vue from 'vue'
import { createServer } from 'vite'
import { buildEmployeeSelectOptions } from '../src/utils/employeeSelect.js'

const hostDocument = {
  activeElement: null,
  documentElement: { clientWidth: 375 },
  addEventListener () {},
  removeEventListener () {}
}

const createHostNode = (tag, text = '') => {
  const target = {
    tag,
    text,
    props: {},
    children: [],
    parent: null,
    value: '',
    focusCount: 0,
    addEventListener () {},
    removeEventListener () {},
    focus () {
      this.focusCount += 1
      hostDocument.activeElement = this
    },
    scrollIntoView () {},
    getBoundingClientRect () {
      return { left: 12, top: 80, bottom: 128, width: 351 }
    },
    contains (candidate) {
      let current = candidate
      while (current) {
        if (current === this) return true
        current = current.parent
      }
      return false
    },
    getRootNode: () => hostDocument
  }
  return target
}

const body = createHostNode('body')
const previousDocument = globalThis.document
const previousWindow = globalThis.window
globalThis.document = hostDocument
globalThis.window = {
  innerHeight: 667,
  addEventListener () {},
  removeEventListener () {}
}

const getText = node => [
  node?.text || '',
  ...(node?.children || []).map(getText)
].join('')

const findNode = (node, predicate) => {
  if (!node) return null
  if (predicate(node)) return node
  for (const child of node.children || []) {
    const found = findNode(child, predicate)
    if (found) return found
  }
  return null
}

const findNodes = (node, predicate, result = []) => {
  if (!node) return result
  if (predicate(node)) result.push(node)
  for (const child of node.children || []) findNodes(child, predicate, result)
  return result
}

const hasClass = (node, className) => String(node?.props?.class || '')
  .split(/\s+/)
  .includes(className)

const renderer = createRenderer({
  patchProp (element, key, previous, next) {
    element.props[key] = next
    if (!key.startsWith('on')) element[key] = next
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
  querySelector: selector => selector === 'body' ? body : null,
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

const trigger = async (node, eventName, event = {}) => {
  assert.ok(node, `Nie znaleziono elementu dla zdarzenia ${eventName}.`)
  const handlers = Array.isArray(node.props?.[eventName])
    ? node.props[eventName]
    : [node.props?.[eventName]]
  assert.ok(handlers.every(handler => typeof handler === 'function'))
  const payload = {
    currentTarget: node,
    target: node,
    preventDefault () {},
    stopPropagation () {},
    ...event
  }
  for (const handler of handlers) await handler(payload)
  await nextTick()
  await nextTick()
}

test('strzałka nie ustawia fokusu, wyszukiwanie nie zmienia wyboru, a wynik wybiera pracownika', async () => {
  const vite = await createServer({
    appType: 'custom',
    server: { middlewareMode: true, hmr: false }
  })
  let app = null

  try {
    const sourcePath = 'src/components/common/EmployeeSearchSelect.vue'
    const source = fs.readFileSync(sourcePath, 'utf8')
    const module = await vite.ssrLoadModule(`/${sourcePath}`)
    const EmployeeSearchSelect = {
      ...module.default,
      render: compileClientRender(
        source,
        'EmployeeSearchSelect.vue',
        'employee-search-select-interaction'
      ),
      ssrRender: undefined
    }
    const selected = ref('employee-nowak')
    const employees = Array.from({ length: 25 }, (_, index) => ({
      id: `employee-${index}`,
      imie: `Imię ${index}`,
      nazwisko: `Nazwisko ${String(index).padStart(2, '0')}`
    }))
    employees.push(
      { id: 'employee-nowak', imie: 'Anna', nazwisko: 'Nowak' },
      { id: 'employee-zolc', imie: 'Łukasz', nazwisko: 'Żółć' }
    )
    const options = [{
      value: '',
      label: 'Wszyscy',
      searchTerms: ['wszyscy']
    }, ...buildEmployeeSelectOptions(employees)]
    const Root = defineComponent({
      setup () {
        return () => h(EmployeeSearchSelect, {
          modelValue: selected.value,
          'onUpdate:modelValue': value => { selected.value = value },
          ariaLabel: 'Filtr pracownika',
          options,
          placeholder: 'Wszyscy'
        })
      }
    })
    const root = createHostNode('#root')
    app = renderer.createApp(Root)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await nextTick()

    const input = findNode(root, node => hasClass(node, 'employee-search-select-input'))
    const toggle = findNode(root, node => hasClass(node, 'employee-search-select-toggle'))
    assert.equal(input.value, 'Nowak Anna')

    await trigger(toggle, 'onPointerdown')
    await trigger(toggle, 'onClick')
    assert.equal(input.focusCount, 0)
    assert.equal(
      findNodes(body, node => hasClass(node, 'employee-search-select-option')).length,
      options.length
    )

    await trigger(toggle, 'onClick')
    await trigger(input, 'onFocus')
    await trigger(input, 'onInput', { target: { value: 'zolc lukasz' } })
    assert.equal(selected.value, 'employee-nowak')
    let resultOptions = findNodes(
      body,
      node => hasClass(node, 'employee-search-select-option')
    )
    assert.equal(resultOptions.length, 1)
    assert.match(getText(resultOptions[0]), /^Żółć Łukasz/)

    await trigger(input, 'onKeydown', { key: 'Escape' })
    assert.equal(selected.value, 'employee-nowak')
    assert.equal(input.value, 'Nowak Anna')

    await trigger(input, 'onFocus')
    await trigger(input, 'onInput', { target: { value: 'zolc' } })
    resultOptions = findNodes(
      body,
      node => hasClass(node, 'employee-search-select-option')
    )
    await trigger(resultOptions[0], 'onClick')
    assert.equal(selected.value, 'employee-zolc')
    assert.equal(input.value, 'Żółć Łukasz')

    await trigger(input, 'onFocus')
    await trigger(input, 'onInput', { target: { value: 'nieistniejacy' } })
    assert.match(getText(body), /Brak pasujących pracowników/)
  } finally {
    app?.unmount()
    await vite.close()
    body.children = []
    globalThis.document = previousDocument
    globalThis.window = previousWindow
  }
})
