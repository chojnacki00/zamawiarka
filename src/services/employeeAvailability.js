import { httpsCallable } from 'firebase/functions'
import { functions } from '../firebase.js'

const saveEmployeeAvailabilityCallable = httpsCallable(
  functions,
  'saveEmployeeAvailability',
  { timeout: 30000 }
)

export const saveEmployeeAvailability = async ({
  restaurantId,
  entries
}) => {
  const response = await saveEmployeeAvailabilityCallable({
    restaurantId,
    entries
  })
  return response.data
}
