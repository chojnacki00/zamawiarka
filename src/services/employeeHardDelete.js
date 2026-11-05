import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch
} from 'firebase/firestore'
import { db } from '../firebase.js'
import { removeEmployeeCurrentData } from '../utils/employeeDataCleanup.js'
import {
  buildScheduleEmployeeProjection,
  withScheduleEmployeeFields
} from '../utils/scheduleEmployeeProjection.js'

const BATCH_SIZE = 400

const deleteDocumentSnapshots = async (firestore, snapshots) => {
  for (let start = 0; start < snapshots.length; start += BATCH_SIZE) {
    const batch = writeBatch(firestore)
    snapshots.slice(start, start + BATCH_SIZE).forEach(snapshot => {
      batch.delete(snapshot.ref)
    })
    await batch.commit()
  }
}

const getEmployeeMembershipSnapshot = async ({
  firestore,
  restaurantId,
  employeeId
}) => {
  const snapshot = await getDocs(query(
    collection(firestore, 'restaurants', restaurantId, 'members'),
    where('employeeId', '==', employeeId)
  ))
  if (snapshot.size > 1) {
    throw new Error('Pracownik ma niespójne dane dostępu do restauracji.')
  }
  return snapshot.empty ? null : snapshot.docs[0]
}

const assertEmployeeMembership = ({
  membershipSnapshot,
  restaurantId,
  employeeId
}) => {
  if (!membershipSnapshot) return
  const membership = membershipSnapshot.data()
  if (
    membership.restaurantId !== restaurantId ||
    membership.employeeId !== employeeId ||
    membership.role !== 'employee'
  ) {
    throw new Error('Nie można usunąć dostępu tego pracownika.')
  }
}

const blockEmployeeDeletion = async ({
  firestore,
  employeeRef,
  scheduleEmployeeRef,
  employeeSnapshot,
  membershipSnapshot,
  restaurantId,
  employeeId
}) => {
  assertEmployeeMembership({
    membershipSnapshot,
    restaurantId,
    employeeId
  })
  const batch = writeBatch(firestore)
  let hasWrites = false

  if (employeeSnapshot.exists()) {
    const updatedAt = serverTimestamp()
    const employeeUpdate = {
      aktywny: false,
      deletionPending: true,
      deletionStartedAt: serverTimestamp(),
      updatedAt
    }
    const nextEmployee = withScheduleEmployeeFields({
      ...employeeSnapshot.data(),
      ...employeeUpdate
    })
    batch.update(employeeRef, {
      ...employeeUpdate,
      schedulePositionIds: nextEmployee.schedulePositionIds,
      scheduleCompetencyStars: nextEmployee.scheduleCompetencyStars
    })
    batch.set(
      scheduleEmployeeRef,
      buildScheduleEmployeeProjection(nextEmployee, employeeRef.id, {
        updatedAt
      }),
      { merge: false }
    )
    hasWrites = true
  }
  if (membershipSnapshot) {
    batch.update(membershipSnapshot.ref, { status: 'blocked' })
    hasWrites = true
  }
  if (hasWrites) await batch.commit()
}

const removeMembershipSessions = async ({
  firestore,
  membershipSnapshot
}) => {
  if (!membershipSnapshot) return 0
  const sessions = await getDocs(collection(
    firestore,
    membershipSnapshot.ref.path,
    'deviceSessions'
  ))
  await deleteDocumentSnapshots(firestore, sessions.docs)
  return sessions.size
}

