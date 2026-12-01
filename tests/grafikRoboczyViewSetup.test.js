import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import {
  createRenderer,
  nextTick
} from 'vue'
import * as Vue from 'vue'
import { createPinia } from 'pinia'
import {
  createMemoryHistory,
  createRouter
} from 'vue-router'
import { createServer } from 'vite'

const HostDocument = globalThis.Document || class HostDocument {}
if (!globalThis.Document) globalThis.Document = HostDocument
const hostDocument = new HostDocument()
hostDocument.activeElement = null

const createHostNode = (type, text = '') => {
  const node = {
    type,
    tag: type,
    tagName: type.toUpperCase(),
    text,
    props: {},
    children: [],
    parent: null,
    style: {},
    listeners: {},
    focused: false,
    value: '',
    addEventListener (name, handler) {
      this.listeners[name] = handler
    },
    removeEventListener (name) {
      delete this.listeners[name]
    },
    focus () {
      this.focused = true
    },
    getRootNode () {
      return hostDocument
    },
    querySelector (selector) {
      if (!selector.startsWith('.')) return null
      const className = selector.slice(1)
      return findNode(this, candidate => String(candidate.props?.class || '')
        .split(/\s+/)
        .includes(className))
    }
  }
  Object.defineProperty(node, 'options', {
    get: () => node.children.filter(child => child.tag === 'option')
  })
  return node
}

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

const findByClass = (root, className) => findNode(root, node => (
  String(node.props?.class || '').split(/\s+/).includes(className)
))

