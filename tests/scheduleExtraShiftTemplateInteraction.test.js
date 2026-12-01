import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createPinia } from 'pinia'
import { createRenderer, nextTick } from 'vue'
import * as Vue from 'vue'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createServer } from 'vite'

const HostDocument = globalThis.Document || class HostDocument {}
if (!globalThis.Document) globalThis.Document = HostDocument
const hostDocument = new HostDocument()
hostDocument.activeElement = null

const createHostNode = (type, text = '') => ({
  type,
  tag: type,
  tagName: type.toUpperCase(),
  text,
  props: {},
  children: [],
  parent: null,
  style: {},
  value: '',
  addEventListener () {},
  removeEventListener () {},
  focus () {},
  scrollIntoView () {},
  getRootNode: () => hostDocument,
  querySelector: () => null
})

const getNodeText = node => [
  node?.text || '',
  ...(node?.children || []).map(getNodeText)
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

const findButton = (root, label) => findNode(root, node => (
  node.tag === 'button' && getNodeText(node).trim() === label
))

const findTemplateCard = (root, range) => findNode(root, node => (
  node.tag === 'article' &&
  String(node.props?.class || '').includes('extra-template-card') &&
  getNodeText(node).includes(range)
))

const click = async node => {
  assert.ok(node, 'Nie znaleziono przycisku do kliknięcia.')
  assert.equal(typeof node.props?.onClick, 'function')
  await node.props.onClick({
    currentTarget: node,
    target: node,
    preventDefault () {},
    stopPropagation () {}
  })
  await nextTick()
}

const input = async (node, value) => {
  assert.ok(node, 'Nie znaleziono pola godziny zmiany dodatkowej.')
  assert.equal(typeof node.props?.onInput, 'function')
  const target = { value }
  node.props.onInput({ target })
  node.value = target.value
  await nextTick()
}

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

test('istniejąca zmiana kopiuje godziny, pozwala je edytować i zapisuje tylko zmianę dodatkową', async () => {
  const vite = await createServer({
    appType: 'custom',
    server: { middlewareMode: true, hmr: false }
  })
  let app = null

  try {
    const infoPopoverModule = await vite.ssrLoadModule('/src/components/common/InfoPopover.vue')
    infoPopoverModule.default.render = compileClientRender(
      fs.readFileSync('src/components/common/InfoPopover.vue', 'utf8'),
      'InfoPopover.vue',
      'extra-shift-info-popover'
    )
    infoPopoverModule.default.ssrRender = undefined

    const module = await vite.ssrLoadModule('/src/views/grafik/GrafikRoboczyView.vue')
    const { useScheduleDraftsStore } = await vite.ssrLoadModule('/src/stores/scheduleDraftsStore.js')
    const { useAuthorizationStore } = await vite.ssrLoadModule('/src/stores/authorizationStore.js')
    const component = {
      ...module.default,
      render: compileClientRender(
        fs.readFileSync('src/views/grafik/GrafikRoboczyView.vue', 'utf8'),
        'GrafikRoboczyView.vue',
        'extra-shift-template-interaction'
      ),
      ssrRender: undefined
    }
    const pinia = createPinia()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/grafik/grafiki/:id', component: { render: () => null } }]
    })
    await router.push('/grafik/grafiki/schedule-extra-template')
    await router.isReady()

    const scheduleStore = useScheduleDraftsStore(pinia)
    const sourceShift = {
      id: 'source-waiter-shift',
      positionId: 'waiter',
      positionNameSnapshot: 'Kelner',
      positionColorSnapshot: '#2563eb',
      from: '09:00',
      to: '17:00',
      employeeId: 'source-employee',
      employeeNameSnapshot: 'Osoba źródłowa',
      assignmentSource: 'MANUAL'
    }
    const sourceBefore = structuredClone(sourceShift)
    const additionalTemplates = Array.from({ length: 10 }, (_, index) => {
      const start = String(index).padStart(2, '0')
      const end = String(index + 1).padStart(2, '0')
      return {
        id: `additional-template-${index}`,
        positionId: 'waiter',
        positionNameSnapshot: 'Kelner',
        positionColorSnapshot: '#2563eb',
        from: `${start}:00`,
        to: `${end}:00`,
        employeeId: 'source-employee',
        employeeNameSnapshot: 'Osoba źródłowa',
        assignmentSource: 'MANUAL'
      }
    })
    additionalTemplates.push({
      id: 'evening-template',
      positionId: 'waiter',
      positionNameSnapshot: 'Kelner',
      positionColorSnapshot: '#2563eb',
      from: '18:00',
      to: '22:00',
      employeeId: 'source-employee',
      employeeNameSnapshot: 'Osoba źródłowa',
      assignmentSource: 'MANUAL'
    })
    scheduleStore.currentSchedule = {
      id: 'schedule-extra-template',
      name: 'Grafik testowy',
      dateFrom: '2026-10-01',
      dateTo: '2026-10-01',
      publicationStatus: 'unpublished',
      vacanciesCount: 0,
      assignedCount: 1,
      unfilledCount: 0,
      extraShiftsCount: 0,
      workingRevision: 2
    }
    scheduleStore.currentDays = [{
      id: '2026-10-01',
      date: '2026-10-01',
      scheduleId: 'schedule-extra-template',
      workingRevision: 1,
      workingShifts: [sourceShift, ...additionalTemplates]
    }]
    scheduleStore.planningPositions = [{ id: 'waiter', name: 'Kelner', color: '#2563eb' }]
    scheduleStore.planningEmployees = [{
      id: 'target-employee',
      displayName: 'Julia Testowa',
      aktywny: true,
      positionAssignments: [{ positionId: 'waiter', competencyStars: 3 }]
    }, {
      id: 'source-employee',
      displayName: 'Osoba źródłowa',
      aktywny: true,
      positionAssignments: [{ positionId: 'waiter', competencyStars: 4 }]
    }]
    scheduleStore.availabilityEntries = [{
      employeeId: 'target-employee',
      date: '2026-10-01',
      type: 'partial',
      timeFrom: '10:30',
      timeTo: '16:00'
    }]
    scheduleStore.fetchSchedule = async () => true
    scheduleStore.fetchScheduleDays = async () => scheduleStore.currentDays
    scheduleStore.fetchPlanningContext = async () => null
    useAuthorizationStore(pinia).hasPermission = permission => permission === 'can_manage_schedule'

    const saved = []
    let rejectSave = true
    let holdSave = false
    let resolveHeldSave = null
    scheduleStore.addExtraShift = async payload => {
      saved.push(payload)
      if (rejectSave) throw new Error('Nie udało się zapisać zmiany testowej.')
      if (holdSave) {
        return new Promise(resolve => { resolveHeldSave = resolve })
      }
      return { id: 'new-extra-shift', ...payload }
    }
    scheduleStore.updateWorkingShiftAssessments = async () => {}

    const root = createHostNode('#root')
    app = renderer.createApp(component)
    app.use(pinia)
    app.use(router)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await new Promise(resolve => setTimeout(resolve, 10))
    await nextTick()
    await nextTick()

    const quickAdd = findNode(root, node => (
      node.tag === 'button' &&
      String(node.props?.class || '').split(/\s+/).includes('quick-add') &&
      String(node.props?.['aria-label'] || '').includes('Julia Testowa')
    ))
    await click(quickAdd)
    await click(findButton(root, 'Zmiana dodatkowa'))
    assert.equal(findNodes(root, node => (
      node.tag === 'article' &&
      String(node.props?.class || '').includes('extra-template-card')
    )).length, 12)

    let sourceCard = findTemplateCard(root, '09:00–17:00')
    await click(findButton(sourceCard, 'Wybierz'))

    let fromInput = findNode(root, node => node.props?.id === 'extra-template-from')
    let toInput = findNode(root, node => node.props?.id === 'extra-template-to')
    assert.equal(fromInput.props.value, '09:00')
    assert.equal(toInput.props.value, '17:00')
    assert.ok(findNode(sourceCard, node => node.props?.id === 'extra-template-from'))
    assert.equal(findNodes(root, node => node.props?.id === 'extra-template-from').length, 1)

    await input(fromInput, '1030')
    const startClockButton = findNode(sourceCard, node => (
      node.tag === 'button' &&
      node.props?.['aria-label'] === 'Wybierz godzinę rozpoczęcia'
    ))
    await click(startClockButton)
    assert.equal(findNode(root, node => node.props?.id === 'extra-template-from').props.value, '10:30')
    await click(findButton(root, 'Anuluj'))

    let eveningCard = findTemplateCard(root, '18:00–22:00')
    await click(findButton(eveningCard, 'Wybierz'))
    assert.ok(findNode(eveningCard, node => node.props?.id === 'extra-template-from'))
    assert.equal(findNode(root, node => node.props?.id === 'extra-template-from').props.value, '18:00')
    assert.equal(findNodes(root, node => node.props?.id === 'extra-template-from').length, 1)

    sourceCard = findTemplateCard(root, '09:00–17:00')
    await click(findButton(sourceCard, 'Wybierz'))
    fromInput = findNode(root, node => node.props?.id === 'extra-template-from')
    toInput = findNode(root, node => node.props?.id === 'extra-template-to')
    assert.equal(fromInput.props.value, '09:00')
    assert.equal(toInput.props.value, '17:00')

    await click(findButton(root, 'Dodaj zmianę dodatkową'))
    assert.match(getNodeText(root), /Dyspozycja 10:30–16:00 nie obejmuje całej zmiany/)
    assert.equal(saved.length, 0)
    await click(findButton(root, 'Anuluj'))

    await input(fromInput, '1030')
    await input(toInput, '1600')
    fromInput = findNode(root, node => node.props?.id === 'extra-template-from')
    toInput = findNode(root, node => node.props?.id === 'extra-template-to')
    assert.equal(fromInput.props.value, '10:30')
    assert.equal(toInput.props.value, '16:00')

    const originalConsoleError = console.error
    console.error = () => {}
    try {
      await click(findButton(root, 'Dodaj zmianę dodatkową'))
    } finally {
      console.error = originalConsoleError
    }
    assert.equal(saved.length, 1)
    assert.match(getNodeText(root), /Nie udało się zapisać zmiany testowej/)
    assert.ok(findButton(root, 'Dodaj zmianę dodatkową'))
    assert.equal(findNode(root, node => node.props?.id === 'extra-template-from').props.value, '10:30')
    assert.deepEqual(sourceShift, sourceBefore)

    rejectSave = false
    holdSave = true
    const saveButton = findButton(root, 'Dodaj zmianę dodatkową')
    const submitEvent = {
      preventDefault () {},
      stopPropagation () {}
    }
    saveButton.props.onClick(submitEvent)
    saveButton.props.onClick(submitEvent)
    await nextTick()
    assert.equal(saved.length, 2)
    resolveHeldSave({ id: 'new-extra-shift', ...saved[1] })
    await new Promise(resolve => setTimeout(resolve, 0))
    await nextTick()
    assert.deepEqual({
      positionId: saved[1].positionId,
      from: saved[1].from,
      to: saved[1].to,
      warnings: saved[1].warnings
    }, {
      positionId: 'waiter',
      from: '10:30',
      to: '16:00',
      warnings: []
    })
    assert.deepEqual(sourceShift, sourceBefore)

    const reopenedQuickAdd = findNode(root, node => (
      node.tag === 'button' &&
      String(node.props?.class || '').split(/\s+/).includes('quick-add') &&
      String(node.props?.['aria-label'] || '').includes('Julia Testowa')
    ))
    await click(reopenedQuickAdd)
    await click(findButton(root, 'Zmiana dodatkowa'))
    await click(findButton(findTemplateCard(root, '09:00–17:00'), 'Wybierz'))
    const closeButton = findNode(root, node => (
      node.tag === 'button' && node.props?.['aria-label'] === 'Zamknij'
    ))
    await click(closeButton)
    assert.equal(saved.length, 2)
  } finally {
    app?.unmount()
    await vite.close()
  }
})
