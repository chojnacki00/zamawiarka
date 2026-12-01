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

const node = (tag, text = '') => {
  const target = {
    tag,
    text,
    props: {},
    children: [],
    parent: null,
    value: '',
    listeners: {},
    addEventListener (name, handler) { this.listeners[name] = handler },
    removeEventListener (name) { delete this.listeners[name] },
    focus () {}
  }
  Object.defineProperty(target, 'options', {
    get: () => target.children.filter(child => child.tag === 'option')
  })
  return target
}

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

const text = target => [
  target?.text || '',
  ...(target?.children || []).map(text)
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
  candidate.tag === 'button' && text(candidate).trim() === label
))

const buttonContaining = (target, label) => find(target, candidate => (
  candidate.tag === 'button' && text(candidate).includes(label)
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

const openAndChangeBlockedDate = async (root, periodName) => {
  const periodButton = find(root, candidate => (
    candidate.tag === 'button' && text(candidate).includes(periodName)
  ))
  await click(periodButton)

  assert.equal(button(root, 'Zapisz zmiany'), null)
  await click(buttonContaining(root, 'Brak wyłączonych dni'))

  const dayButton = find(root, candidate => (
    candidate.tag === 'button' &&
    text(candidate).trim() === '2' &&
    candidate.props?.disabled !== true
  ))
  await click(dayButton)
  await click(button(root, 'Zapisz'))

  assert.ok(button(root, 'Zapisz zmiany'))
}

test('edycja okresu obsługuje potwierdzenie wyjścia oraz wynik zapisu w obu modalach', async () => {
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
      'availability-period-confirmation-interaction'
    )
    confirmationModule.default.ssrRender = undefined

    const viewPath =
      'src/views/grafik/GrafikOkresyDyspozycjiView.vue'
    const viewModule = await vite.ssrLoadModule(`/${viewPath}`)
    const component = {
      ...viewModule.default,
      render: compileClientRender(
        fs.readFileSync(viewPath, 'utf8'),
        'GrafikOkresyDyspozycjiView.vue',
        'availability-period-editing-interaction'
      ),
      ssrRender: undefined
    }

    const { useScheduleAvailabilityPeriodsStore } =
      await vite.ssrLoadModule(
        '/src/stores/scheduleAvailabilityPeriodsStore.js'
      )
    const { useScheduleDemandModelsStore } =
      await vite.ssrLoadModule(
        '/src/stores/scheduleDemandModelsStore.js'
      )
    const { useAccountSessionStore } = await vite.ssrLoadModule(
      '/src/stores/accountSessionStore.js'
    )

    const pinia = createPinia()
    const periodsStore = useScheduleAvailabilityPeriodsStore(pinia)
    const demandModelsStore = useScheduleDemandModelsStore(pinia)
    const accountSessionStore = useAccountSessionStore(pinia)
    const timestamp = value => ({
      toDate: () => new Date(value),
      toMillis: () => new Date(value).getTime()
    })

    periodsStore.periods = [
      {
        id: 'period-open',
        name: 'Okres otwarty',
        status: 'open',
        dateFrom: '2099-01-01',
        dateTo: '2099-01-31',
        closesAt: timestamp('2099-01-31T23:59:59.000Z'),
        blockedDates: [],
        demandModelId: 'model-1',
        demandModelNameSnapshot: 'Model podstawowy',
        periodRevision: 1
      },
      {
        id: 'period-closed',
        name: 'Okres wstrzymany',
        status: 'closed',
        dateFrom: '2099-01-01',
        dateTo: '2099-01-31',
        closesAt: timestamp('2099-01-15T23:59:59.000Z'),
        blockedDates: [],
        demandModelId: 'model-1',
        demandModelNameSnapshot: 'Model podstawowy',
        periodRevision: 1
      }
    ]
    periodsStore.fetchPeriods = async () => {}
    periodsStore.stopPeriodsListener = () => {}
    demandModelsStore.models = [{ id: 'model-1', name: 'Model podstawowy' }]
    demandModelsStore.fetchModels = async () => {}
    accountSessionStore.authUser = { uid: 'owner-a' }

    const saveCalls = []
    const saveAndCloseCalls = []
    let saveFailure = null
    let saveAndCloseFailure = null
    periodsStore.updatePeriodAvailabilitySettings = async (
      periodId,
      settings
    ) => {
      saveCalls.push({ periodId, settings })
      if (saveFailure) throw saveFailure
      return {
        closesOn: settings.closesOn,
        blockedDates: [...settings.blockedDates]
      }
    }
    periodsStore.updatePeriodAvailabilitySettingsAndClose = async (
      periodId,
      settings
    ) => {
      saveAndCloseCalls.push({ periodId, settings })
      if (saveAndCloseFailure) throw saveAndCloseFailure
      return {
        closesOn: settings.closesOn,
        blockedDates: [...settings.blockedDates]
      }
    }

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{
        path: '/grafik/okresy-dyspozycji',
        component: { render: () => null }
      }]
    })
    await router.push('/grafik/okresy-dyspozycji')
    await router.isReady()

    const root = node('#root')
    app = renderer.createApp(component)
    app.use(pinia)
    app.use(router)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await nextTick()

    // Otwarty okres: potwierdzenie jest teleportowane nad formularz.
    await openAndChangeBlockedDate(root, 'Okres otwarty')
    await click(button(root, 'Wyjdź'))
    assert.match(text(teleportRoot), /Odrzucić niezapisane zmiany/)
    assert.ok(find(teleportRoot, candidate => (
      String(candidate.props?.class || '')
        .includes('availability-period-discard-confirmation')
    )))
    assert.ok(button(teleportRoot, 'Odrzuć zmiany'))
    assert.ok(button(teleportRoot, 'Kontynuuj edycję'))
    assert.match(text(root), /Okres dyspozycji/)

    await click(button(teleportRoot, 'Kontynuuj edycję'))
    assert.equal(button(teleportRoot, 'Odrzuć zmiany'), null)
    assert.ok(button(root, 'Zapisz zmiany'))

    await click(button(root, 'Wyjdź'))
    await click(button(teleportRoot, 'Odrzuć zmiany'))
    assert.equal(button(root, 'Wyjdź'), null)
    assert.equal(saveCalls.length, 0)

    // Wstrzymany okres: udany zapis zamyka formularz.
    await openAndChangeBlockedDate(root, 'Okres wstrzymany')
    await click(button(root, 'Zapisz zmiany'))
    assert.equal(saveCalls.length, 1)
    assert.equal(saveCalls[0].periodId, 'period-closed')
    assert.deepEqual(saveCalls[0].settings.blockedDates, ['2099-01-02'])
    assert.equal(button(root, 'Wyjdź'), null)

    // Błąd zapisu pozostawia otwarty formularz i zmienione dane.
    saveFailure = new Error('Kontrolowany błąd zapisu')
    await openAndChangeBlockedDate(root, 'Okres otwarty')
    await click(button(root, 'Zapisz zmiany'))
    assert.equal(saveCalls.length, 2)
    assert.ok(button(root, 'Wyjdź'))
    assert.ok(button(root, 'Zapisz zmiany'))
    assert.ok(button(root, 'Zapisz i wstrzymaj'))
    assert.match(text(root), /Kontrolowany błąd zapisu/)

    const editOverlay = find(root, candidate => (
      String(candidate.props?.class || '')
        .split(/\s+/)
        .includes('app-dialog-overlay')
    ))
    assert.ok(editOverlay)
    await editOverlay.props.onClick({
      target: editOverlay,
      currentTarget: editOverlay
    })
    await nextTick()
    assert.ok(button(teleportRoot, 'Odrzuć zmiany'))

    const confirmationClose = find(teleportRoot, candidate => (
      candidate.tag === 'button' &&
      candidate.props?.['aria-label'] === 'Zamknij'
    ))
    await click(confirmationClose)
    assert.equal(button(teleportRoot, 'Odrzuć zmiany'), null)
    assert.ok(button(root, 'Zapisz zmiany'))

    // Zapis i wstrzymanie korzystają z jednej operacji. Błąd nie zamyka
    // formularza ani nie usuwa lokalnie wybranych dni.
    saveAndCloseFailure = new Error('Kontrolowany błąd wstrzymania')
    await click(button(root, 'Zapisz i wstrzymaj'))
    assert.equal(saveAndCloseCalls.length, 1)
    assert.equal(saveAndCloseCalls[0].periodId, 'period-open')
    assert.deepEqual(
      saveAndCloseCalls[0].settings.blockedDates,
      ['2099-01-02']
    )
    assert.ok(button(root, 'Zapisz i wstrzymaj'))
    assert.ok(button(root, 'Zapisz zmiany'))
    assert.match(text(root), /Kontrolowany błąd wstrzymania/)

    saveAndCloseFailure = null
    await click(button(root, 'Zapisz i wstrzymaj'))
    assert.equal(saveAndCloseCalls.length, 2)
    assert.equal(button(root, 'Wyjdź'), null)
  } finally {
    app?.unmount()
    teleportRoot.children = []
    await vite.close()
  }
})

test('akcje edycji zachowują odstęp także w wąskim układzie', () => {
  const source = fs.readFileSync(
    'src/views/grafik/GrafikOkresyDyspozycjiView.vue',
    'utf8'
  )

  assert.match(source, /availability-period-state-actions\s*\{[\s\S]*?margin-top:\s*12px/)
  assert.match(source, /@media \(max-width: 420px\)[\s\S]*?margin-top:\s*14px/)
  assert.match(source, /class="app-dialog-actions availability-period-edit-actions"/)
  assert.match(source, /class="app-dialog-actions availability-period-state-actions"/)
})
