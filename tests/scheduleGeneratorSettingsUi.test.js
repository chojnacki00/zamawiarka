import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  DEFAULT_GENERATOR_SETTINGS,
  normalizeGeneratorSettings
} from '../src/utils/scheduleGeneratorSettings.js'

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
  assert.doesNotMatch(
    generatorRules,
    /v-if="settings\.competenceStars\.enabled" class="generator-stars-threshold"/
  )
  assert.match(
    generatorRules,
    /Minimum decyduje, kto może otrzymać automatyczny przydział/
  )
  assert.match(
    generatorRules,
    /nie preferuje większej liczby gwiazdek/
  )
  assert.doesNotMatch(generatorRules, /key: 'breaks'/)
  assert.doesNotMatch(generatorRules, /Przerwy w trakcie pracy/)
})

test('manager Grafiku widzi wejście wyłącznie w menu Grafiku', async () => {
  const [home, applicationSettings, scheduleSettings] = await Promise.all([
    readSource('../src/views/grafik/GrafikHomeView.vue'),
    readSource('../src/views/UstawieniaView.vue'),
    readSource('../src/views/grafik/GrafikUstawieniaView.vue')
  ])

  assert.match(
    home,
    /v-if="isManagerOrHasPermission"[\s\S]*goTo\('ustawienia'\)/
  )
  assert.doesNotMatch(
    applicationSettings,
    /router\.push\('\/grafik\/ustawienia'\)|Ustawienia Grafiku/
  )
  assert.match(scheduleSettings, /Reguły generatora automatycznego/)
  assert.doesNotMatch(
    scheduleSettings,
    /can_manage_employees|can_manage_roles/
  )
})

test('brakujące i nieprawidłowe tryby wracają do domyślnych wartości każdej reguły', () => {
  const normalized = normalizeGeneratorSettings({
    profileRules: {
      maximumDailyHours: { mode: 'nieprawidłowy' },
      targetHours: { mode: null },
      breaks: { mode: 'hard' }
    }
  })

  assert.equal(
    normalized.profileRules.maximumDailyHours.mode,
    DEFAULT_GENERATOR_SETTINGS.profileRules.maximumDailyHours.mode
  )
  assert.equal(
    normalized.profileRules.targetHours.mode,
    DEFAULT_GENERATOR_SETTINGS.profileRules.targetHours.mode
  )
  assert.equal(normalized.profileRules.breaks.mode, 'hard')
})
