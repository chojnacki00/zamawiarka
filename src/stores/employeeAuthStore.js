import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  canUseEmployeePermissionInSession,
  requireRestaurantContextId
} from '../utils/employeeIdentity.js'

export const useEmployeeAuthStore = defineStore('employeeAuth', () => {
  const currentEmployee = ref(null)
  const restaurantId = ref(null)
  const isInitialized = ref(false)
  const sessionMode = ref(null)

  const clearContext = () => {
    currentEmployee.value = null
    restaurantId.value = null
    sessionMode.value = null

    // Nie przywracamy starej sesji PIN. Usuwamy jedynie pozostawione po niej
    // identyfikatory, gdy aplikacja kończy bieżący kontekst konta.
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('gm_emp_id')
      localStorage.removeItem('gm_rest_id')
      localStorage.removeItem('gm_saved_emp_id')
      localStorage.removeItem('gm_saved_rest_id')
      localStorage.removeItem('gm_failed_attempts')
    }
  }

  const logout = () => {
    clearContext()
    isInitialized.value = true
  }

  const hasPermission = permissionKey => {
    if (!currentEmployee.value?.uprawnienia) return false

    return canUseEmployeePermissionInSession({
      permissionEnabled: currentEmployee.value.uprawnienia[permissionKey],
      sessionMode: sessionMode.value
    })
  }

  const requireRestaurantId = () => (
    requireRestaurantContextId(restaurantId.value)
  )

  const setAuthenticatedRestaurantContext = ({
    restId,
    employee = null,
    permissions = {}
  } = {}) => {
    restaurantId.value = String(restId || '').trim() || null
    currentEmployee.value = employee
      ? { ...employee, uprawnienia: { ...permissions } }
      : null
    sessionMode.value = 'firebase_account'
    isInitialized.value = true
  }

  const clearAuthenticatedRestaurantContext = () => {
    clearContext()
    isInitialized.value = true
  }

  return {
    currentEmployee,
    restaurantId,
    isInitialized,
    sessionMode,
    logout,
    hasPermission,
    requireRestaurantId,
    setAuthenticatedRestaurantContext,
    clearAuthenticatedRestaurantContext
  }
})
