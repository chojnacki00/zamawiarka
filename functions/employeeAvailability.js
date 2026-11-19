'use strict'

const VALID_TYPES = new Set([
  'full',
  'partial',
  'preferred_off',
  'unavailable'
])
const MAX_DATES_PER_REQUEST = 31
const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/

const normalizeText = value => String(value || '').trim()

const isRealDateKey = value => {
  if (!DATE_KEY_PATTERN.test(value)) return false
  const [year, month, day] = value.split('-').map(Number)
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.toISOString().slice(0, 10) === value
}

const normalizeEntries = (rawEntries, HttpsError) => {
  if (!Array.isArray(rawEntries) || rawEntries.length < 1 ||
    rawEntries.length > MAX_DATES_PER_REQUEST) {
    throw new HttpsError(
      'invalid-argument',
      `Wybierz od 1 do ${MAX_DATES_PER_REQUEST} dni.`
    )
  }
  const dates = new Set()
  return rawEntries.map(rawEntry => {
    const date = normalizeText(rawEntry?.date)
    const type = normalizeText(rawEntry?.type)
    const note = normalizeText(rawEntry?.note)
    const timeFrom = type === 'partial'
      ? normalizeText(rawEntry?.timeFrom)
      : null
    const timeTo = type === 'partial'
      ? normalizeText(rawEntry?.timeTo)
      : null
    if (!isRealDateKey(date) || dates.has(date) || !VALID_TYPES.has(type)) {
      throw new HttpsError('invalid-argument', 'Nieprawidłowe dane dyspozycji.')
    }
    if (note.length > 60) {
      throw new HttpsError('invalid-argument', 'Notatka może mieć maksymalnie 60 znaków.')
    }
    if (type === 'partial' && (
      !TIME_PATTERN.test(timeFrom) ||
      !TIME_PATTERN.test(timeTo) ||
      timeFrom === timeTo
    )) {
      throw new HttpsError('invalid-argument', 'Wybierz prawidłowy zakres godzin.')
    }
    dates.add(date)
    return { date, type, timeFrom, timeTo, note }
  }).sort((first, second) => first.date.localeCompare(second.date))
}

const isCurrentEmployee = employee => Boolean(
  employee && employee.aktywny !== false &&
  employee.archived !== true && employee.deleted !== true
)

const buildEmployeeWrite = ({
  employeeId,
  employeeName,
  entry,
  periodId,
  managerEntry,
  timestamp
}) => {
  const employeeEntry = {
    periodId,
    type: entry.type,
    timeFrom: entry.type === 'partial' ? entry.timeFrom : null,
    timeTo: entry.type === 'partial' ? entry.timeTo : null,
    note: entry.note,
    enteredById: employeeId,
    enteredByName: employeeName,
    enteredAt: timestamp
  }
  if (managerEntry) return {
    action: 'set',
    data: {
      employeeId,
      date: entry.date,
      periodId,
      type: managerEntry.type,
      timeFrom: managerEntry.timeFrom ?? null,
      timeTo: managerEntry.timeTo ?? null,
      note: managerEntry.note || '',
      effectiveSource: 'manager',
      employeeEntry,
      managerEntry,
      updatedAt: timestamp
    }
  }
  if (entry.type === 'full' && !entry.note) {
    return { action: 'delete', data: null }
  }
  return {
    action: 'set',
    data: {
      employeeId,
      date: entry.date,
      periodId,
      type: employeeEntry.type,
      timeFrom: employeeEntry.timeFrom,
      timeTo: employeeEntry.timeTo,
      note: employeeEntry.note,
      effectiveSource: 'employee',
      employeeEntry,
      updatedAt: timestamp
    }
  }
}

const assertEmployeeAccess = ({
  auth,
  restaurantId,
  member,
  employee,
  session,
  permissions,
  HttpsError
}) => {
  const authTime = Number(auth?.token?.auth_time || 0)
  if (!auth?.uid || auth?.token?.email_verified !== true) {
    throw new HttpsError('unauthenticated', 'Zaloguj się ponownie.')
  }
  if (
    member?.authUid !== auth.uid ||
    member?.restaurantId !== restaurantId ||
    member?.role !== 'employee' ||
    member?.status !== 'active' ||
    !member?.employeeId ||
    !isCurrentEmployee(employee) ||
    employee.permissionProfileId !== member.permissionProfileId ||
    permissions?.can_view_schedule !== true
  ) {
    throw new HttpsError('permission-denied', 'Brak dostępu do dyspozycji.')
  }
  if (
    !Number.isInteger(authTime) || authTime <= 0 ||
    session?.status !== 'active' ||
    session?.authUid !== auth.uid ||
    session?.restaurantId !== restaurantId ||
    session?.employeeId !== member.employeeId ||
    Number(session?.authTime) !== authTime
  ) {
    throw new HttpsError(
      'permission-denied',
      'To urządzenie nie ma aktywnego dostępu.'
    )
  }
}

