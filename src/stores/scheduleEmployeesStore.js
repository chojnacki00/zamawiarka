import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  collection,
  onSnapshot
} from 'firebase/firestore'
import { db } from '../firebase.js'
import { useAuthorizationStore } from './authorizationStore.js'
import { isRestaurantContextCurrent } from '../utils/restaurantDataContext.js'
import { isPermissionDeniedError } from '../utils/accountAccessUx.js'
import {
  assertScheduleEmployeeProjectionFields,
  normalizeScheduleEmployeeProjection
} from '../utils/scheduleEmployeeProjection.js'

export const SCHEDULE_EMPLOYEES_NOT_PREPARED =
  'schedule-employees/not-prepared'

export const useScheduleEmployeesStore = defineStore(
  'scheduleEmployees',
  () => {
    const employees = ref([])
    const isLoading = ref(false)
    const error = ref('')
    let unsubscribeEmployees = null
    let listenerRestaurantId = null
    let listenerReadyPromise = null
    let listenerGeneration = 0

    const stopListener = () => {
      listenerGeneration += 1
      if (unsubscribeEmployees) unsubscribeEmployees()
      unsubscribeEmployees = null
      listenerRestaurantId = null
      listenerReadyPromise = null
    }

    const clearSensitiveData = () => {
      stopListener()
      employees.value = []
      isLoading.value = false
      error.value = ''
    }

    const fetchEmployees = async () => {
      const authorizationStore = useAuthorizationStore()
      const restaurantId = authorizationStore.requireRestaurantId()
      if (!authorizationStore.hasAnyPermission([
        'can_manage_schedule',
        'can_manage_employees'
      ])) {
        clearSensitiveData()
        throw new Error(
          'Nie masz uprawnienia do danych pracowników Grafiku.'
        )
      }
      if (
        unsubscribeEmployees &&
        listenerRestaurantId === restaurantId
      ) return listenerReadyPromise || employees.value

      stopListener()
      const generation = listenerGeneration
      listenerRestaurantId = restaurantId
      isLoading.value = true
      error.value = ''

      listenerReadyPromise = new Promise((resolve, reject) => {
        let firstSnapshot = true
        unsubscribeEmployees = onSnapshot(
          collection(db, 'users', restaurantId, 'scheduleEmployees'),
          snapshot => {
            if (
              generation !== listenerGeneration ||
              !isRestaurantContextCurrent(
                restaurantId,
                useAuthorizationStore().restaurantId
              )
            ) return
            try {
              const nextEmployees = snapshot.docs.map(documentSnapshot => {
                const projection = documentSnapshot.data()
                assertScheduleEmployeeProjectionFields(projection)
                return normalizeScheduleEmployeeProjection(
                  projection,
                  documentSnapshot.id
                )
              })
              employees.value = nextEmployees
              error.value = ''
              isLoading.value = false
              if (firstSnapshot) {
                firstSnapshot = false
                resolve(nextEmployees)
              }
            } catch (caughtError) {
              clearSensitiveData()
              error.value = caughtError.message
              if (firstSnapshot) {
                firstSnapshot = false
                reject(caughtError)
              }
            }
          },
          caughtError => {
            if (generation !== listenerGeneration) return
            const permissionDenied = isPermissionDeniedError(caughtError)
            stopListener()
            employees.value = []
            isLoading.value = false
            error.value = permissionDenied
              ? 'Utracono dostęp do danych pracowników Grafiku.'
              : 'Nie udało się pobrać danych pracowników Grafiku.'
            if (firstSnapshot) {
              firstSnapshot = false
              reject(caughtError)
            }
          }
        )
      })

      return listenerReadyPromise
    }

    return {
      employees,
      isLoading,
      error,
      fetchEmployees,
      clearSensitiveData
    }
  }
)