const click = async (node, root = null) => {
  assert.ok(node, `Nie znaleziono elementu do kliknięcia.${root ? ` Render: ${getNodeText(root)}` : ''}`)
  const handler = node.props?.onClick
  assert.equal(typeof handler, 'function', 'Element nie ma aktywnej obsługi kliknięcia.')
  await handler({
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
    child.parent = null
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

test('GrafikRoboczyView pozwala ustawić godzinę bez dwukropka i zatwierdzić podział', async () => {
  const vite = await createServer({
    appType: 'custom',
    server: { middlewareMode: true }
  })
  let app = null
  try {
    const infoPopoverModule = await vite.ssrLoadModule(
      '/src/components/common/InfoPopover.vue'
    )
    infoPopoverModule.default.render = compileClientRender(
      fs.readFileSync('src/components/common/InfoPopover.vue', 'utf8'),
      'InfoPopover.vue',
      'info-popover-setup-test'
    )
    infoPopoverModule.default.ssrRender = undefined
    const module = await vite.ssrLoadModule(
      '/src/views/grafik/GrafikRoboczyView.vue'
    )
    const { useScheduleDraftsStore } = await vite.ssrLoadModule(
      '/src/stores/scheduleDraftsStore.js'
    )
    const { useAuthorizationStore } = await vite.ssrLoadModule(
      '/src/stores/authorizationStore.js'
    )
    const component = {
      ...module.default,
      render: compileClientRender(fs.readFileSync(
        'src/views/grafik/GrafikRoboczyView.vue',
        'utf8'
      ), 'GrafikRoboczyView.vue', 'grafik-roboczy-setup-test'),
      ssrRender: undefined
    }
    const pinia = createPinia()
    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{
        path: '/grafik/grafiki/:id',
        component: { render: () => null }
      }]
    })
    await router.push('/grafik/grafiki/schedule-1')
    await router.isReady()

    const scheduleStore = useScheduleDraftsStore(pinia)
    scheduleStore.currentSchedule = {
      id: 'schedule-1',
      name: 'Testowy grafik',
      dateFrom: '2026-10-01',
      dateTo: '2026-10-01',
      publicationStatus: 'unpublished',
      vacanciesCount: 1,
      assignedCount: 0,
      unfilledCount: 1,
      extraShiftsCount: 0,
      workingRevision: 1
    }
    scheduleStore.currentDays = [{
      id: '2026-10-01',
      date: '2026-10-01',
      scheduleId: 'schedule-1',
      workingRevision: 1,
      workingShifts: [{
        id: 'cook-slot',
        positionId: 'cook',
        positionNameSnapshot: 'Kucharz',
        from: '09:00',
        to: '22:00',
        employeeId: null,
        employeeNameSnapshot: null,
        assignmentSource: null,
        decision: null,
        warnings: []
      }]
    }]
    scheduleStore.planningPositions = [{ id: 'cook', name: 'Kucharz' }]
    scheduleStore.fetchSchedule = async () => true
    scheduleStore.fetchScheduleDays = async () => scheduleStore.currentDays
    scheduleStore.fetchPlanningContext = async () => null
    let splitRequest = null
    scheduleStore.splitWorkingShift = async request => {
      splitRequest = request
    }

    const authorizationStore = useAuthorizationStore(pinia)
    authorizationStore.hasPermission = permission => permission === 'can_manage_schedule'

    const root = createHostNode('#root')
    app = renderer.createApp(component)
    app.use(pinia)
    app.use(router)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await new Promise(resolve => setTimeout(resolve, 10))
    await nextTick()
    await nextTick()

    await click(findButton(root, 'Rozwiń listę wakatów'), root)
    const vacancy = findNode(root, node => (
      node.tag === 'button' && getNodeText(node).includes('09:00–22:00')
    ))
    await click(vacancy)
    await click(findButton(root, 'Podziel zmianę'))

    const splitModal = findByClass(root, 'split-shift-overlay')
    assert.ok(splitModal)
    assert.match(getNodeText(splitModal), /Czwartek, 01\.10\.2026/)
    assert.match(getNodeText(splitModal), /Kucharz/)
    assert.match(getNodeText(splitModal), /09:00–22:00/)
    const infoButton = findNode(splitModal, node => (
      node.tag === 'button' &&
      node.props?.['aria-label'] === 'Informacja o podziale zmiany'
    ))
    assert.equal(infoButton?.props?.['aria-expanded'], 'false')
    await click(infoButton)
    assert.equal(infoButton?.props?.['aria-expanded'], 'true')
    assert.match(
      getNodeText(splitModal),
      /Podział nie zwiększa liczby wymaganych zmian\. Podzielona zmiana otrzyma status „obsadzona” dopiero wtedy, gdy do każdej jej części zostanie przypisany pracownik\./
    )
    await click(findNode(splitModal, node => (
      node.tag === 'button' && node.props?.['aria-label'] === 'Zamknij informację'
    )))
    assert.equal(infoButton?.props?.['aria-expanded'], 'false')
    await click(infoButton)
    const infoPopover = findByClass(splitModal, 'app-info-popover')
    await infoPopover.props?.onKeydown?.({
      key: 'Escape',
      preventDefault () {},
      stopPropagation () {}
    })
    await nextTick()
    assert.equal(infoButton?.props?.['aria-expanded'], 'false')

    const clockButton = findNode(root, node => (
      node.tag === 'button' &&
      node.props?.['aria-label'] === 'Wybierz godzinę granicy 1'
    ))
    for (let ancestor = clockButton?.parent; ancestor; ancestor = ancestor.parent) {
      assert.notEqual(
        ancestor.tag,
        'label',
        'Przycisk zegara nie może aktywować pola przez nadrzędny element label.'
      )
    }
    await click(clockButton)
    assert.ok(findByClass(root, 'split-shift-overlay'))
    assert.ok(findByClass(root, 'time-picker-overlay'))

    const picker = findByClass(root, 'time-picker-overlay')
    await click(findButton(picker, '16'))
    await click(findButton(picker, '30'))
    await click(findButton(picker, 'Ustaw'))

    assert.equal(findByClass(root, 'time-picker-overlay'), null)
    assert.ok(findByClass(root, 'split-shift-overlay'))
    const boundaryInput = findNode(root, node => (
      node.tag === 'input' &&
      String(node.props?.['aria-label'] || '').startsWith('Godzina granicy 1.')
    ))
    assert.equal(boundaryInput?.value, '16:30')
    await boundaryInput.props?.onInput?.({
      currentTarget: boundaryInput,
      target: { value: '1745' }
    })
    await nextTick()
    assert.equal(boundaryInput?.value, '17:45')

    const partCountSelect = findNode(splitModal, node => node.tag === 'select')
    await partCountSelect.props?.['onUpdate:modelValue']?.(4)
    await partCountSelect.props?.onChange?.({ currentTarget: partCountSelect })
    await nextTick()
    const boundaryInputs = findNodes(splitModal, node => (
      node.tag === 'input' &&
      String(node.props?.['aria-label'] || '').startsWith('Godzina granicy')
    ))
    assert.equal(boundaryInputs.length, 3)
    assert.match(getNodeText(splitModal), /Pierwszy podział o godzinie/)
    assert.match(getNodeText(splitModal), /Drugi podział o godzinie/)
    assert.match(getNodeText(splitModal), /Trzeci podział o godzinie/)
    const previewList = findNodes(splitModal, node => (
      String(node.props?.class || '').split(/\s+/).includes('split-preview-list')
    ))[0]
    assert.equal(findNodes(previewList, node => node.tag === 'span').length, 4)

    await partCountSelect.props?.['onUpdate:modelValue']?.(2)
    await partCountSelect.props?.onChange?.({ currentTarget: partCountSelect })
    await nextTick()
    const finalBoundaryInput = findNode(splitModal, node => (
      node.tag === 'input' &&
      String(node.props?.['aria-label'] || '').startsWith('Godzina granicy 1.')
    ))
    await finalBoundaryInput.props?.onInput?.({
      currentTarget: finalBoundaryInput,
      target: { value: '1630' }
    })
    await nextTick()
    assert.equal(finalBoundaryInput?.value, '16:30')
    await click(findButton(splitModal, 'Podziel'))
    assert.deepEqual(splitRequest, {
      scheduleId: 'schedule-1',
      dayId: '2026-10-01',
      shiftId: 'cook-slot',
      boundaryTimes: ['16:30'],
      expectedScheduleRevision: 1,
      expectedDayRevision: 1
    })
  } finally {
    app?.unmount()
    await vite.close()
  }
})
