import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import {
  getPasswordRequirementState,
  passwordMeetsRequirements
} from '../src/utils/passwordRequirements.js'

test('wymagania hasła rozróżniają wszystkie pięć warunków', () => {
  assert.deepEqual(getPasswordRequirementState('Abcdef1!'), {
    minimumLength: true,
    lowercase: true,
    uppercase: true,
    number: true,
    specialCharacter: true
  })

  assert.deepEqual(getPasswordRequirementState('abcdefgh'), {
    minimumLength: true,
    lowercase: true,
    uppercase: false,
    number: false,
    specialCharacter: false
  })
  assert.equal(passwordMeetsRequirements('Abcdef1!'), true)
  assert.equal(passwordMeetsRequirements('Abcdef12'), false)
  assert.equal(passwordMeetsRequirements('ABCDEF1!'), false)
  assert.equal(passwordMeetsRequirements('abcdef1!'), false)
  assert.equal(passwordMeetsRequirements('Abcdefg!'), false)
  assert.equal(passwordMeetsRequirements('Ab1!'), false)
})

test('lista znaków specjalnych odpowiada polityce Firebase', () => {
  for (const specialCharacter of ['!', '@', '#', '%', '&', '/', '\\', '-', '_', '~']) {
    assert.equal(
      passwordMeetsRequirements(`Abcdef1${specialCharacter}`),
      true,
      `Znak ${specialCharacter} powinien spełniać wymaganie.`
    )
  }
  assert.equal(passwordMeetsRequirements('Abcdef1='), false)
})

test('wymagania są widoczne przy każdym ustawianiu nowego hasła', async () => {
  const [employeeActivation, ownerActivation, resetView, component] = await Promise.all([
    readFile('src/views/ActivationView.vue', 'utf8'),
    readFile('src/views/RestaurantOwnerActivationView.vue', 'utf8'),
    readFile('src/views/EmailActionView.vue', 'utf8'),
    readFile('src/components/common/PasswordRequirements.vue', 'utf8')
  ])

  for (const source of [employeeActivation, ownerActivation, resetView]) {
    assert.match(source, /<PasswordRequirements/)
  }
  for (const text of [
    'minimum 8 znaków',
    'małą literę',
    'wielką literę',
    'cyfrę',
    'znak specjalny'
  ]) assert.match(component, new RegExp(text))
})
