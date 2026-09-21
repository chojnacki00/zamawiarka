import {
  collection,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch
} from 'firebase/firestore'
import { db } from '../firebase.js'

const BATCH_SIZE = 400
const HISTORY_TRANSACTION_SIZE = 100

const commitOperations = async (firestore, operations) => {
  for (let start = 0; start < operations.length; start += BATCH_SIZE) {
    const batch = writeBatch(firestore)
    operations.slice(start, start + BATCH_SIZE).forEach(operation => {
      if (operation.type === 'delete') batch.delete(operation.ref)
      else batch.update(operation.ref, operation.data)
    })
    await batch.commit()
  }
}

export const addMissingEmployeeSnapshots = (
  shifts,
  employeeNamesById
) => {
  let changed = false
  const nextShifts = (Array.isArray(shifts) ? shifts : []).map(shift => {
    const employeeName = employeeNamesById.get(shift?.employeeId)
    const currentSnapshot = String(
      shift?.employeeNameSnapshot || ''
    ).trim()

    if (!employeeName || currentSnapshot) return shift

    changed = true
    return {
      ...shift,
      employeeNameSnapshot: employeeName
    }
  })

  return { shifts: nextShifts, changed }
}

export const buildScheduleActorSnapshotUpdate = (
  schedule,
  employeeNamesById
) => {
  const update = {}
  const actorFields = [
    ['createdByEmployeeId', 'createdByEmployeeNameSnapshot'],
    ['publishedByEmployeeId', 'publishedByEmployeeNameSnapshot'],
    ['lastPublishedByEmployeeId', 'lastPublishedByEmployeeNameSnapshot']
  ]

  actorFields.forEach(([employeeIdField, snapshotField]) => {
    const employeeName = employeeNamesById.get(schedule?.[employeeIdField])
    if (
      employeeName &&
      !String(schedule?.[snapshotField] || '').trim()
    ) update[snapshotField] = employeeName
  })

  const continuity = schedule?.continuity
  const continuityEmployeeName = employeeNamesById.get(
    continuity?.warningAcknowledgedBy
  )
  if (
    continuityEmployeeName &&
    !String(
      continuity?.warningAcknowledgedByNameSnapshot || ''
    ).trim()
  ) {
    update.continuity = {
      ...continuity,
      warningAcknowledgedByNameSnapshot: continuityEmployeeName
    }
  }

  return update
}

const getHistoryDocumentUpdate = ({
  data,
  shiftFields,
  employeeNamesById,
  includeActors = false
}) => {
  const update = {}

  shiftFields.forEach(field => {
    const result = addMissingEmployeeSnapshots(
      data?.[field],
      employeeNamesById
    )
    if (result.changed) update[field] = result.shifts
  })

  if (includeActors) {
    Object.assign(
      update,
      buildScheduleActorSnapshotUpdate(data, employeeNamesById)
    )
  }

  return update
}

const secureHistoryDocuments = async ({
  firestore,
  documents,
  shiftFields = [],
  employeeNamesById,
  includeActors = false
}) => {
  const documentsToUpdate = documents.filter(documentSnapshot => (
    Object.keys(getHistoryDocumentUpdate({
      data: documentSnapshot.data(),
      shiftFields,
      employeeNamesById,
      includeActors
    })).length > 0
  ))
  let changedDocuments = 0

  for (
    let start = 0;
    start < documentsToUpdate.length;
    start += HISTORY_TRANSACTION_SIZE
  ) {
    const chunk = documentsToUpdate.slice(
      start,
      start + HISTORY_TRANSACTION_SIZE
    )
    const changedInTransaction = await runTransaction(
      firestore,
      async transaction => {
        const currentSnapshots = []

        for (const documentSnapshot of chunk) {
          currentSnapshots.push(
            await transaction.get(documentSnapshot.ref)
          )
        }

        let transactionChanges = 0
        currentSnapshots.forEach(currentSnapshot => {
          if (!currentSnapshot.exists()) return

          const update = getHistoryDocumentUpdate({
            data: currentSnapshot.data(),
            shiftFields,
            employeeNamesById,
            includeActors
          })
          if (!Object.keys(update).length) return

          transaction.update(currentSnapshot.ref, {
            ...update,
            updatedAt: serverTimestamp()
          })
          transactionChanges += 1
        })
        return transactionChanges
      }
    )
    changedDocuments += changedInTransaction
  }

  return changedDocuments
}

