import { computed } from 'vue'
import { defineStore } from 'pinia'
import { auth } from '../firebase.js'
import { useAccountSessionStore } from './accountSessionStore.js'
import { getEmployeeFullName } from '../utils/employeeAssignments.js'
import {
  ACCESS_PRINCIPALS,
  accessContextHasAnyPermission,
  accessContextHasPermission,
  requireAccessPermission,
  requireRestaurantAccess,
  requireOwnerAccess,
  resolveAccessContext
} from '../utils/accessControl.js'

export const useAuthorizationStore = defineStore('authorization', () => {
  const accountSessionStore = useAccountSessionStore()
  const context = computed(() => resolveAccessContext({
    firebaseAuthUid:
      auth.currentUser?.uid || accountSessionStore.authUser?.uid || null,
    hasActiveAccountContext: accountSessionStore.hasActiveContext,
    membership: accountSessionStore.currentMembership,
    employee: accountSessionStore.currentEmployee,
    permissions: accountSessionStore.permissions
  }))

  const isOwner = computed(() => (
    context.value.principal === ACCESS_PRINCIPALS.OWNER
  ))
  const isEmployee = computed(() => (
    context.value.principal === ACCESS_PRINCIPALS.EMPLOYEE
  ))
  const isFirebaseEmployee = computed(() => (
    context.value.principal === ACCESS_PRINCIPALS.EMPLOYEE
  ))
  const employeeId = computed(() => context.value.employeeId)
  const permissionProfileId = computed(() => (
    context.value.principal === ACCESS_PRINCIPALS.EMPLOYEE
      ? accountSessionStore.currentMembership?.permissionProfileId || null
      : null
  ))
  const restaurantId = computed(() => context.value.restaurantId)
  const permissions = computed(() => context.value.permissions)
  const employeeNameSnapshot = computed(() => getEmployeeFullName(
    context.value.principal === ACCESS_PRINCIPALS.EMPLOYEE
      ? accountSessionStore.currentEmployee
      : null
  ) || null)

  const hasPermission = permissionKey => (
    accessContextHasPermission(context.value, permissionKey)
  )
  const hasAnyPermission = permissionKeys => (
    accessContextHasAnyPermission(context.value, permissionKeys)
  )
  const requirePermission = permissionKey => (
    requireAccessPermission(context.value, permissionKey)
  )
  const requireOwner = () => requireOwnerAccess(context.value)
  const requireRestaurantId = () => requireRestaurantAccess(context.value)

  return {
    context,
    isOwner,
    isEmployee,
    isFirebaseEmployee,
    employeeId,
    permissionProfileId,
    employeeNameSnapshot,
    restaurantId,
    permissions,
    hasPermission,
    hasAnyPermission,
    requirePermission,
    requireRestaurantId,
    requireOwner
  }
})
