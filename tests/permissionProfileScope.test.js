import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  getEmployeePermissionAssignmentRestriction,
  getPermissionProfileManagementRestriction,
  permissionMapIsWithinScope,
  permissionProfileIsWithinScope
} from '../src/utils/permissionProfileScope.js'

const actorPermissions = {
  can_manage_roles: true,
  can_manage_employees: true,
  can_view_schedule: true
}

test('zakres profilu porównuje rzeczywiste uprawnienia, a nie nazwę lub liczbę pól', () => {
  assert.equal(permissionMapIsWithinScope({
    can_manage_roles: true,
    can_view_schedule: true
  }, actorPermissions), true)
  assert.equal(permissionMapIsWithinScope({
    can_edit_products: true
  }, actorPermissions), false)
  assert.equal(permissionMapIsWithinScope({
    unknown_permission: false
  }, actorPermissions), false)
  assert.equal(permissionProfileIsWithinScope({
    id: 'profile-a',
    nazwa: 'Dowolna nazwa',
    uprawnienia: { can_manage_employees: true }
  }, actorPermissions), true)
})

test('pracownik nie edytuje własnego profilu ani profilu spoza swojego zakresu', () => {
  assert.equal(getPermissionProfileManagementRestriction({
    actorProfileId: 'shared-profile',
    actorPermissions,
    profile: {
      id: 'shared-profile',
      uprawnienia: { can_manage_roles: true }
    }
  }), 'Nie możesz edytować profilu, który jest Ci przypisany.')

  assert.equal(getPermissionProfileManagementRestriction({
    actorProfileId: 'actor-profile',
    actorPermissions,
    profile: {
      id: 'strong-profile',
      uprawnienia: { can_edit_products: true }
    }
  }), 'Ten profil zawiera uprawnienia, których nie posiadasz. Nie możesz go zmieniać.')

  assert.equal(getPermissionProfileManagementRestriction({
    actorProfileId: 'actor-profile',
    actorPermissions,
    profile: {
      id: 'narrow-profile',
      uprawnienia: { can_view_schedule: true }
    }
  }), '')
})

test('pole przypisania blokuje własne konto i silniejszy bieżący profil', () => {
  assert.equal(getEmployeePermissionAssignmentRestriction({
    actorEmployeeId: 'employee-self',
    targetEmployeeId: 'employee-self',
    currentProfileId: 'actor-profile',
    currentProfile: {
      id: 'actor-profile',
      uprawnienia: actorPermissions
    },
    actorPermissions
  }), 'Nie możesz zmienić własnego profilu uprawnień.')

  assert.equal(getEmployeePermissionAssignmentRestriction({
    actorEmployeeId: 'employee-self',
    targetEmployeeId: 'employee-other',
    currentProfileId: 'strong-profile',
    currentProfile: {
      id: 'strong-profile',
      uprawnienia: { can_edit_products: true }
    },
    actorPermissions
  }), 'Ten profil zawiera uprawnienia, których nie posiadasz. Nie możesz go zmieniać.')

  assert.equal(getEmployeePermissionAssignmentRestriction({
    isOwner: true,
    actorEmployeeId: null,
    targetEmployeeId: 'employee-other',
    currentProfileId: 'strong-profile',
    currentProfile: null,
    actorPermissions: {}
  }), '')
})

test('widoki zachowują silniejszy profil przy zwykłej edycji i pokazują wymagane komunikaty', async () => {
  const [teamView, profilesView, permissionsSource] = await Promise.all([
    readFile(new URL('../src/views/UstawieniaZespoluView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/views/UstawieniaProfiliView.vue', import.meta.url), 'utf8'),
    readFile(new URL('../src/config/permissions.js', import.meta.url), 'utf8')
  ])

  assert.match(teamView, /:disabled="isPermissionProfileSelectionLocked"/u)
  assert.match(teamView, /\? originalPermissionProfileId/u)
  assert.match(teamView, /getEmployeePermissionAssignmentRestriction/u)
  assert.match(profilesView, /getPermissionProfileManagementRestriction/u)
  assert.match(profilesView, /profileActionMessage/u)
  assert.match(permissionsSource, /Pozwala tworzyć i edytować profile w zakresie własnych uprawnień/u)
})
