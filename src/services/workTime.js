import { httpsCallable } from 'firebase/functions'
import { functions } from '../firebase.js'

const CALLABLE_TIMEOUT = 30000

const getStateCallable = httpsCallable(
  functions,
  'getOwnWorkTimeState',
  { timeout: CALLABLE_TIMEOUT }
)
const shortcutContextCallable = httpsCallable(
  functions,
  'getWorkTimeShortcutContext',
  { timeout: CALLABLE_TIMEOUT }
)
const createQrCodeCallable = httpsCallable(
  functions,
  'createWorkTimeQrCode',
  { timeout: CALLABLE_TIMEOUT }
)
const listEmployeesCallable = httpsCallable(
  functions,
  'listWorkTimeEmployees',
  { timeout: CALLABLE_TIMEOUT }
)
const listOpenEntriesCallable = httpsCallable(
  functions,
  'listOpenWorkTimeEntries',
  { timeout: CALLABLE_TIMEOUT }
)
const startCallable = httpsCallable(
  functions,
  'startOwnWorkTime',
  { timeout: CALLABLE_TIMEOUT }
)
const endCallable = httpsCallable(
  functions,
  'endOwnWorkTime',
  { timeout: CALLABLE_TIMEOUT }
)
const listHistoryCallable = httpsCallable(
  functions,
  'listOwnWorkTimeHistory',
  { timeout: CALLABLE_TIMEOUT }
)
const correctEntryCallable = httpsCallable(
  functions,
  'correctWorkTimeEntry',
  { timeout: CALLABLE_TIMEOUT }
)
const addMissingEntryCallable = httpsCallable(
  functions,
  'addMissingWorkTimeEntry',
  { timeout: CALLABLE_TIMEOUT }
)
const cancelEntryCallable = httpsCallable(
  functions,
  'cancelWorkTimeEntry',
  { timeout: CALLABLE_TIMEOUT }
)

const call = async (callable, data) => (await callable(data)).data

export const listWorkTimeEmployees = restaurantId => call(
  listEmployeesCallable,
  { restaurantId }
)

export const getWorkTimeShortcutContext = restaurantId => call(
  shortcutContextCallable,
  { restaurantId }
)

export const createWorkTimeQrCode = restaurantId => call(
  createQrCodeCallable,
  { restaurantId }
)

export const listOpenWorkTimeEntries = restaurantId => call(
  listOpenEntriesCallable,
  { restaurantId }
)

export const getOwnWorkTimeState = (restaurantId, employeeId = null) => call(
  getStateCallable,
  { restaurantId, employeeId }
)

export const startOwnWorkTime = ({ restaurantId, requestId, employeeId = null, description = null, qrCredential = null }) => call(
  startCallable,
  { restaurantId, requestId, employeeId, description, qrCredential }
)

export const endOwnWorkTime = ({ restaurantId, requestId, entryId, expectedRevision = null, employeeId = null, qrCredential = null }) => call(
  endCallable,
  { restaurantId, requestId, entryId, expectedRevision, employeeId, qrCredential }
)

export const listOwnWorkTimeHistory = ({
  restaurantId,
  employeeId = null,
  pageSize = 20,
  cursor = null,
  rangeStartMillis,
  rangeEndMillis,
  includeCancelled = true
}) => call(listHistoryCallable, {
  restaurantId,
  employeeId,
  pageSize,
  cursor,
  rangeStartMillis,
  rangeEndMillis,
  includeCancelled
})

export const correctWorkTimeEntry = data => call(correctEntryCallable, data)

export const addMissingWorkTimeEntry = data => call(addMissingEntryCallable, data)

export const cancelWorkTimeEntry = data => call(cancelEntryCallable, data)
