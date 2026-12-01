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

const node = (tag, text = '') => ({
  tag,
  text,
  props: {},
  children: [],
  parent: null,
  value: '',
  addEventListener () {},
  removeEventListener () {},
  focus () {}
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
  createElement: tag => node(tag),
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

const findAll = (target, predicate, matches = []) => {
  if (!target) return matches
  if (predicate(target)) matches.push(target)
  for (const child of target.children || []) findAll(child, predicate, matches)
  return matches
}

const button = (target, label) => find(target, candidate => (
  candidate.tag === 'button' && text(candidate).trim() === label
))

const click = async target => {
  assert.ok(target, 'Oczekiwany przycisk nie został wyrenderowany.')
  assert.equal(typeof target.props?.onClick, 'function')
  await target.props.onClick({ target, currentTarget: target })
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

const hasClass = (target, className) => (
  String(target?.props?.class || '').split(/\s+/).includes(className)
)

const closedCalendarDays = root => findAll(root, candidate => (
  candidate.tag === 'button' &&
  hasClass(candidate, 'schedule-closed-calendar-day') &&
  candidate.props?.disabled !== true
))

const dateFieldButton = (root, label) => {
  const group = find(root, candidate => (
    hasClass(candidate, 'supplier-form-group') &&
    text(candidate).includes(label)
  ))
  return find(group, candidate => candidate.tag === 'button')
}

const dateCalendarDay = (root, dayNumber) => find(root, candidate => (
  candidate.tag === 'button' &&
  hasClass(candidate, 'availability-period-calendar-day') &&
  !hasClass(candidate, 'schedule-closed-calendar-day') &&
  text(candidate).trim() === String(dayNumber)
))

const dateKeysInRange = (dateFrom, dateTo) => {
  const keys = []
  const cursor = new Date(`${dateFrom}T00:00:00.000Z`)
  const end = new Date(`${dateTo}T00:00:00.000Z`)
  while (cursor <= end) {
    keys.push(cursor.toISOString().slice(0, 10))
    cursor.setUTCDate(cursor.getUTCDate() + 1)
  }
  return keys
}

test('nowy grafik wymaga świadomego zakresu i zachowuje tylko zamknięte dni z nowego zakresu', async () => {
  const vite = await createServer({
    appType: 'custom',
    server: { middlewareMode: true }
  })
  let app = null

  try {
    const viewPath = 'src/views/grafik/GrafikTworzenieView.vue'
    const source = fs.readFileSync(viewPath, 'utf8')
    const viewModule = await vite.ssrLoadModule(`/${viewPath}`)
    const { useScheduleDraftsStore } = await vite.ssrLoadModule(
      '/src/stores/scheduleDraftsStore.js'
    )
    const component = {
      ...viewModule.default,
      render: compileClientRender(
        source,
        'GrafikTworzenieView.vue',
        'schedule-closed-days-selector-interaction'
      ),
      ssrRender: undefined
    }

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{
        path: '/grafik/grafiki/utworz',
        name: 'GrafikTworzenie',
        component: { render: () => null }
      }, {
        path: '/grafik/grafiki',
        name: 'GrafikiLista',
        component: { render: () => null }
      }]
    })
    await router.push('/grafik/grafiki/utworz')
    await router.isReady()

    const root = node('#root')
    const pinia = createPinia()
    const scheduleDraftsStore = useScheduleDraftsStore(pinia)
    const createdSchedules = []
    scheduleDraftsStore.createSchedule = async payload => {
      createdSchedules.push({
        ...payload,
        closedDateKeys: [...payload.closedDateKeys],
        daySummaries: [...payload.daySummaries]
      })
      return 'created-schedule'
    }
    app = renderer.createApp(component)
    app.use(pinia)
    app.use(router)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await nextTick()

    const closedDaysButton = button(root, 'Lokal nieczynny')
    const analyzeButton = button(root, 'Sprawdź zakres')
    assert.match(text(root), /Wybierz datę od/)
    assert.match(text(root), /Wybierz datę do/)
    assert.match(text(root), /Najpierw wybierz zakres grafiku/)
    assert.equal(closedDaysButton.props?.disabled, true)
    assert.equal(analyzeButton.props?.disabled, true)

    await click(dateFieldButton(root, 'Data od'))
    const monthArrows = findAll(root, candidate => (
      candidate.tag === 'button' &&
      hasClass(candidate, 'availability-period-calendar-arrow')
    ))
    await click(monthArrows.at(-1))
    const selectedMonthLabel = text(find(root, candidate => (
      hasClass(candidate, 'availability-period-calendar-month')
    ))).trim()
    await click(dateCalendarDay(root, 4))
    assert.doesNotMatch(text(root), /Wybierz datę od/)
    assert.match(text(root), /Wybierz datę do/)
    assert.equal(closedDaysButton.props?.disabled, true)

    await click(dateFieldButton(root, 'Data do'))
    assert.equal(
      text(find(root, candidate => (
        hasClass(candidate, 'availability-period-calendar-month')
      ))).trim(),
      selectedMonthLabel
    )
    await click(dateCalendarDay(root, 10))
    assert.equal(closedDaysButton.props?.disabled, false)
    assert.equal(analyzeButton.props?.disabled, false)
    assert.match(text(root), /Nie wybrano dni/)

    await click(closedDaysButton)
    assert.equal(
      text(find(root, candidate => (
        hasClass(candidate, 'availability-period-calendar-month')
      ))).trim(),
      selectedMonthLabel
    )
    let days = closedCalendarDays(root)
    assert.equal(text(days[0]).trim(), '4')
    assert.equal(text(days.at(-1)).trim(), '10')
    await click(days[1])
    await click(days.at(-1))
    await click(button(root, 'Zapisz'))
    assert.match(text(root), /Wybrano 2 dni/)

    // Skrócenie zakresu zachowuje dzień 5 i usuwa dzień 10.
    await click(dateFieldButton(root, 'Data do'))
    await click(dateCalendarDay(root, 7))
    assert.match(text(root), /Wybrano 1 dzień/)
    await click(closedDaysButton)
    days = closedCalendarDays(root)
    assert.equal(
      days.filter(day => day.props?.['aria-pressed'] === true).length,
      1
    )
    assert.equal(
      text(days.find(day => day.props?.['aria-pressed'] === true)).trim(),
      '5'
    )
    await click(button(root, 'Anuluj'))

    // Wyczyszczenie jednej daty blokuje selektor i usuwa stary wybór.
    await click(dateFieldButton(root, 'Data do'))
    await click(button(root, 'Wyczyść datę'))
    assert.match(text(root), /Wybierz datę do/)
    assert.match(text(root), /Najpierw wybierz zakres grafiku/)
    assert.equal(closedDaysButton.props?.disabled, true)
    assert.equal(analyzeButton.props?.disabled, true)

    await click(dateFieldButton(root, 'Data do'))
    await click(dateCalendarDay(root, 8))
    assert.match(text(root), /Nie wybrano dni/)

    // Końcowe kliknięcie utworzenia przekazuje świadomie wskazany zakres.
    const setup = app._instance.setupState
    const preparedDateKeys = dateKeysInRange(setup.dateFrom, setup.dateTo)
    const preparedDays = preparedDateKeys.map(date => ({
      date,
      modelId: 'model-test',
      modelName: 'Model testowy',
      slotsCount: 0,
      matchedCount: 0,
      hardMatchedCount: 0,
      shortageCount: 0,
      preferredOffNeededCount: 0,
      shiftGroups: [],
      status: 'empty'
    }))
    setup.analysisResult = {
      daysCount: preparedDays.length,
      missingDates: [],
      modelGroups: [],
      unknownModelGroups: [],
      ready: true
    }
    setup.generatorInputResult = {
      daysCount: preparedDays.length,
      totalSlots: 0,
      shortageCount: 0,
      preferredOffNeededCount: 0,
      activeEmployeesCount: 0,
      availabilityEntriesCount: 0,
      managerOverridesCount: 0,
      daySummaries: preparedDays
    }
    setup.draftName = 'Grafik testowy'
    await nextTick()

    const createButton = find(root, candidate => (
      candidate.tag === 'button' &&
      candidate.props?.['aria-label'] === 'Utwórz grafik'
    ))
    await click(createButton)
    assert.equal(createdSchedules.length, 1)
    assert.equal(createdSchedules[0].dateFrom, setup.dateFrom)
    assert.equal(createdSchedules[0].dateTo, setup.dateTo)
    assert.deepEqual(createdSchedules[0].closedDateKeys, [])
    assert.deepEqual(
      createdSchedules[0].daySummaries.map(day => day.date),
      preparedDateKeys
    )
  } finally {
    app?.unmount()
    await vite.close()
  }
})
