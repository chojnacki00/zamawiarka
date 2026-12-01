import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  findEnabledOptionIndex,
  getDropdownPanelLayout
} from '../src/utils/appSelectDropdown.js'

const readSource = relativePath => readFile(
  new URL(`../${relativePath}`, import.meta.url),
  'utf8'
)

test('nawigacja listy pomija wyłączone opcje i zawija fokus', () => {
  const options = [
    { value: 'a' },
    { value: 'b', disabled: true },
    { value: 'c' }
  ]

  assert.equal(findEnabledOptionIndex({
    options,
    currentIndex: 0,
    direction: 1
  }), 2)
  assert.equal(findEnabledOptionIndex({
    options,
    currentIndex: 2,
    direction: 1
  }), 0)
  assert.equal(findEnabledOptionIndex({
    options,
    currentIndex: 0,
    direction: -1
  }), 2)
})

test('lista mieści się w ekranie 320 i 375 px oraz może otworzyć się nad polem', () => {
  for (const viewportWidth of [320, 375]) {
    const layout = getDropdownPanelLayout({
      triggerRect: {
        left: 12,
        top: 120,
        bottom: 168,
        width: viewportWidth - 24
      },
      viewportWidth,
      viewportHeight: 667
    })

    assert.ok(layout.left >= 8)
    assert.ok(layout.left + layout.width <= viewportWidth - 8)
    assert.equal(layout.openAbove, false)
  }

  const upwardLayout = getDropdownPanelLayout({
    triggerRect: {
      left: 20,
      top: 560,
      bottom: 608,
      width: 280
    },
    viewportWidth: 320,
    viewportHeight: 640
  })

  assert.equal(upwardLayout.openAbove, true)
  assert.equal(upwardLayout.top, null)
  assert.ok(upwardLayout.bottom > 0)
})

test('komponent udostępnia listbox, fokus, Escape i zamykanie poza listą', async () => {
  const source = await readSource(
    'src/components/common/AppSelectDropdown.vue'
  )

  assert.match(source, /role="combobox"/)
  assert.match(source, /role="listbox"/)
  assert.match(source, /role="option"/)
  assert.match(source, /:aria-selected=/)
  assert.match(source, /@keydown\.down\.prevent=/)
  assert.match(source, /@keydown\.up\.prevent=/)
  assert.match(source, /@keydown\.esc\.prevent/)
  assert.match(source, /@keydown\.tab="handleOptionTab"/)
  assert.match(source, /document\.addEventListener\('pointerdown'/)
  assert.match(source, /<Teleport to="body">/)
  assert.match(source, /overflow-y:\s*auto/)
})

test('kalendarze używają wspólnej wyszukiwarki pracowników, a zapotrzebowanie startuje zwinięte', async () => {
  const publishedCalendarSource = await readSource(
    'src/views/grafik/GrafikKalendarzZmianView.vue'
  )
  const availabilityCalendarSource = await readSource(
    'src/views/grafik/GrafikKalendarzDyspozycjiView.vue'
  )

  assert.match(publishedCalendarSource, /<EmployeeSearchSelect[\s\S]*?v-model="selectedEmployeeId"/)
  assert.match(publishedCalendarSource, /:options="selectableEmployeeOptions"/)
  assert.match(publishedCalendarSource, /v-if="access\.canSelectEmployee"/)
  assert.match(availabilityCalendarSource, /<EmployeeSearchSelect[\s\S]*?v-model="selectedEmployeeId"/)
  assert.match(availabilityCalendarSource, /:options="availabilityEmployeeOptions"/)
  assert.match(availabilityCalendarSource, /v-if="canManageSchedule && selectedViewMode === 'employee'"/)
  assert.match(availabilityCalendarSource, /<EmployeeSearchSelect[\s\S]*?v-model="selectedTeamEmployeeFilter"/)
  assert.match(availabilityCalendarSource, /:options="teamEmployeeFilterOptions"/)
  assert.match(availabilityCalendarSource, /label: 'Wszyscy'/)
  assert.match(availabilityCalendarSource, /v-if="selectedViewMode === 'all' && selectedDateKey"/)
  assert.match(availabilityCalendarSource, /<AppSelectDropdown[\s\S]*?v-model="selectedPositionFilter"/)
  assert.match(availabilityCalendarSource, /:options="positionFilterOptions"/)
  assert.match(availabilityCalendarSource, /const isDemandDetailsExpanded = ref\(false\)/)
  assert.match(availabilityCalendarSource, />\s*Zapotrzebowanie\s*<\/span>/)
  assert.match(availabilityCalendarSource, /:aria-expanded="isDemandDetailsExpanded \? 'true' : 'false'"/)
  assert.match(availabilityCalendarSource, /v-if="isDemandDetailsExpanded && !selectedDayDemandControl\.message"/)
  assert.match(availabilityCalendarSource, /selectedDateKey\.value !== dateKey[\s\S]*?isDemandDetailsExpanded\.value = false/)
})
