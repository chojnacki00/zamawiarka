import { defineStore } from 'pinia'
import { ref } from 'vue'
import { collection, doc, getDoc, onSnapshot, setDoc, serverTimestamp } from 'firebase/firestore'
import { db } from '../firebase.js'
import { useAuthorizationStore } from './authorizationStore.js'
import { isRestaurantContextCurrent } from '../utils/restaurantDataContext.js'
import {
  normalizeEmployeeData,
  replaceEmployeeInList
} from '../utils/employeeDictionaryReferences.js'

export const useEmployeesStore = defineStore('employees', () => {
  const employees = ref([])
  const isLoading = ref(false)
  let unsubscribeEmployees = null
  let listenerUid = null
  let listenerReadyPromise = null

  const getUid = async () => (
    useAuthorizationStore().requireRestaurantId()
  )

  const fetchEmployees = async () => {
    const uid = await getUid()
    if (!uid) return []
    if (unsubscribeEmployees && listenerUid === uid) return listenerReadyPromise || employees.value

    if (unsubscribeEmployees) unsubscribeEmployees()
    listenerUid = uid
    isLoading.value = true
    listenerReadyPromise = new Promise(resolve => {
      let firstSnapshot = true
      unsubscribeEmployees = onSnapshot(
        collection(db, 'users', uid, 'employees'),
        snapshot => {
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
          console.error('Błąd pobierania pracowników:', error)
          unsubscribeEmployees = null
          listenerUid = null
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
      const normalizedEmployee = normalizeEmployeeData(employeeData, employeeRef.id)
      const storedEmployee = {
        ...normalizedEmployee,
        id: employeeRef.id,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp()
      }
      await setDoc(employeeRef, storedEmployee)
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
      await setDoc(employeeRef, {
        ...normalizedEmployee,
        id: empId,
        createdAt: currentSnapshot.data()?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp()
      }, { merge: false })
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

  const deleteEmployee = async (empId) => {
    useAuthorizationStore().requirePermission('can_manage_employees')
    const { useAccountSessionStore } = await import('./accountSessionStore.js')
    return useAccountSessionStore().removeEmployeeFromRestaurant(empId)
  }

  const clearSensitiveData = () => {
    if (unsubscribeEmployees) unsubscribeEmployees()
    unsubscribeEmployees = null
    listenerUid = null
    listenerReadyPromise = null
    employees.value = []
    isLoading.value = false
  }

  return { employees, isLoading, fetchEmployees, addEmployee, updateEmployee, deleteEmployee, clearSensitiveData }
})
