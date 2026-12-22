import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, nextTick } from 'vue'
import * as Vue from 'vue'
import { createServer } from 'vite'

const node = (tag, text = '') => ({ tag, text, props: {}, children: [], parent: null, value: '', addEventListener () {}, removeEventListener () {} })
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
const findAll = (target, predicate, result = []) => { if (!target) return result; if (predicate(target)) result.push(target); for (const child of target.children || []) findAll(child, predicate, result); return result }
const button = (target, label) => find(target, candidate => candidate.tag === 'button' && content(candidate).trim() === label)
const click = async target => { assert.ok(target); assert.equal(typeof target.props?.onClick, 'function'); await target.props.onClick({ target }); await nextTick() }
const setModelValue = async (target, value) => { const handler = target?.props?.['onUpdate:modelValue']; assert.ok(handler); target.value = value; Array.isArray(handler) ? handler.forEach(item => item(value)) : handler(value); await nextTick() }
const compileClientRender = (source, filename, id) => {
  const { descriptor } = parse(source, { filename })
  const script = compileScript(descriptor, { id })
  return new Function('Vue', compile(descriptor.template.content, { mode: 'function', prefixIdentifiers: true, bindingMetadata: script.bindings }).code)(Vue)
}

test('wspólny edytor zachowuje otwarty wpis, kończy go świadomie i obsługuje wpis zamknięty', async () => {
  const vite = await createServer({ appType: 'custom', server: { middlewareMode: true } })
  const mountedApps = []
  try {
    const editorPath = 'src/components/workTime/WorkTimeEntryEditor.vue'
    const dateTimePath = 'src/components/workTime/WorkTimeDateTimeRow.vue'
    const [editorModule, dateTimeModule] = await Promise.all([
      vite.ssrLoadModule(`/${editorPath}`),
      vite.ssrLoadModule(`/${dateTimePath}`)
    ])
    dateTimeModule.default.render = compileClientRender(fs.readFileSync(dateTimePath, 'utf8'), dateTimePath, 'entry-editor-date-time')
    dateTimeModule.default.ssrRender = undefined
    const component = { ...editorModule.default, render: compileClientRender(fs.readFileSync(editorPath, 'utf8'), editorPath, 'entry-editor'), ssrRender: undefined }
    const mount = props => {
      const root = node('#root')
      const app = renderer.createApp(component, props)
      app.provide(Vue.ssrContextKey, { modules: new Set() })
      app.mount(root)
      mountedApps.push(app)
      return root
    }

    const now = Date.UTC(2026, 11, 18, 12, 30, 45)
    const started = Date.UTC(2026, 11, 18, 8, 15, 37)
    const descriptionSaves = []
    const descriptionRoot = mount({
      entry: { id: 'open-description', revision: 1, effectiveStartedAtMillis: started, effectiveEndedAtMillis: null, description: 'Przed' },
      employeeName: 'Testowa Anna', timeZone: 'Europe/Warsaw', serverNowMillis: now,
      onSave: payload => descriptionSaves.push(payload)
    })
    assert.equal(find(descriptionRoot, item => item.tag === 'input' && item.props?.type === 'checkbox')?.props?.checked, false)
    assert.equal(findAll(descriptionRoot, item => item.tag === 'input' && item.props?.type === 'date').length, 1)
    await setModelValue(find(descriptionRoot, item => item.tag === 'textarea'), 'Po zmianie')
    await click(button(descriptionRoot, 'Zapisz'))
    await click(button(descriptionRoot, 'Potwierdź i zapisz'))
    assert.equal(descriptionSaves.length, 1)
    assert.equal(descriptionSaves[0].startedAtMillis, started)
    assert.equal(descriptionSaves[0].endedAtMillis, null)
    assert.equal(descriptionSaves[0].reason, null)

    const endingSaves = []
    const endingRoot = mount({
      entry: { id: 'open-ending', revision: 2, effectiveStartedAtMillis: started, effectiveEndedAtMillis: null },
      employeeName: 'Testowa Anna', timeZone: 'Europe/Warsaw', serverNowMillis: now,
      onSave: payload => endingSaves.push(payload)
    })
    const toggle = find(endingRoot, item => item.tag === 'input' && item.props?.type === 'checkbox')
    await toggle.props.onChange({ target: { checked: true } })
    await nextTick()
    assert.equal(findAll(endingRoot, item => item.tag === 'input' && item.props?.type === 'date').length, 2)
    const timeInputs = findAll(endingRoot, item => item.tag === 'input' && item.props?.type === 'text')
    const validEndTime = timeInputs.at(-1).value
    await setModelValue(timeInputs.at(-1), '23:59')
    await setModelValue(findAll(endingRoot, item => item.tag === 'textarea').at(-1), 'Uzupełnienie zakończenia')
    await click(button(endingRoot, 'Zapisz i zakończ'))
    assert.match(content(endingRoot), /Godzina wyjścia nie może być z przyszłości/u)
    assert.equal(endingSaves.length, 0)
    await setModelValue(timeInputs.at(-1), validEndTime)
    await click(button(endingRoot, 'Zapisz i zakończ'))
    await click(button(endingRoot, 'Potwierdź, zapisz i zakończ'))
    assert.equal(endingSaves.length, 1)
    assert.ok(endingSaves[0].endedAtMillis > endingSaves[0].startedAtMillis)
    assert.ok(endingSaves[0].endedAtMillis <= now)

    const clearedSaves = []
    const clearedRoot = mount({
      entry: { id: 'open-cleared', revision: 3, effectiveStartedAtMillis: started, effectiveEndedAtMillis: null, description: 'Przed' },
      employeeName: 'Testowa Anna', timeZone: 'Europe/Warsaw', serverNowMillis: now,
      onSave: payload => clearedSaves.push(payload)
    })
    const clearedToggle = find(clearedRoot, item => item.tag === 'input' && item.props?.type === 'checkbox')
    await clearedToggle.props.onChange({ target: { checked: true } }); await nextTick()
    await clearedToggle.props.onChange({ target: { checked: false } }); await nextTick()
    await setModelValue(find(clearedRoot, item => item.tag === 'textarea'), 'Tylko opis')
    await click(button(clearedRoot, 'Zapisz')); await click(button(clearedRoot, 'Potwierdź i zapisz'))
    assert.equal(clearedSaves[0].endedAtMillis, null)

    const closedEnd = Date.UTC(2026, 11, 18, 10, 45, 28)
    const closedSaves = []
    const closedRoot = mount({
      entry: { id: 'closed', revision: 4, effectiveStartedAtMillis: started, effectiveEndedAtMillis: closedEnd, description: 'Przed' },
      employeeName: 'Testowa Anna', timeZone: 'Europe/Warsaw', serverNowMillis: now,
      onSave: payload => closedSaves.push(payload)
    })
    assert.equal(find(closedRoot, item => item.tag === 'input' && item.props?.type === 'checkbox'), null)
    assert.equal(findAll(closedRoot, item => item.tag === 'input' && item.props?.type === 'date').length, 2)
    await setModelValue(find(closedRoot, item => item.tag === 'textarea'), 'Opis zamkniętego wpisu')
    await click(button(closedRoot, 'Zapisz')); await click(button(closedRoot, 'Potwierdź i zapisz'))
    assert.equal(closedSaves[0].startedAtMillis, started)
    assert.equal(closedSaves[0].endedAtMillis, closedEnd)
    assert.equal(closedSaves[0].reason, null)
  } finally {
    for (const app of mountedApps) app.unmount()
    await vite.close()
  }
})
