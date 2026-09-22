import {
  collection,
  getDocs,
  query,
  where,
  writeBatch
} from 'firebase/firestore'
import { db } from '../firebase.js'

const BATCH_SIZE = 400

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
