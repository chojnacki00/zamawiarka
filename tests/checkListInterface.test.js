import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const readSource = path => readFile(resolve(path), 'utf8')

test('menu główne otwiera przygotowany widok Check lista', async () => {
  const [homeSource, routerSource, viewSource] = await Promise.all([
    readSource('src/views/HomeView.vue'),
    readSource('src/router.js'),
    readSource('src/views/CheckListaView.vue')
  ])

  assert.match(homeSource, /navigateWithEffect\('\/check-lista'\)/u)
  assert.match(homeSource, />Check lista<\/div>/u)
  assert.match(routerSource, /path: '\/check-lista', name: 'CheckLista'/u)
  assert.match(routerSource, /import\('\.\/views\/CheckListaView\.vue'\)/u)
  assert.match(viewSource, /aria-label="Wróć do menu głównego"/u)
  assert.match(viewSource, /@click="router\.push\('\/'\)"/u)
  assert.match(viewSource, />CHECK LISTA<\/h1>/u)
})
