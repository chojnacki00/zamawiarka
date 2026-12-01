import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { ref } from 'vue'
import {
  createSplitTimePickerInteraction,
  formatSplitBoundaryInput,
  getSplitBoundaryLabel
} from '../src/utils/scheduleSplitTimePicker.js'

const createInteraction = () => {
  const trigger = { focusCount: 0, focus () { this.focusCount += 1 } }
  const selectedOption = { focusCount: 0, focus () { this.focusCount += 1 } }
  const state = {
    splitModalOpen: ref(true),
    pickerOpen: ref(false),
    activeTimeField: ref(null),
    boundaryTimes: ref(['15:00']),
    selectedHour: ref('00'),
    selectedMinute: ref('00'),
    pickerDialog: ref({
      querySelector: selector => selector === '.schedule-time-wheel-option-active'
        ? selectedOption
        : null
    })
  }
  const interaction = createSplitTimePickerInteraction({
    ...state,
    afterRender: async () => {}
  })
  return { state, interaction, trigger, selectedOption }
}

test('selektor otwiera się nad aktywnym modalem podziału i zwraca wybraną godzinę', async () => {
  const { state, interaction, trigger, selectedOption } = createInteraction()

  assert.equal(await interaction.open(0, trigger), true)
  assert.equal(state.splitModalOpen.value, true)
  assert.equal(state.pickerOpen.value, true)
  assert.equal(state.activeTimeField.value, 'split:0')
  assert.equal(state.selectedHour.value, '15')
  assert.equal(state.selectedMinute.value, '00')
  assert.equal(selectedOption.focusCount, 1)

  state.selectedHour.value = '16'
  state.selectedMinute.value = '30'
  assert.equal(await interaction.apply(), true)
  assert.deepEqual(state.boundaryTimes.value, ['16:30'])
  assert.equal(state.pickerOpen.value, false)
  assert.equal(state.splitModalOpen.value, true)
  assert.equal(state.activeTimeField.value, null)
  assert.equal(trigger.focusCount, 1)
})

test('Escape zamyka tylko selektor czasu i oddaje fokus do modala podziału', async () => {
  const { state, interaction, trigger } = createInteraction()
  await interaction.open(0, trigger)
  const event = {
    key: 'Escape',
    prevented: false,
    stopped: false,
    preventDefault () { this.prevented = true },
    stopPropagation () { this.stopped = true }
  }

  assert.equal(await interaction.handleKeydown(event), true)
  assert.equal(event.prevented, true)
  assert.equal(event.stopped, true)
  assert.equal(state.pickerOpen.value, false)
  assert.equal(state.splitModalOpen.value, true)
  assert.equal(trigger.focusCount, 1)
})

test('etykiety granic opisują jeden lub kolejne podziały', () => {
  assert.equal(getSplitBoundaryLabel(0, 2), 'Podziel o godzinie')
  assert.equal(getSplitBoundaryLabel(0, 3), 'Pierwszy podział o godzinie')
  assert.equal(getSplitBoundaryLabel(1, 3), 'Drugi podział o godzinie')
  assert.equal(getSplitBoundaryLabel(2, 4), 'Trzeci podział o godzinie')
})

test('cztery cyfry z klawiatury numerycznej tworzą godzinę bez wpisywania dwukropka', () => {
  assert.equal(formatSplitBoundaryInput('1'), '1')
  assert.equal(formatSplitBoundaryInput('15'), '15')
  assert.equal(formatSplitBoundaryInput('153'), '153')
  assert.equal(formatSplitBoundaryInput('1530'), '15:30')
  assert.equal(formatSplitBoundaryInput('09:45'), '09:45')
  assert.equal(formatSplitBoundaryInput('09a45'), '09:45')
})

test('widok stosuje lokalną kolejność warstw i obsługę klawiatury', () => {
  const source = fs.readFileSync('src/views/grafik/GrafikRoboczyView.vue', 'utf8')
  assert.match(source, /class="app-dialog-overlay split-shift-overlay"/)
  assert.match(source, /\.split-shift-overlay\s*\{\s*z-index:\s*4000/)
  assert.match(source, /\.time-picker-overlay\{z-index:4100\}/)
  assert.match(source, /@keydown\.esc\.prevent\.stop="handleTimePickerKeydown"/)
  assert.match(source, /ref="timePickerDialog"/)
})