const buildCoveragePeriod = day => ({
  id: day.sourcePeriodId,
  name: '',
  demandModelId: day.demandModelId,
  blockedDates: day.availabilityDisabled === true ? [day.date] : []
})

const activeEmployeesFromSnapshot = snapshot => snapshot.docs
  .map(documentSnapshot => {
    const data = documentSnapshot.data()
    const positionIds = Array.isArray(data.positionIds) ? data.positionIds : []
    const competencyStars = Array.isArray(data.competencyStars)
      ? data.competencyStars
      : []
    return {
      id: documentSnapshot.id,
      ...data,
      positionAssignments: positionIds.map((positionId, index) => ({
        positionId,
        competencyStars: Number(competencyStars[index]) || 0
      }))
    }
  })
  .filter(isCurrentEmployee)

const recordsFromSnapshot = snapshot => Object.fromEntries(
  snapshot.docs
    .map(documentSnapshot => documentSnapshot.data())
    .filter(record => record?.employeeId)
    .map(record => [record.employeeId, record])
)

const assertEditableDay = ({ day, period, entry, now, HttpsError }) => {
  const closesAtMs = day?.availabilityClosesAt?.toMillis?.()
  if (
    !day ||
    !period ||
    day.date !== entry.date ||
    day.availabilityStatus !== 'open' ||
    day.availabilityDisabled === true ||
    !day.sourcePeriodId ||
    period.status !== 'open' ||
    period.dateFrom > entry.date ||
    period.dateTo < entry.date ||
    (Array.isArray(period.blockedDates) && period.blockedDates.includes(entry.date)) ||
    !day.demandModelId ||
    !day.demandModelSnapshot ||
    !Number.isFinite(closesAtMs) ||
    closesAtMs < now
  ) {
    throw new HttpsError(
      'failed-precondition',
      'Ten dzień nie jest już otwarty do wprowadzania dyspozycji.',
      { code: 'availability-day-not-editable', dates: [entry.date] }
    )
  }
}

