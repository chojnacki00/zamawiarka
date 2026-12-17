import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  where,
  writeBatch
} from 'firebase/firestore'
import { db } from '../firebase.js'
import { useAuthorizationStore } from './authorizationStore.js'
import { isRestaurantContextCurrent } from '../utils/restaurantDataContext.js'
import {
  normalizeEmployeeData,
  replaceEmployeeInList
} from '../utils/employeeDictionaryReferences.js'
import { isPermissionDeniedError } from '../utils/accountAccessUx.js'
import {
  buildScheduleEmployeeProjection,
  withScheduleEmployeeFields
} from '../utils/scheduleEmployeeProjection.js'

export const useEmployeesStore = defineStore('employees', () => {
  const employees = ref([])
  const isLoading = ref(false)
  let unsubscribeEmployees = null
  let listenerUid = null
  let listenerReadyPromise = null
  let listenerGeneration = 0

  const getUid = async () => (
    useAuthorizationStore().requireRestaurantId()
  )

  const fetchEmployees = async () => {
    const uid = await getUid()
    if (!uid) return []
    if (unsubscribeEmployees && listenerUid === uid) return listenerReadyPromise || employees.value

    listenerGeneration += 1
    if (unsubscribeEmployees) unsubscribeEmployees()
    const generation = listenerGeneration
    listenerUid = uid
    isLoading.value = true
    listenerReadyPromise = new Promise(resolve => {
      let firstSnapshot = true
      unsubscribeEmployees = onSnapshot(
        collection(db, 'users', uid, 'employees'),
        snapshot => {
          if (generation !== listenerGeneration) return
          if (!isRestaurantContextCurrent(uid, useAuthorizationStore().restaurantId)) {
            if (firstSnapshot) {
              firstSnapshot = false
              isLoading.value = false
              resolve(employees.value)
            }
            return
          }
          employees.value = snapshot.docs.map(employeeSnapshot => normalizeEmployeeData(
            employeeSnapshot.data(),
            employeeSnapshot.id,
            { includeDictionaryReferences: true }
          ))
          if (firstSnapshot) {
            firstSnapshot = false
            isLoading.value = false
            resolve(employees.value)
          }
        },
        error => {
          if (generation !== listenerGeneration) return
          console.error('Błąd pobierania pracowników:', error)
          if (isPermissionDeniedError(error)) employees.value = []
          unsubscribeEmployees = null
          listenerUid = null
          listenerReadyPromise = null
          isLoading.value = false
          if (firstSnapshot) {
            firstSnapshot = false
            resolve(employees.value)
          }
        }
      )
    })
    return listenerReadyPromise
  }

  const addEmployee = async (employeeData) => {
    useAuthorizationStore().requirePermission('can_manage_employees')
    const uid = await getUid()
    if (!uid) return null
    try {
      const employeeRef = doc(collection(db, 'users', uid, 'employees'))
      const scheduleEmployeeRef = doc(
        db,
        'users',
        uid,
        'scheduleEmployees',
        employeeRef.id
      )
      const normalizedEmployee = normalizeEmployeeData(employeeData, employeeRef.id)
      const updatedAt = serverTimestamp()
      const storedEmployee = withScheduleEmployeeFields({
        ...normalizedEmployee,
        id: employeeRef.id,
        createdAt: serverTimestamp(),
        updatedAt
      })
      const batch = writeBatch(db)
      batch.set(employeeRef, storedEmployee)
      batch.set(
        scheduleEmployeeRef,
        buildScheduleEmployeeProjection(storedEmployee, employeeRef.id, {
          updatedAt
        })
      )
      await batch.commit()
      const newEmployee = normalizeEmployeeData(
        normalizedEmployee,
        employeeRef.id,
        { includeDictionaryReferences: true }
      )
      employees.value = replaceEmployeeInList(employees.value, newEmployee)
      return newEmployee
    } catch (error) { throw error }
  }

  const updateEmployee = async (empId, updatedData) => {
    useAuthorizationStore().requirePermission('can_manage_employees')
    const uid = await getUid()
    if (!uid) return
    try {
      const employeeRef = doc(db, 'users', uid, 'employees', empId)
      const scheduleEmployeeRef = doc(
        db,
        'users',
        uid,
        'scheduleEmployees',
        empId
      )
      const currentSnapshot = await getDoc(employeeRef)
      const normalizedEmployee = normalizeEmployeeData(updatedData, empId)
      const wasActive = currentSnapshot.data()?.aktywny !== false
      if (wasActive !== normalizedEmployee.aktywny) {
        const { useAccountSessionStore } = await import('./accountSessionStore.js')
        await useAccountSessionStore().setEmployeeAccountActive({
          employeeId: empId,
          active: normalizedEmployee.aktywny
        })
      }

      const membershipsSnapshot = await getDocs(query(
        collection(db, 'restaurants', uid, 'members'),
        where('employeeId', '==', empId)
      ))
      if (membershipsSnapshot.size > 1) {
        throw new Error(
          'Pracownik ma niespójne dane dostępu do restauracji.'
        )
      }

      const batch = writeBatch(db)
      const updatedAt = serverTimestamp()
      const storedEmployee = withScheduleEmployeeFields({
        ...normalizedEmployee,
        id: empId,
        createdAt: currentSnapshot.data()?.createdAt || serverTimestamp(),
        updatedAt
      })
      batch.set(employeeRef, storedEmployee, { merge: false })
      batch.set(
        scheduleEmployeeRef,
        buildScheduleEmployeeProjection(storedEmployee, empId, { updatedAt }),
        { merge: false }
      )
      if (!membershipsSnapshot.empty) {
        batch.update(membershipsSnapshot.docs[0].ref, {
          permissionProfileId:
            normalizedEmployee.permissionProfileId || null
        })
      }
      await batch.commit()

      employees.value = replaceEmployeeInList(
        employees.value,
        normalizeEmployeeData(
          normalizedEmployee,
          empId,
          { includeDictionaryReferences: true }
        )
      )
    } catch (error) { throw error }
  }

  const updateEmployeePermissionProfile = async (
    empId,
    permissionProfileId
  ) => {
    const authorizationStore = useAuthorizationStore()
    authorizationStore.requirePermission('can_manage_employees')
    const uid = await getUid()
    if (!uid || !empId) return

    const employeeRef = doc(db, 'users', uid, 'employees', empId)
    const membershipsSnapshot = await getDocs(query(
      collection(db, 'restaurants', uid, 'members'),
      where('employeeId', '==', empId)
    ))
    if (membershipsSnapshot.size > 1) {
      throw new Error('Pracownik ma niespójne dane dostępu do restauracji.')
    }

    const normalizedProfileId = String(permissionProfileId || '').trim() || null
    const batch = writeBatch(db)
    batch.update(employeeRef, { permissionProfileId: normalizedProfileId })
    if (!membershipsSnapshot.empty) {
      batch.update(membershipsSnapshot.docs[0].ref, {
        permissionProfileId: normalizedProfileId
      })
    }
    await batch.commit()

    const currentEmployee = employees.value.find(employee => employee.id === empId)
    if (currentEmployee) {
      employees.value = replaceEmployeeInList(employees.value, {
        ...currentEmployee,
        permissionProfileId: normalizedProfileId
      })
    }
  }

  const deleteEmployee = async (empId) => {
    useAuthorizationStore().requirePermission('can_manage_employees')
    const { useAccountSessionStore } = await import('./accountSessionStore.js')
    return useAccountSessionStore().removeEmployeeFromRestaurant(empId)
  }

  const clearSensitiveData = () => {
    listenerGeneration += 1
    if (unsubscribeEmployees) unsubscribeEmployees()
    unsubscribeEmployees = null
    listenerUid = null
    listenerReadyPromise = null
    employees.value = []
    isLoading.value = false
  }

  return {
    employees,
    isLoading,
    fetchEmployees,
    addEmployee,
    updateEmployee,
    updateEmployeePermissionProfile,
    deleteEmployee,
    clearSensitiveData
  }
})
