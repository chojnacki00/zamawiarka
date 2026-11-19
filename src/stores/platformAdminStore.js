import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { getPlatformAdminContext } from '../services/platformAdministration.js'

export const usePlatformAdminStore = defineStore('platformAdmin', () => {
  const authUid = ref(null)
  const status = ref('unknown')
  const isLoading = ref(false)
  let pending = null

  const isPlatformAdmin = computed(() => status.value === 'active')

  const clear = () => {
    authUid.value = null
    status.value = 'unknown'
    isLoading.value = false
    pending = null
  }

  const initializeForUser = async user => {
    const uid = String(user?.uid || '').trim()
    if (!uid) {
      clear()
      status.value = 'inactive'
      return false
    }
    if (uid === authUid.value && status.value !== 'unknown') {
      return isPlatformAdmin.value
    }
    if (pending && uid === authUid.value) return pending

    authUid.value = uid
    status.value = 'checking'
    isLoading.value = true
    pending = getPlatformAdminContext()
      .then(result => {
        status.value = result.isPlatformAdmin === true ? 'active' : 'inactive'
        return isPlatformAdmin.value
      })
      .catch(error => {
        status.value = String(error?.code || '').includes('permission-denied')
          ? 'inactive'
          : 'error'
        return false
      })
      .finally(() => {
        isLoading.value = false
        pending = null
      })
    return pending
  }

  return {
    authUid,
    status,
    isLoading,
    isPlatformAdmin,
    clear,
    initializeForUser
  }
})
