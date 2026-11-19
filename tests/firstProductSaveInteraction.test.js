import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { compile } from '@vue/compiler-dom'
import { compileScript, parse } from '@vue/compiler-sfc'
import { createRenderer, nextTick, ref } from 'vue'
import * as Vue from 'vue'
import { createPinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createServer } from 'vite'
import { persistRestaurantProductChange } from '../src/utils/restaurantDataContext.js'

const node = (tag, text = '') => {
  const target = {
    tag,
    text,
    props: {},
    children: [],
    parent: null,
    listeners: {},
    value: '',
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

test('kliknięcie Zapisz w formularzu pierwszego towaru zapisuje go bez zapisu app/state', async () => {
  const vite = await createServer({
    appType: 'custom',
    server: { middlewareMode: true }
  })
  let app = null

  try {
    const viewModule = await vite.ssrLoadModule('/src/views/ZamawiarkaView.vue')
    const { useAccountSessionStore } = await vite.ssrLoadModule(
      '/src/stores/accountSessionStore.js'
    )
    const source = fs.readFileSync('src/views/ZamawiarkaView.vue', 'utf8')
    const component = {
      ...viewModule.default,
      render: compileClientRender(
        source,
        'ZamawiarkaView.vue',
        'first-product-save-interaction'
      ),
      ssrRender: undefined
    }
    const pinia = createPinia()
    const accountSessionStore = useAccountSessionStore(pinia)
    accountSessionStore.authUser = { uid: 'owner-a', emailVerified: true }
    accountSessionStore.isMembershipContextReady = true
    accountSessionStore.currentRestaurantId = 'restaurant-a'
    accountSessionStore.currentMembership = {
      id: 'owner-a',
      authUid: 'owner-a',
      restaurantId: 'restaurant-a',
      role: 'owner',
      status: 'active'
    }

    const router = createRouter({
      history: createMemoryHistory(),
      routes: [{ path: '/zamawiarka', component: { render: () => null } }]
    })
    await router.push('/zamawiarka')
    await router.isReady()

    const persistedProducts = new Map()
    const visibleProducts = ref([])
    const formClosed = ref(false)
    const appContext = {
      currentScreen: ref('zamawiarka'),
      zamawiarkaView: ref('towary'),
      towaryView: ref('form'),
      towarFormMode: ref('add'),
      towarForm: ref({
        name: 'Pierwszy towar',
        unit: '',
        supplier: '',
        netPrice: '',
        vat: '',
        warehouse: '',
        orderTimings: [],
        whoOrders: [],
        categories: [],
        displayOrder: '',
        maxQtyByOrderTiming: {},
        active: true,
        note: ''
      }),
      units: ref([]),
      suppliers: ref([]),
      warehouses: ref([]),
      orderTimings: ref([]),
      whoOrders: ref([]),
      categories: ref([]),
      showOrderTimingModal: ref(false),
      showWhoOrdersModal: ref(false),
      showCategoriesModal: ref(false),
      showMaxQtyModal: ref(false),
      showQtyModal: ref(false),
      fieldFilledClass: () => '',
      getMaxQtySummary: () => '',
      openOrderTimingModal: () => {},
      openWhoOrdersModal: () => {},
      openCategoriesModal: () => {},
      openMaxQtyField: () => {},
      handleTowarActiveChange: () => {},
      closeTowarForm: () => { formClosed.value = true },
      saveTowar: async () => {
        const product = { id: 'product-1', name: 'Pierwszy towar' }
        await persistRestaurantProductChange({
          status: 'ready',
          loadedRestaurantId: 'restaurant-a',
          currentRestaurantId: 'restaurant-a',
          product,
          persistProduct: async nextProduct => {
            persistedProducts.set(nextProduct.id, structuredClone(nextProduct))
          },
          applyProduct: nextProduct => visibleProducts.value.push(nextProduct)
        })
        appContext.closeTowarForm()
      }
    }

    const root = node('#root')
    app = renderer.createApp(component)
    app.use(pinia)
    app.use(router)
    app.provide('appContext', appContext)
    app.provide(Vue.ssrContextKey, { modules: new Set() })
    app.mount(root)
    await nextTick()

    const saveButton = find(root, candidate => (
      candidate.tag === 'button' && text(candidate).trim() === 'Zapisz'
    ))
    assert.ok(saveButton)
    assert.equal(typeof saveButton.props?.onClick, 'function')
    await saveButton.props.onClick()
    await nextTick()

    assert.equal(formClosed.value, true)
    assert.deepEqual(visibleProducts.value, [
      { id: 'product-1', name: 'Pierwszy towar' }
    ])
    assert.deepEqual([...persistedProducts.values()], [
      { id: 'product-1', name: 'Pierwszy towar' }
    ])
  } finally {
    app?.unmount()
    await vite.close()
  }
})
