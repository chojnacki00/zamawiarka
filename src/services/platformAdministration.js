import { httpsCallable } from 'firebase/functions'
import { functions } from '../firebase.js'

const callable = name => httpsCallable(functions, name, { timeout: 60_000 })

const calls = Object.freeze({
  context: callable('getPlatformAdminContext'),
  list: callable('listPlatformRestaurants'),
  create: callable('createPlatformRestaurant'),
  resend: callable('resendRestaurantOwnerInvitation'),
  setStatus: callable('setPlatformRestaurantStatus'),
  getOwnerInvitation: callable('getRestaurantOwnerInvitation'),
  acceptOwnerInvitation: callable('acceptRestaurantOwnerInvitation')
})

const data = result => result?.data || {}

export const getPlatformAdminContext = async () => data(await calls.context())
export const listPlatformRestaurants = async () => data(await calls.list())
export const createPlatformRestaurant = async payload => data(
  await calls.create(payload)
)
export const resendRestaurantOwnerInvitation = async payload => data(
  await calls.resend(payload)
)
export const setPlatformRestaurantStatus = async payload => data(
  await calls.setStatus(payload)
)
export const getRestaurantOwnerInvitation = async token => data(
  await calls.getOwnerInvitation({ token })
)
export const acceptRestaurantOwnerInvitation = async token => data(
  await calls.acceptOwnerInvitation({ token })
)

export const getPlatformAdministrationErrorMessage = error => {
  const code = String(error?.code || '')
  if (code.includes('permission-denied')) {
    return error?.message || 'Nie masz uprawnień do tej operacji.'
  }
  if (code.includes('unauthenticated')) return 'Zaloguj się ponownie.'
  if (code.includes('deadline-exceeded')) return 'Zaproszenie wygasło.'
  if (code.includes('unavailable')) return 'Brak połączenia. Spróbuj ponownie.'
  return error?.message || 'Nie udało się wykonać operacji.'
}