const removeInvitationBundle = async ({
  firestore,
  restaurantId,
  employeeId,
  tokenHash,
  slotId
}) => {
  const privateRef = doc(firestore, 'identityInvitations', tokenHash)
  const publicRef = doc(firestore, 'activationInvitations', tokenHash)
  const slotRef = doc(
    firestore,
    'restaurants',
    restaurantId,
    'identityInvitationSlots',
    slotId || `${restaurantId}__${employeeId}`
  )

  await runTransaction(firestore, async transaction => {
    const [privateSnapshot, publicSnapshot, slotSnapshot] =
      await Promise.all([
        transaction.get(privateRef),
        transaction.get(publicRef),
        transaction.get(slotRef)
      ])
    if (privateSnapshot.exists()) {
      const invitation = privateSnapshot.data()
      if (
        invitation.restaurantId !== restaurantId ||
        invitation.employeeId !== employeeId
      ) {
        throw new Error('Zaproszenie nie należy do usuwanego pracownika.')
      }
      transaction.delete(privateRef)
    }
    if (publicSnapshot.exists()) transaction.delete(publicRef)
    if (
      slotSnapshot.exists() &&
      slotSnapshot.data().employeeId === employeeId &&
      slotSnapshot.data().restaurantId === restaurantId
    ) transaction.delete(slotRef)
  })
}

const removeEmployeeInvitations = async ({
  firestore,
  restaurantId,
  employeeId
}) => {
  const invitations = await getDocs(query(
    collection(firestore, 'identityInvitations'),
    where('restaurantId', '==', restaurantId),
    where('employeeId', '==', employeeId)
  ))

  for (const invitationSnapshot of invitations.docs) {
    await removeInvitationBundle({
      firestore,
      restaurantId,
      employeeId,
      tokenHash: invitationSnapshot.id,
      slotId: invitationSnapshot.data().slotId
    })
  }

  const defaultSlotRef = doc(
    firestore,
    'restaurants',
    restaurantId,
    'identityInvitationSlots',
    `${restaurantId}__${employeeId}`
  )
  const remainingSlot = await getDoc(defaultSlotRef)
  if (remainingSlot.exists()) {
    await removeInvitationBundle({
      firestore,
      restaurantId,
      employeeId,
      tokenHash: remainingSlot.data().tokenHash,
      slotId: remainingSlot.id
    })
  }

  return invitations.size
}

export const runEmployeeHardDeletePlan = async steps => {
  const result = {}
  for (const [name, operation] of steps) {
    result[name] = await operation()
  }
  return result
}

export const hardDeleteEmployeeFromRestaurant = async ({
  firestore = db,
  restaurantId,
  employeeId
}) => {
  const normalizedRestaurantId = String(restaurantId || '').trim()
  const normalizedEmployeeId = String(employeeId || '').trim()
  if (!normalizedRestaurantId || !normalizedEmployeeId) {
    throw new Error('Brak danych pracownika lub restauracji.')
  }

  const employeeRef = doc(
    firestore,
    'users',
    normalizedRestaurantId,
    'employees',
    normalizedEmployeeId
  )
  const scheduleEmployeeRef = doc(
    firestore,
    'users',
    normalizedRestaurantId,
    'scheduleEmployees',
    normalizedEmployeeId
  )
  const [employeeSnapshot, membershipSnapshot] = await Promise.all([
    getDoc(employeeRef),
    getEmployeeMembershipSnapshot({
      firestore,
      restaurantId: normalizedRestaurantId,
      employeeId: normalizedEmployeeId
    })
  ])
  return runEmployeeHardDeletePlan([
    ['blocked', () => blockEmployeeDeletion({
      firestore,
      employeeRef,
      scheduleEmployeeRef,
      employeeSnapshot,
      membershipSnapshot,
      restaurantId: normalizedRestaurantId,
      employeeId: normalizedEmployeeId
    })],
    ['removedDevices', () => removeMembershipSessions({
      firestore,
      membershipSnapshot
    })],
    ['removedInvitations', () => removeEmployeeInvitations({
      firestore,
      restaurantId: normalizedRestaurantId,
      employeeId: normalizedEmployeeId
    })],
    ['currentData', () => removeEmployeeCurrentData({
      firestore,
      restaurantId: normalizedRestaurantId,
      employeeId: normalizedEmployeeId
    })],
    ['removedMembership', async () => {
      if (!membershipSnapshot) return false
      await deleteDoc(membershipSnapshot.ref)
      return true
    }],
    ['removedEmployee', async () => {
      const batch = writeBatch(firestore)
      batch.delete(scheduleEmployeeRef)
      batch.delete(employeeRef)
      await batch.commit()
      return employeeSnapshot.exists()
    }]
  ])
}
