import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'

const readSource = path => readFile(
  new URL(path, import.meta.url),
  'utf8'
)

test('ustawienia jednoznacznie dotyczą wyłącznie generatora automatycznego', async () => {
  const [settingsList, generatorRules] = await Promise.all([
    readSource('../src/views/grafik/GrafikUstawieniaView.vue'),
    readSource('../src/views/grafik/GrafikRegulyGeneratoraView.vue')
  ])

  assert.match(settingsList, /Reguły generatora automatycznego/)
  assert.match(generatorRules, /GENERATOR AUTOMATYCZNY/)
  assert.match(
    generatorRules,
    /Zasady automatycznego układania grafiku/
  )
  assert.match(
    generatorRules,
    /Nie wpływają na ręczne przypisywanie pracowników ani na ostrzeżenia/
  )
  assert.match(
    generatorRules,
    /manager nadal widzi ograniczenia wynikające\s+z profilu zatrudnienia/
  )
  assert.match(
    generatorRules,
    /Automatyczny generator jej nie naruszy, nawet kosztem pozostawienia nieobsadzonej zmiany\./
  )
  assert.match(
    generatorRules,
    /Takie odstępstwo powinno zostać pokazane w ostrzeżeniach\./
  )
  assert.match(
    generatorRules,
    /Automatyczny generator całkowicie pomija tę zasadę\./
  )
})
