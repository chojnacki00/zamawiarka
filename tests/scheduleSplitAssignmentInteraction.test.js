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

const click = async node => {
  assert.ok(node, 'Nie znaleziono elementu do kliknięcia.')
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
  assert.ok(node, 'Nie znaleziono pola godziny podziału.')
  assert.equal(typeof node.props?.onInput, 'function')
  node.props.onInput({ target: { value } })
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

const openEmployeeVacancies = async (root, employeeName) => {
  const button = findNode(root, node => (
    node.tag === 'button' &&
    String(node.props?.class || '').split(/\s+/).includes('quick-add') &&
    String(node.props?.['aria-label'] || '').includes(employeeName)
  ))
  await click(button)
}

test('wakaty pozwalają podzielić i przypisać część zgodną z dyspozycją', async () => {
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
      'split-assignment-info-popover'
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
        'split-assignment-interaction'
      ),
      ssrRender: undefined
    }
    const pinia = createPinia()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/grafik/grafiki/:id', component: { render: () => null } }]
    })
    await router.push('/grafik/grafiki/schedule-split-assignment')
    await router.isReady()

    const scheduleStore = useScheduleDraftsStore(pinia)
    scheduleStore.currentSchedule = {
      id: 'schedule-split-assignment',
      name: 'Podział z dyspozycją',
      dateFrom: '2026-10-01',
      dateTo: '2026-10-01',
      publicationStatus: 'unpublished',
      vacanciesCount: 1,
      assignedCount: 0,
      unfilledCount: 1,
      extraShiftsCount: 0,
      workingRevision: 7
    }
    scheduleStore.currentDays = [{
      id: '2026-10-01',
      date: '2026-10-01',
      scheduleId: 'schedule-split-assignment',
      workingRevision: 4,
      workingShifts: [{
        id: 'waiter-slot',
        positionId: 'waiter',
        positionNameSnapshot: 'Kelner',
        from: '09:00',
        to: '00:00',
        employeeId: null,
        assignmentSource: null
      }]
    }]
    scheduleStore.planningPositions = [{ id: 'waiter', name: 'Kelner' }]
    scheduleStore.planningEmployees = [{
      id: 'employee-end',
      displayName: 'Julia Koniec',
      aktywny: true,
      positionAssignments: [{ positionId: 'waiter', competencyStars: 3 }]
    }, {
      id: 'employee-start',
      displayName: 'Ania Początek',
      aktywny: true,
      positionAssignments: [{ positionId: 'waiter', competencyStars: 3 }]
    }]
    scheduleStore.availabilityEntries = [{
      employeeId: 'employee-end',
      date: '2026-10-01',
      type: 'partial',
      timeFrom: '15:00',
      timeTo: '00:00'
    }, {
      employeeId: 'employee-start',
      date: '2026-10-01',
      type: 'partial',
      timeFrom: '09:00',
      timeTo: '16:00'
    }]
    scheduleStore.fetchSchedule = async () => true
    scheduleStore.fetchScheduleDays = async () => scheduleStore.currentDays
    scheduleStore.fetchPlanningContext = async () => null
    useAuthorizationStore(pinia).hasPermission = permission => permission === 'can_manage_schedule'

    const calls = []
    let saveMode = 'reject'
    let resolvePendingSave = null
    scheduleStore.splitAndAssignWorkingShift = async payload => {
      calls.push(payload)
      if (saveMode === 'reject') {
        throw new Error('Wakat został w międzyczasie zmieniony. Odśwież grafik.')
      }
      if (saveMode === 'pending') {
        return new Promise(resolve => { resolvePendingSave = resolve })
      }
      return { assignedSegment: {}, vacancySegment: {} }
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

    await openEmployeeVacancies(root, 'Julia Koniec')
    assert.ok(findButton(root, 'Wstaw i podziel zmianę'))
    await click(findButton(root, 'Wstaw i podziel zmianę'))
    assert.match(getNodeText(root), /Julia Koniec15:00–00:00/)
    assert.match(getNodeText(root), /Pozostały wakat09:00–15:00/)
    assert.ok(findButton(root, 'Podziel i wstaw'))

    const boundaryInput = findNode(root, node => (
      node.tag === 'input' && String(node.props?.id || '').startsWith('split-boundary-')
    ))
    await input(boundaryInput, '1400')
    assert.match(getNodeText(root), /Julia Koniec14:00–00:00/)
    assert.match(getNodeText(root), /Pozostały wakat09:00–14:00/)
    assert.match(getNodeText(root), /Dyspozycja 15:00–00:00 nie obejmuje całej zmiany/)
    assert.ok(findButton(root, 'Podziel i wstaw mimo ograniczeń'))

    await click(findButton(root, 'Anuluj'))
    assert.equal(calls.length, 0)
    assert.equal(scheduleStore.currentDays[0].workingShifts.length, 1)
    assert.equal(scheduleStore.currentDays[0].workingShifts[0].employeeId, null)

    await click(findButton(root, 'Wstaw i podziel zmianę'))
    const retryInput = findNode(root, node => (
      node.tag === 'input' && String(node.props?.id || '').startsWith('split-boundary-')
    ))
    await input(retryInput, '1700')
    const originalConsoleError = console.error
    console.error = () => {}
    try {
      await click(findButton(root, 'Podziel i wstaw'))
    } finally {
      console.error = originalConsoleError
    }
    assert.equal(calls.length, 1)
    assert.match(getNodeText(root), /Wakat został w międzyczasie zmieniony/)
    assert.ok(findButton(root, 'Podziel i wstaw'))
    assert.equal(scheduleStore.currentDays[0].workingShifts.length, 1)

    await click(findButton(root, 'Anuluj'))
    await click(findNode(root, node => (
      node.tag === 'button' && node.props?.['aria-label'] === 'Zamknij'
    )))

    await openEmployeeVacancies(root, 'Ania Początek')
    await click(findButton(root, 'Wstaw i podziel zmianę'))
    assert.match(getNodeText(root), /Ania Początek09:00–16:00/)
    assert.match(getNodeText(root), /Pozostały wakat16:00–00:00/)

    saveMode = 'pending'
    const confirmButton = findButton(root, 'Podziel i wstaw')
    const firstConfirmation = confirmButton.props.onClick({})
    await nextTick()
    const secondConfirmation = confirmButton.props.onClick({})
    await nextTick()
    assert.equal(calls.length, 2)
    resolvePendingSave({ assignedSegment: {}, vacancySegment: {} })
    await Promise.all([firstConfirmation, secondConfirmation])
    await nextTick()
    assert.deepEqual({
      boundaryTime: calls[1].boundaryTime,
      assignedPart: calls[1].assignedPart,
      employeeId: calls[1].employeeId,
      expectedScheduleRevision: calls[1].expectedScheduleRevision,
      expectedDayRevision: calls[1].expectedDayRevision,
      warnings: calls[1].warnings
    }, {
      boundaryTime: '16:00',
      assignedPart: 'first',
      employeeId: 'employee-start',
      expectedScheduleRevision: 7,
      expectedDayRevision: 4,
      warnings: []
    })
  } finally {
    app?.unmount()
    await vite.close()
  }
})