const historyContainsMissingEmployeeSnapshot = ({
  data,
  shiftFields,
  employeeId
}) => shiftFields.some(field => (
  (Array.isArray(data?.[field]) ? data[field] : []).some(shift => (
    shift?.employeeId === employeeId &&
    !String(shift?.employeeNameSnapshot || '').trim()
  ))
))

export const secureEmployeeScheduleHistory = async ({
  firestore = db,
  restaurantId,
  employeeId,
  employeeName = null
}) => {
  const normalizedEmployeeId = String(employeeId || '').trim()
  const normalizedEmployeeName = String(employeeName || '').trim()
  if (!restaurantId || !normalizedEmployeeId) {
    throw new Error('Brak danych pracownika lub restauracji.')
  }

  const collectionRef = name => collection(
    firestore,
    'users',
    restaurantId,
    name
  )
  const [scheduleDays, publicDays, schedules] = await Promise.all([
    getDocs(collectionRef('grafik_dni')),
    getDocs(collectionRef('grafik_opublikowane_dni')),
    getDocs(collectionRef('grafiki'))
  ])
  const historyGroups = [
    {
      documents: scheduleDays.docs,
      shiftFields: ['workingShifts', 'publishedShifts'],
      includeActors: false
    },
    {
      documents: publicDays.docs,
      shiftFields: ['shifts'],
      includeActors: false
    },
    {
      documents: schedules.docs,
      shiftFields: [],
      includeActors: true
    }
  ]

  if (!normalizedEmployeeName) {
    const hasMissingSnapshot = historyGroups.some(group => (
      group.documents.some(documentSnapshot => {
        const data = documentSnapshot.data()
        if (historyContainsMissingEmployeeSnapshot({
          data,
          shiftFields: group.shiftFields,
          employeeId: normalizedEmployeeId
        })) return true

        if (!group.includeActors) return false
        const names = new Map([[normalizedEmployeeId, '__missing__']])
        return Object.keys(
          buildScheduleActorSnapshotUpdate(data, names)
        ).length > 0
      })
    ))
    if (hasMissingSnapshot) {
      const error = new Error(
        'Nie można zabezpieczyć historii bez nazwy pracownika. Usuwanie zostało przerwane.'
      )
      error.code = 'employee-delete/history-name-missing'
      throw error
    }
    return { scheduleDays: 0, publicDays: 0, schedules: 0 }
  }

  const employeeNamesById = new Map([
    [normalizedEmployeeId, normalizedEmployeeName]
  ])
  const [changedScheduleDays, changedPublicDays, changedSchedules] =
    await Promise.all(historyGroups.map(group => (
      secureHistoryDocuments({
        firestore,
        ...group,
        employeeNamesById
      })
    )))

  return {
    scheduleDays: changedScheduleDays,
    publicDays: changedPublicDays,
    schedules: changedSchedules
  }
}

export const removeEmployeeCurrentData = async ({
  firestore = db,
  restaurantId,
  employeeId
}) => {
  const collectionRef = name => collection(
    firestore,
    'users',
    restaurantId,
    name
  )
  const [availabilitySnapshot, pairingByEmployeeId, pairingByEmpId] =
    await Promise.all([
      getDocs(query(
        collectionRef('grafik_dyspozycyjnosc'),
        where('employeeId', '==', employeeId)
      )),
      getDocs(query(
        collection(firestore, 'pairing_codes'),
        where('companyUid', '==', restaurantId),
        where('employeeId', '==', employeeId)
      )),
      getDocs(query(
        collection(firestore, 'pairing_codes'),
        where('companyUid', '==', restaurantId),
        where('empId', '==', employeeId)
      ))
    ])
  const operationsByPath = new Map()

  availabilitySnapshot.docs.forEach(snapshot => {
    operationsByPath.set(snapshot.ref.path, {
      type: 'delete',
      ref: snapshot.ref
    })
  })
  ;[...pairingByEmployeeId.docs, ...pairingByEmpId.docs]
    .forEach(snapshot => {
      operationsByPath.set(snapshot.ref.path, {
        type: 'delete',
        ref: snapshot.ref
      })
    })

  await commitOperations(firestore, [...operationsByPath.values()])
  return {
    availability: availabilitySnapshot.size,
    pairingCodes: operationsByPath.size - availabilitySnapshot.size
  }
}
