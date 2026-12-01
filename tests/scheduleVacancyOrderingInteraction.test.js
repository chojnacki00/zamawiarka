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
    this.insert?.(node, parent, anchor)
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

test('plus pracownika pokazuje części podzielonego wakatu bezpośrednio po sobie', async () => {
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
      'info-popover-vacancy-order-test'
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
        'grafik-vacancy-order-test'
      ),
      ssrRender: undefined
    }
    const pinia = createPinia()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/grafik/grafiki/:id', component: { render: () => null } }]
    })
    await router.push('/grafik/grafiki/schedule-order')
    await router.isReady()

    const scheduleStore = useScheduleDraftsStore(pinia)
    scheduleStore.currentSchedule = {
      id: 'schedule-order', name: 'Kolejność wakatów',
      dateFrom: '2026-10-01', dateTo: '2026-10-01',
      publicationStatus: 'unpublished', vacanciesCount: 2,
      assignedCount: 0, unfilledCount: 2, extraShiftsCount: 0,
      workingRevision: 1
    }
    const split = {
      requirementId: 'waiter-split', requirementFrom: '09:00',
      requirementTo: '22:00', segmentCount: 2,
      positionId: 'waiter', positionNameSnapshot: 'Kelner',
      employeeId: null, assignmentSource: null
    }
    scheduleStore.currentDays = [{
      id: '2026-10-01', date: '2026-10-01', scheduleId: 'schedule-order',
      workingRevision: 1,
      workingShifts: [{
        ...split, id: 'waiter-split__segment_2',
        segmentIndex: 2, from: '16:00', to: '22:00'
      }, {
        id: 'waiter-independent', positionId: 'waiter',
        positionNameSnapshot: 'Kelner', from: '10:00', to: '14:00',
        employeeId: null, assignmentSource: null
      }, {
        ...split, id: 'waiter-split__segment_1',
        segmentIndex: 1, from: '09:00', to: '16:00'
      }]
    }]
    scheduleStore.planningPositions = [{ id: 'waiter', name: 'Kelner' }]
    scheduleStore.planningEmployees = [{
      id: 'employee-1', displayName: 'Ania Kelner', aktywny: true,
      positionAssignments: [{ positionId: 'waiter', competencyStars: 3 }]
    }]
    scheduleStore.availabilityEntries = [{
      employeeId: 'employee-1', date: '2026-10-01', type: 'partial',
      timeFrom: '09:00', timeTo: '16:00'
    }]
    scheduleStore.fetchSchedule = async () => true
    scheduleStore.fetchScheduleDays = async () => scheduleStore.currentDays
    scheduleStore.fetchPlanningContext = async () => null
    useAuthorizationStore(pinia).hasPermission = permission => permission === 'can_manage_schedule'

    const root = createHostNode('#root')
    app = renderer.createApp(component)
    app.use(pinia)
    app.use(router)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await new Promise(resolve => setTimeout(resolve, 10))
    await nextTick()
    await nextTick()

    await click(findNode(root, node => (
      node.tag === 'button' &&
      String(node.props?.class || '').split(/\s+/).includes('quick-add')
    )))

    const cards = findNodes(root, node => (
      String(node.props?.class || '').split(/\s+/).includes('employee-shift-card')
    ))
    assert.equal(cards.length, 3)
    assert.match(getNodeText(cards[0]), /Kelner09:00–16:00/)
    assert.match(getNodeText(cards[1]), /Kelner16:00–22:00/)
    assert.match(getNodeText(cards[2]), /Kelner10:00–14:00/)
    assert.match(getNodeText(cards[1]), /Dostępny 09:00–16:00/)
    assert.match(getNodeText(cards[1]), /Wstaw mimo ograniczeń/)
  } finally {
    app?.unmount()
    await vite.close()
  }
})