const createEmployeeAvailabilityHandler = ({
  db,
  FieldValue,
  HttpsError,
  domainPromise,
  now = () => Date.now()
}) => async request => {
  const restaurantId = normalizeText(request.data?.restaurantId)
  const entries = normalizeEntries(request.data?.entries, HttpsError)
  if (!restaurantId) {
    throw new HttpsError('invalid-argument', 'Brakuje restauracji.')
  }
  const auth = request.auth
  if (!auth?.uid) throw new HttpsError('unauthenticated', 'Zaloguj się ponownie.')
  const authTime = Number(auth.token?.auth_time || 0)
  const restaurantRef = db.collection('restaurants').doc(restaurantId)
  const memberRef = restaurantRef
    .collection('members').doc(auth.uid)
  const backupRestoreLockRef = db.collection('restaurants').doc(restaurantId)
    .collection('backupControl').doc('restore')
  const sessionRef = memberRef.collection('deviceSessions').doc(String(authTime))
  const employeeCollection = db.collection('users').doc(restaurantId)
    .collection('employees')
  const scheduleEmployeeCollection = db.collection('users').doc(restaurantId)
    .collection('scheduleEmployees')
  const { evaluateAvailabilityDayCoverage, evaluateEmployeeCoverageChange } =
    await domainPromise

  return db.runTransaction(async transaction => {
    const [restaurantSnapshot, memberSnapshot] = await Promise.all([
      transaction.get(restaurantRef),
      transaction.get(memberRef)
    ])
    if (!restaurantSnapshot.exists || restaurantSnapshot.data()?.status !== 'active') {
      throw new HttpsError(
        'permission-denied',
        'Dostęp do restauracji jest obecnie zablokowany.',
        { code: 'restaurant-suspended' }
      )
    }
    const member = memberSnapshot.data()
    const employeeRef = employeeCollection.doc(member?.employeeId || '__missing__')
    const profileRef = db.collection('users').doc(restaurantId)
      .collection('permissionProfiles')
      .doc(member?.permissionProfileId || '__missing__')
    const [
      employeeSnapshot,
      profileSnapshot,
      sessionSnapshot,
      employeesSnapshot,
      backupRestoreLockSnapshot
    ] =
      await Promise.all([
        transaction.get(employeeRef),
        transaction.get(profileRef),
        transaction.get(sessionRef),
        transaction.get(scheduleEmployeeCollection),
        transaction.get(backupRestoreLockRef)
      ])
    if (backupRestoreLockSnapshot.exists) {
      throw new HttpsError(
        'aborted',
        'Trwa przywracanie kopii danych. Spróbuj ponownie po jego zakończeniu.',
        { code: 'backup-restore-in-progress' }
      )
    }
    const employee = employeeSnapshot.data()
    assertEmployeeAccess({
      auth,
      restaurantId,
      member,
      employee,
      session: sessionSnapshot.data(),
      permissions: profileSnapshot.data()?.uprawnienia,
      HttpsError
    })
    const activeEmployees = activeEmployeesFromSnapshot(employeesSnapshot)
    const dayRefs = entries.map(entry => db.collection('users').doc(restaurantId)
      .collection('dyspozycje_dni').doc(entry.date))
    const versionRefs = entries.map(entry => db.collection('users').doc(restaurantId)
      .collection('grafik_dyspozycyjnosc_wersje').doc(entry.date))
    const availabilityQueries = entries.map(entry => db.collection('users')
      .doc(restaurantId).collection('grafik_dyspozycyjnosc')
      .where('date', '==', entry.date))
    const [daySnapshots, versionSnapshots, availabilitySnapshots] =
      await Promise.all([
        Promise.all(dayRefs.map(ref => transaction.get(ref))),
        Promise.all(versionRefs.map(ref => transaction.get(ref))),
        Promise.all(availabilityQueries.map(query => transaction.get(query)))
      ])
    const periodIds = [...new Set(daySnapshots
      .map(snapshot => normalizeText(snapshot.data()?.sourcePeriodId))
      .filter(Boolean))]
    const periodSnapshots = await Promise.all(periodIds.map(periodId => (
      transaction.get(
        db.collection('users').doc(restaurantId)
          .collection('grafik_okresy_dyspozycji').doc(periodId)
      )
    )))
    const periodsById = new Map(periodSnapshots.map((snapshot, index) => [
      periodIds[index],
      snapshot.data() || null
    ]))
    const blockedDates = []
    const writes = []
    entries.forEach((entry, index) => {
      const day = daySnapshots[index].data()
      assertEditableDay({
        day,
        period: periodsById.get(day?.sourcePeriodId),
        entry,
        now: now(),
        HttpsError
      })
      const currentRecords = recordsFromSnapshot(availabilitySnapshots[index])
      const currentEmployeeRecord = currentRecords[member.employeeId] || null
      const timestamp = FieldValue.serverTimestamp()
      const write = buildEmployeeWrite({
        employeeId: member.employeeId,
        employeeName:
          `${employee.imie || ''} ${employee.nazwisko || ''}`.trim() ||
          'Pracownik',
        entry,
        periodId: day.sourcePeriodId,
        managerEntry: currentEmployeeRecord?.managerEntry || null,
        timestamp
      })
      const proposedRecords = { ...currentRecords }
      if (write.action === 'delete') delete proposedRecords[member.employeeId]
      else proposedRecords[member.employeeId] = write.data
      const coverageInput = {
        dateKey: entry.date,
        period: buildCoveragePeriod(day),
        demandModel: day.demandModelSnapshot,
        employees: activeEmployees
      }
      const currentCoverage = evaluateAvailabilityDayCoverage({
        ...coverageInput,
        availabilityByEmployee: currentRecords
      })
      const proposedCoverage = evaluateAvailabilityDayCoverage({
        ...coverageInput,
        availabilityByEmployee: proposedRecords
      })
      const decision = evaluateEmployeeCoverageChange({
        availabilityType: entry.type,
        currentCoverage,
        proposedCoverage
      })
      if (decision.blocked) blockedDates.push(entry.date)
      writes.push({ entry, write, timestamp })
    })
    if (blockedDates.length) {
      throw new HttpsError(
        'failed-precondition',
        'Ta dyspozycja pogorszyłaby możliwość zapewnienia obsady.',
        {
          code: 'availability-coverage-would-worsen',
          dates: blockedDates
        }
      )
    }
    writes.forEach(({ entry, write, timestamp }, index) => {
      const availabilityRef = db.collection('users').doc(restaurantId)
        .collection('grafik_dyspozycyjnosc')
        .doc(`${member.employeeId}_${entry.date}`)
      if (write.action === 'delete') transaction.delete(availabilityRef)
      else transaction.set(availabilityRef, write.data, { merge: false })
      const version = versionSnapshots[index].exists
        ? Number(versionSnapshots[index].data()?.version || 0)
        : 0
      transaction.set(versionRefs[index], {
        date: entry.date,
        version: version + 1,
        updatedAt: timestamp
      }, { merge: true })
    })
    return {
      saved: true,
      dates: entries.map(entry => entry.date)
    }
  })
}

module.exports = {
  createEmployeeAvailabilityHandler,
  normalizeEntries
}
