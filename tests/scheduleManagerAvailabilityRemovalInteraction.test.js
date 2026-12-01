import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, h, nextTick, reactive } from 'vue'
import * as Vue from 'vue'
import { createServer } from 'vite'

const node = (tag, text = '') => ({
  tag,
  text,
  props: {},
  children: [],
  parent: null,
  focus () {}
})

const teleportRoot = node('#teleport-root')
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
  querySelector: () => teleportRoot,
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

const button = (target, label) => find(target, candidate => (
  candidate.tag === 'button' && content(candidate).trim() === label
))

const click = async target => {
  assert.ok(target, 'Oczekiwany przycisk nie został wyrenderowany.')
  assert.equal(typeof target.props?.onClick, 'function')
  await target.props.onClick({ target })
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

test('akcja zaznaczonych dni potwierdza usunięcie, obsługuje anulowanie i blokuje pustą operację', async () => {
  const vite = await createServer({
    appType: 'custom',
    server: { middlewareMode: true }
  })
  let app = null

  try {
    const confirmationPath =
      'src/components/common/AppConfirmationDialog.vue'
    const confirmationModule = await vite.ssrLoadModule(
      `/${confirmationPath}`
    )
    confirmationModule.default.render = compileClientRender(
      fs.readFileSync(confirmationPath, 'utf8'),
      'AppConfirmationDialog.vue',
      'manager-availability-removal-confirmation'
    )
    confirmationModule.default.ssrRender = undefined

    const actionPath =
      'src/components/schedule/ScheduleManagerAvailabilityRemovalAction.vue'
    const actionModule = await vite.ssrLoadModule(`/${actionPath}`)
    const Action = {
      ...actionModule.default,
      render: compileClientRender(
        fs.readFileSync(actionPath, 'utf8'),
        'ScheduleManagerAvailabilityRemovalAction.vue',
        'manager-availability-removal-action'
      ),
      ssrRender: undefined
    }

    const state = reactive({
      entriesCount: 2,
      pending: false,
      error: '',
      openCalls: 0,
      cancelCalls: 0,
      confirmCalls: 0
    })
    const Harness = {
      setup: () => () => h(Action, {
        employeeName: 'Anna Testowa',
        entriesCount: state.entriesCount,
        pending: state.pending,
        error: state.error,
        onOpen: () => { state.openCalls += 1 },
        onCancel: () => { state.cancelCalls += 1 },
        onConfirm: () => { state.confirmCalls += 1 }
      })
    }

    const root = node('#root')
    app = renderer.createApp(Harness)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await nextTick()

    await click(button(root, 'Usuń dyspozycje managera (2)'))
    assert.equal(state.openCalls, 1)
    assert.match(content(teleportRoot), /Anna Testowa/)
    assert.match(content(teleportRoot), /2 wpisy managera/)
    assert.match(content(teleportRoot), /Własne dyspozycje pracownika pozostaną zachowane/)

    await click(button(teleportRoot, 'Anuluj'))
    assert.equal(state.cancelCalls, 1)
    assert.equal(button(teleportRoot, 'Anuluj'), null)

    await click(button(root, 'Usuń dyspozycje managera (2)'))
    await click(button(teleportRoot, 'Usuń dyspozycje managera'))
    assert.equal(state.confirmCalls, 1)

    state.error = 'Kontrolowany błąd zapisu'
    await nextTick()
    assert.match(content(teleportRoot), /Kontrolowany błąd zapisu/)

    state.entriesCount = 0
    state.error = ''
    await nextTick()
    assert.equal(button(teleportRoot, 'Anuluj'), null)
    const disabledButton = button(root, 'Usuń dyspozycje managera (0)')
    assert.equal(disabledButton?.props?.disabled, true)
    assert.match(content(root), /nie ma dyspozycji managera do usunięcia/)
  } finally {
    app?.unmount()
    teleportRoot.children = []
    await vite.close()
  }
})
