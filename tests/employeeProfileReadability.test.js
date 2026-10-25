import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'
import {
  getSchedulePositionColorOption
} from '../src/utils/schedulePositionColors.js'

test('profil pracownika wyróżnia stanowiska, grupy i profil uprawnień bez zmiany pól', async () => {
  const source = await readFile(new URL(
    '../src/views/UstawieniaZespoluView.vue',
    import.meta.url
  ), 'utf8')

  assert.match(source, /class="assignment-position-name"/u)
  assert.match(source, /:style="getPositionNameStyle\(assignment\.positionId\)"/u)
  assert.match(source, /getSchedulePositionColorOption/u)
  assert.match(source, /color: color\.textColor/u)
  assert.match(source, /backgroundColor: color\.value/u)
  assert.match(source, /class="employee-group-name"/u)
  assert.match(source, /\.employee-group-name \{ color: #1d4ed8; \}/u)
  assert.match(source, /class="form-field permission-profile-field"/u)
  assert.match(source, /\.permission-profile-field[^}]*background: #eff6ff/u)
})

test('jasny kolor stanowiska ma przypisany ciemny, czytelny kolor tekstu', () => {
  assert.deepEqual(getSchedulePositionColorOption('#FDE68A'), {
    value: '#FDE68A',
    label: 'Żółty',
    textColor: '#78350F'
  })
})
