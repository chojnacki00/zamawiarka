import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  runTransaction,
  serverTimestamp,
  where
} from 'firebase/firestore'
import {
  getAuth
} from 'firebase/auth'
import { db } from '../firebase.js'
import { useAuthorizationStore } from './authorizationStore.js'
import { normalizeScheduleEmployeeProjection } from '../utils/scheduleEmployeeProjection.js'
import {
  DEFAULT_GENERATOR_SETTINGS,
  normalizeGeneratorSettings
} from './scheduleGeneratorSettingsStore.js'
import {
  buildScheduleRangeProblems,
  getDateKeysInRange,
  getOpenAvailabilityPeriodConflicts,
  getPreviousDateKey,
  getScheduleContinuity,
  getScheduleRangeConflicts,
  isValidDateRange
} from '../utils/scheduleCreationValidation.js'
import {
  buildSchedulePeriodCoverageProblems,
  getDemandModelFromDaySnapshot,
  validateSchedulePeriodDemandCoverage
} from '../utils/schedulePeriodDemandLifecycle.js'
import {
  FIRESTORE_ATOMIC_WRITE_LIMIT,
  assertAtomicScheduleSize,
  assertScheduleDayBelongsToSchedule,
  canDeleteUnpublishedSchedule,
  getAtomicScheduleSnapshotCreationPlan,
  getInitialScheduleStatus,
  getScheduleDayDocumentId
} from '../utils/scheduleStructure.js'
import {
  PLANNING_CONTEXT_COLLECTION,
  PLANNING_CONTEXT_VERSION,
  buildClosedDemandDaySnapshot,
  buildDemandDaySnapshot,
  buildPlanningContextSnapshot,
  buildWorkingShiftsFromDemandDay,
  hydratePlanningContext
} from '../utils/schedulePlanningContext.js'
import {
  assertClosedScheduleDaysHaveNoShifts,
  assertScheduleShiftAllowed,
  filterDemandDayForClosedDates,
  normalizeScheduleClosedDateKeys
} from '../utils/scheduleClosedDays.js'
import {
  assignShiftManually,
  assertShiftSplitRevision,
  clearRegularVacancyAssignment,
  createManualExtraShift,
  getWorkingRequirementSummaries,
  getWorkingShiftCounters,
  isExtraShift,
  replaceShiftWarnings,
  restoreSplitVacancy,
  splitRegularVacancy
} from '../utils/scheduleAssignments.js'
import {
  copySplitRequirementToDay,
  getSplitCopySourceDefinition
} from '../utils/scheduleSplitCopy.js'
import { splitAndAssignRegularVacancy } from '../utils/scheduleAvailabilitySplit.js'
import {
  normalizeSchedulePositionColor
} from '../utils/schedulePositionColors.js'
import {
  assertAtomicPublicationSize,
  canPublishSchedule,
  getPublicationDateKeys,
  hasUnpublishedPublicChangesForDay,
  getWorkingEditPublicationState,
  prepareSchedulePublication,
  prepareSchedulePublicationChanges
} from '../utils/schedulePublication.js'
import {
  preparePublicScheduleChangesProjection,
  preparePublicScheduleProjection
} from '../utils/schedulePublicProjection.js'
import {
  buildDefaultScheduleEmployeeOrder
} from '../utils/scheduleEmployeeOrder.js'
import {
  assertAtomicUnpublicationSize,
  assertPublicProjectionOwnership,
  canUnpublishSchedule,
  getUnpublicationDateKeys,
  prepareOrphanScheduleUpdatesDeletion,
  prepareScheduleDeletion,
  prepareScheduleUnpublication
} from '../utils/schedulePublicationWithdrawal.js'
import {
  GENERATOR_APPLICATION_ERROR_CODES,
  assertGeneratorProposalRevision,
  buildGeneratorApplicationPlan,
  createGeneratorApplicationError,
  restoreGeneratorApplicationDay
} from '../utils/scheduleGeneratorApplication.js'
import {
  buildLegacySchedulePublishedEventId,
  buildSchedulePublishedEvent,
  getNextSchedulePublicationNotification
} from '../utils/notificationRules.js'

export const SCHEDULE_CREATION_ERROR_CODES = {
  RANGE_PROBLEMS: 'schedule/range-problems',
  ATOMIC_DATE_CONFLICT: 'schedule/atomic-date-conflict',
  CONTINUITY_WARNING: 'schedule/continuity-warning-required'
}

const createScheduleCreationError = (code, message, details = null) => {
  const error = new Error(message)
  error.code = code
  error.details = details
  return error
}

export const useScheduleDraftsStore = defineStore(
  'scheduleDrafts',
  () => {
    const schedules = ref([])
    const currentSchedule = ref(null)
    const currentDays = ref([])
    const currentPlanningContext = ref(null)
    const planningEmployees = ref([])
    const planningPositions = ref([])
    const planningEmploymentProfiles = ref([])
    const planningGeneratorSettings = ref({})
    const availabilityEntries = ref([])
    const isLoading = ref(false)
    const isCreating = ref(false)

    const getRestaurantId = async () => (
      useAuthorizationStore().requireRestaurantId()
    )

    const getCreationSafety = async ({
      dateFrom,
      dateTo,
      closedDateKeys = []
    }) => {
      if (!isValidDateRange(dateFrom, dateTo)) {
        throw new Error('Zakres grafiku jest nieprawidłowy.')
      }

      const restaurantId = await getRestaurantId()

      if (!restaurantId) {
        throw new Error('Nie udało się rozpoznać restauracji.')
      }

      const previousDate = getPreviousDateKey(dateFrom)
      const previousDayRef = doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        getScheduleDayDocumentId(previousDate)
      )
      const availabilityDaysQuery = query(
        collection(db, 'users', restaurantId, 'dyspozycje_dni'),
        where('date', '>=', dateFrom),
        where('date', '<=', dateTo)
      )
      const [
        schedulesSnapshot,
        periodsSnapshot,
        previousDaySnapshot,
        availabilityDaysSnapshot
      ] =
        await Promise.all([
          getDocs(collection(db, 'users', restaurantId, 'grafiki')),
          getDocs(collection(
            db,
            'users',
            restaurantId,
            'grafik_okresy_dyspozycji'
          )),
          getDoc(previousDayRef),
          getDocs(availabilityDaysQuery)
        ])
      const existingSchedules = schedulesSnapshot.docs.map(snapshot => ({
        id: snapshot.id,
        ...snapshot.data()
      }))
      const availabilityPeriods = periodsSnapshot.docs.map(snapshot => ({
        id: snapshot.id,
        ...snapshot.data()
      }))
      const previousScheduleDays = previousDaySnapshot.exists()
        ? [{
            id: previousDaySnapshot.id,
            ...previousDaySnapshot.data()
          }]
        : []
      const availabilityDays = availabilityDaysSnapshot.docs.map(snapshot => ({
        id: snapshot.id,
        ...snapshot.data()
      }))
      const coverage = validateSchedulePeriodDemandCoverage({
        dateFrom,
        dateTo,
        availabilityDays,
        periods: availabilityPeriods,
        ignoredDateKeys: closedDateKeys
      })
      const missingRequiredDataDates = [
        ...coverage.missingPeriodDates,
        ...coverage.unopenedPeriodDates,
        ...coverage.openPeriodDates,
        ...coverage.missingSnapshotDates,
        ...coverage.inconsistentSnapshotDates
      ]
      const openAvailabilityConflicts =
        getOpenAvailabilityPeriodConflicts({
          periods: availabilityPeriods,
          dateFrom,
          dateTo
        })
      const scheduleConflicts = getScheduleRangeConflicts({
        schedules: existingSchedules,
        dateFrom,
        dateTo
      })
      const scheduleRangeProblems = buildScheduleRangeProblems({
        scheduleConflicts
      })
      const coverageProblems = buildSchedulePeriodCoverageProblems(coverage)
      const rangeProblems = {
        hasProblems:
          coverageProblems.hasProblems || scheduleRangeProblems.hasProblems,
        sections: [
          ...coverageProblems.sections,
          ...scheduleRangeProblems.sections
        ]
      }

      return {
        availabilityPeriods,
        missingRequiredDataDates,
        openAvailabilityConflicts,
        scheduleConflicts,
        rangeProblems,
        continuity: getScheduleContinuity({
          dateFrom,
          schedules: existingSchedules,
          scheduleDays: previousScheduleDays
        })
      }
    }

    const preparePlanningContext = async ({
      restaurantId,
      scheduleId,
      dateKeys,
      closedDateKeys = []
    }) => {
      const dateFrom = dateKeys[0]
      const dateTo = dateKeys[dateKeys.length - 1]
      const availabilityQuery = query(
        collection(
          db,
          'users',
          restaurantId,
          'grafik_dyspozycyjnosc'
        ),
        where('date', '>=', dateFrom),
        where('date', '<=', dateTo)
      )
      const availabilityDaysQuery = query(
        collection(db, 'users', restaurantId, 'dyspozycje_dni'),
        where('date', '>=', dateFrom),
        where('date', '<=', dateTo)
      )
      const [
        employeesSnapshot,
        positionsSnapshot,
        profilesSnapshot,
        generatorSettingsSnapshot,
        availabilitySnapshot,
        availabilityDaysSnapshot,
        periodsSnapshot
      ] = await Promise.all([
        getDocs(collection(db, 'users', restaurantId, 'scheduleEmployees')),
        getDocs(collection(db, 'users', restaurantId, 'positions')),
        getDocs(collection(
          db,
          'users',
          restaurantId,
          'grafik_profile_zatrudnienia'
        )),
        getDoc(doc(
          db,
          'users',
          restaurantId,
          'grafik_ustawienia',
          'generator'
        )),
        getDocs(availabilityQuery),
        getDocs(availabilityDaysQuery),
        getDocs(collection(
          db,
          'users',
          restaurantId,
          'grafik_okresy_dyspozycji'
        ))
      ])
      if (employeesSnapshot.empty) {
        throw new Error(
          'Dane pracowników dla Grafiku nie są jeszcze przygotowane. Poproś właściciela o przygotowanie danych przed utworzeniem grafiku.'
        )
      }
      const employees = employeesSnapshot.docs.map(snapshot => (
        normalizeScheduleEmployeeProjection(snapshot.data(), snapshot.id)
      ))
      const positions = positionsSnapshot.docs.map(snapshot => ({
        id: snapshot.id,
        ...snapshot.data()
      }))
      const employmentProfiles = profilesSnapshot.docs.map(snapshot => ({
        id: snapshot.id,
        ...snapshot.data()
      }))
      const availability = availabilitySnapshot.docs.map(snapshot => ({
        id: snapshot.id,
        ...snapshot.data()
      }))
      const availabilityDays = availabilityDaysSnapshot.docs.map(snapshot => ({
        id: snapshot.id,
        ...snapshot.data()
      }))
      const availabilityDaysByDate = new Map(
        availabilityDays.map(day => [day.date || day.id, day])
      )
      const availabilityPeriods = periodsSnapshot.docs.map(snapshot => ({
        id: snapshot.id,
        ...snapshot.data()
      }))
      const coverage = validateSchedulePeriodDemandCoverage({
        dateFrom,
        dateTo,
        periods: availabilityPeriods,
        availabilityDays,
        ignoredDateKeys: closedDateKeys
      })

      if (!coverage.isValid) {
        throw createScheduleCreationError(
          SCHEDULE_CREATION_ERROR_CODES.RANGE_PROBLEMS,
          'Dane zakresu zmieniły się przed utworzeniem grafiku.',
          buildSchedulePeriodCoverageProblems(coverage)
        )
      }

      const closedDates = new Set(closedDateKeys)
      const preparedDays = dateKeys.map(dateKey => (
        closedDates.has(dateKey)
          ? buildClosedDemandDaySnapshot(dateKey)
          : filterDemandDayForClosedDates({
              day: buildDemandDaySnapshot({
                dateKey,
                demandModel: getDemandModelFromDaySnapshot(
                  availabilityDaysByDate.get(dateKey)
                ),
                positions
              }),
              closedDateKeys
            })
      ))
      const generatorSettings = generatorSettingsSnapshot.exists()
        ? normalizeGeneratorSettings(generatorSettingsSnapshot.data())
        : normalizeGeneratorSettings(DEFAULT_GENERATOR_SETTINGS)
      const planningContext = buildPlanningContextSnapshot({
        scheduleId,
        dateKeys,
        employees,
        positions,
        employmentProfiles,
        generatorSettings,
        availabilityEntries: availability
      })

      return { preparedDays, planningContext }
    }

    const createSchedule = async ({
      name,
      dateFrom,
      dateTo,
      daySummaries,
      closedDateKeys = [],
      continuityWarningAcknowledged = false
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      if (isCreating.value) {
        return null
      }

      const restaurantId = await getRestaurantId()

      if (!restaurantId) {
        throw new Error('Nie udało się rozpoznać restauracji.')
      }

      if (!isValidDateRange(dateFrom, dateTo)) {
        throw new Error('Zakres grafiku jest nieprawidłowy.')
      }

      const days = Array.isArray(daySummaries)
        ? daySummaries
        : []
      const expectedDates = getDateKeysInRange(dateFrom, dateTo)
      const normalizedClosedDateKeys = normalizeScheduleClosedDateKeys({
        dateFrom,
        dateTo,
        dateKeys: closedDateKeys
      })
      assertAtomicScheduleSize(expectedDates.length)
      const preparedDates = new Set(
        days.map(day => day?.date).filter(Boolean)
      )

      if (
        days.length !== expectedDates.length ||
        expectedDates.some(dateKey => !preparedDates.has(dateKey))
      ) {
        throw new Error('Brak przygotowanych dni grafiku.')
      }

      isCreating.value = true

      try {
        const creationSafety = await getCreationSafety({
          dateFrom,
          dateTo,
          closedDateKeys: normalizedClosedDateKeys
        })

        if (creationSafety.rangeProblems.hasProblems) {
          throw createScheduleCreationError(
            SCHEDULE_CREATION_ERROR_CODES.RANGE_PROBLEMS,
            'Nie można użyć wybranego zakresu.',
            creationSafety.rangeProblems
          )
        }

        if (
          creationSafety.continuity.requiresWarning &&
          !continuityWarningAcknowledged
        ) {
          throw createScheduleCreationError(
            SCHEDULE_CREATION_ERROR_CODES.CONTINUITY_WARNING,
            'Brak ciągłości danych',
            creationSafety.continuity
          )
        }

        const authorizationStore = useAuthorizationStore()
        const auth = getAuth()
        const scheduleRef = doc(
          collection(db, 'users', restaurantId, 'grafiki')
        )
        const scheduleId = scheduleRef.id
        const { preparedDays, planningContext } =
          await preparePlanningContext({
            restaurantId,
            scheduleId,
            dateKeys: expectedDates,
            closedDateKeys: normalizedClosedDateKeys
          })
        const vacanciesCount = preparedDays.reduce(
          (sum, day) => sum + (Number(day?.slotsCount) || 0),
          0
        )
        getAtomicScheduleSnapshotCreationPlan({
          dateKeys: expectedDates,
          planningContextDocumentsCount:
            planningContext.documents.length
        })
        const createdAt = serverTimestamp()
        const scheduleData = {
          id: scheduleId,
          name: String(name || '').trim() || 'Grafik',
          dateFrom,
          dateTo,
          closedDateKeys: normalizedClosedDateKeys,
          ...getInitialScheduleStatus(),
          current: false,
          daysCount: preparedDays.length,
          vacanciesCount,
          assignedCount: 0,
          unfilledCount: vacanciesCount,
          extraShiftsCount: 0,
          workingRevision: 1,
          publishedRevision: 0,
          hasUnpublishedChanges: false,
          unpublishedChangedDayIds: [],
          publishedAt: null,
          lastPublishedAt: null,
          publishedByEmployeeId: null,
          publishedByEmployeeNameSnapshot: null,
          publishedByAuthUid: null,
          lastPublishedByEmployeeId: null,
          lastPublishedByEmployeeNameSnapshot: null,
          lastPublishedByAuthUid: null,
          createdByEmployeeId:
            authorizationStore.employeeId || null,
          createdByEmployeeNameSnapshot:
            authorizationStore.employeeNameSnapshot || null,
          createdByAuthUid: auth.currentUser?.uid || null,
          continuity: {
            previousDate: creationSafety.continuity.previousDate,
            previousDayWasPublished:
              creationSafety.continuity.previousDayWasPublished,
            warningAcknowledgedAt:
              creationSafety.continuity.requiresWarning
                ? serverTimestamp()
                : null,
            warningAcknowledgedBy:
              creationSafety.continuity.requiresWarning
                ? authorizationStore.employeeId ||
                  auth.currentUser?.uid ||
                  null
                : null,
            warningAcknowledgedByNameSnapshot:
              creationSafety.continuity.requiresWarning
                ? authorizationStore.employeeNameSnapshot || null
                : null
          },
          planningContextVersion: PLANNING_CONTEXT_VERSION,
          planningContextDocumentsCount:
            planningContext.documents.length,
          planningContextCollection: PLANNING_CONTEXT_COLLECTION,
          employeeOrder: buildDefaultScheduleEmployeeOrder({
            employees: planningContext.employees.filter(
              employee => employee.aktywny !== false
            ),
            positions: planningContext.positions
          }),
          schemaVersion: 1,
          createdAt,
          updatedAt: createdAt
        }
        const dayDocuments = preparedDays.map(day => {
          const dayId = getScheduleDayDocumentId(day.date)
          const workingShifts = buildWorkingShiftsFromDemandDay(day)
          const positionIds = [
            ...new Set(
              workingShifts
                .map(shift => shift.positionId)
                .filter(Boolean)
            )
          ]

          return {
            dateKey: dayId,
            ref: doc(
              db,
              'users',
              restaurantId,
              'grafik_dni',
              dayId
            ),
            data: {
              id: dayId,
              scheduleId,
              date: dayId,
              current: false,
              isClosed: day.isClosed === true,
              demandModelId: day.modelId,
              demandModelNameSnapshot:
                day.modelName || 'Model bez nazwy',
              demandModelVersionSnapshot:
                day.modelVersionSnapshot || null,
              employeeIds: [],
              positionIds,
              workingShifts,
              publishedShifts: [],
              workingRevision: 1,
              publishedRevision: 0,
              hasUnpublishedChanges: false,
              schemaVersion: 1,
              createdAt,
              updatedAt: createdAt
            }
          }
        })
        assertClosedScheduleDaysHaveNoShifts(
          dayDocuments.map(day => day.data)
        )
        const planningContextDocuments =
          planningContext.documents.map(contextDocument => ({
            ...contextDocument,
            ref: doc(
              db,
              'users',
              restaurantId,
              PLANNING_CONTEXT_COLLECTION,
              contextDocument.id
            ),
            data: {
              ...contextDocument.data,
              capturedAt: createdAt
            }
          }))

        await runTransaction(db, async transaction => {
          const daySnapshots = await Promise.all(
            dayDocuments.map(day => transaction.get(day.ref))
          )
          const occupiedDateKeys = daySnapshots
            .map((snapshot, index) => (
              snapshot.exists()
                ? dayDocuments[index].dateKey
                : null
            ))
            .filter(Boolean)
          const creationPlan = getAtomicScheduleSnapshotCreationPlan({
            dateKeys: expectedDates,
            occupiedDateKeys,
            planningContextDocumentsCount:
              planningContextDocuments.length
          })

          if (!creationPlan.canCreate) {
            throw createScheduleCreationError(
              SCHEDULE_CREATION_ERROR_CODES.ATOMIC_DATE_CONFLICT,
              'W czasie tworzenia wybrany zakres został zajęty przez inny grafik. Sprawdź zakres ponownie.',
              { dateKeys: creationPlan.conflictingDateKeys }
            )
          }

          transaction.set(scheduleRef, scheduleData)
          dayDocuments.forEach(day => {
            transaction.set(day.ref, day.data)
          })
          planningContextDocuments.forEach(contextDocument => {
            transaction.set(
              contextDocument.ref,
              contextDocument.data
            )
          })
        })

        return scheduleId
      } catch (error) {
        throw error
      } finally {
        isCreating.value = false
      }
    }

    const fetchSchedules = async () => {
      const restaurantId = await getRestaurantId()

      if (!restaurantId) {
        schedules.value = []
        return
      }

      isLoading.value = true

      try {
        const snapshot = await getDocs(
          collection(db, 'users', restaurantId, 'grafiki')
        )

        schedules.value = snapshot.docs
          .map(documentSnapshot => ({
            id: documentSnapshot.id,
            ...documentSnapshot.data()
          }))
          .sort((first, second) => {
            const firstTime =
              first.updatedAt?.toMillis?.() || 0
            const secondTime =
              second.updatedAt?.toMillis?.() || 0

            return secondTime - firstTime
          })
      } finally {
        isLoading.value = false
      }
    }

    const deleteSchedule = async scheduleId => {
      const authorizationStore = useAuthorizationStore()
      authorizationStore.requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !scheduleId) {
        throw new Error('Brak danych grafiku do usunięcia.')
      }

      if (!canPublishSchedule({
        employeePermissions: authorizationStore.permissions,
        isOwner: authorizationStore.isOwner,
        isFirebaseEmployee: authorizationStore.isFirebaseEmployee
      })) {
        throw new Error('Nie masz uprawnienia do usuwania grafiku.')
      }

      const scheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki',
        scheduleId
      )
      const scheduleSnapshot = await getDoc(scheduleRef)

      if (!scheduleSnapshot.exists()) {
        const updatesSnapshot = await getDocs(query(
          collection(db, 'users', restaurantId, 'grafik_aktualizacje'),
          where('scheduleId', '==', scheduleId)
        ))
        const updateRefs = updatesSnapshot.docs.map(snapshot => snapshot.ref)
        prepareOrphanScheduleUpdatesDeletion({
          scheduleId,
          updates: updatesSnapshot.docs.map(snapshot => ({
            id: snapshot.id,
            ...snapshot.data()
          }))
        })

        if (updateRefs.length) {
          await runTransaction(db, async transaction => {
            const currentScheduleSnapshot = await transaction.get(scheduleRef)
            if (currentScheduleSnapshot.exists()) {
              throw new Error(
                'Grafik zmienił się podczas sprzątania. Odśwież listę i spróbuj ponownie.'
              )
            }
            const updateSnapshots = []
            for (const updateRef of updateRefs) {
              updateSnapshots.push(await transaction.get(updateRef))
            }
            const existingUpdates = updateSnapshots
              .filter(snapshot => snapshot.exists())
              .map(snapshot => ({ id: snapshot.id, ...snapshot.data() }))
            prepareOrphanScheduleUpdatesDeletion({ scheduleId, updates: existingUpdates })
            updateSnapshots.forEach(snapshot => {
              if (snapshot.exists()) transaction.delete(snapshot.ref)
            })
          })
        }

        schedules.value = schedules.value.filter(
          schedule => schedule.id !== scheduleId
        )
        return true
      }

      if (!canDeleteUnpublishedSchedule(scheduleSnapshot.data())) {
        throw new Error(
          'Można usunąć tylko gotowy, nieopublikowany grafik.'
        )
      }

      const scheduleData = scheduleSnapshot.data()
      const scheduleDateKeys = getDateKeysInRange(
        scheduleData.dateFrom,
        scheduleData.dateTo
      )

      const daysQuery = query(
        collection(db, 'users', restaurantId, 'grafik_dni'),
        where('scheduleId', '==', scheduleId)
      )
      const updatesQuery = query(
        collection(db, 'users', restaurantId, 'grafik_aktualizacje'),
        where('scheduleId', '==', scheduleId)
      )
      const publicDaysQuery = query(
        collection(
          db,
          'users',
          restaurantId,
          'grafik_opublikowane_dni'
        ),
        where('scheduleId', '==', scheduleId)
      )
      const [
        daysSnapshot,
        updatesSnapshot,
        publicDaysSnapshot
      ] = await Promise.all([
        getDocs(daysQuery),
        getDocs(updatesQuery),
        getDocs(publicDaysQuery)
      ])
      const ownedDocuments = [
        ...daysSnapshot.docs.map(snapshot => ({
          ref: snapshot.ref,
          type: 'day'
        })),
        ...updatesSnapshot.docs.map(snapshot => ({
          ref: snapshot.ref,
          type: 'update'
        }))
      ]
      const publicScheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki_opublikowane',
        scheduleId
      )
      const publicDayRefsById = new Map(
        scheduleDateKeys.map(dateKey => [
          dateKey,
          doc(
            db,
            'users',
            restaurantId,
            'grafik_opublikowane_dni',
            getScheduleDayDocumentId(dateKey)
          )
        ])
      )

      publicDaysSnapshot.docs.forEach(publicDaySnapshot => {
        publicDayRefsById.set(
          publicDaySnapshot.id,
          publicDaySnapshot.ref
        )
      })

      const publicDayRefs = [...publicDayRefsById.values()]
      const knownDeleteWritesCount =
        ownedDocuments.length + publicDaysSnapshot.docs.length + 2

      if (knownDeleteWritesCount > FIRESTORE_ATOMIC_WRITE_LIMIT) {
        throw new Error(
          'Grafik zawiera zbyt wiele dokumentów, aby usunąć go atomowo.'
        )
      }

      await runTransaction(db, async transaction => {
        const deletionSnapshots = await Promise.all([
          transaction.get(scheduleRef),
          ...ownedDocuments.map(document => (
            transaction.get(document.ref)
          )),
          transaction.get(publicScheduleRef),
          ...publicDayRefs.map(publicDayRef => (
            transaction.get(publicDayRef)
          ))
        ])
        const currentScheduleSnapshot = deletionSnapshots[0]
        const ownedSnapshots = deletionSnapshots.slice(
          1,
          1 + ownedDocuments.length
        )
        const publicScheduleSnapshot = deletionSnapshots[
          1 + ownedDocuments.length
        ]
        const publicDaySnapshots = deletionSnapshots.slice(
          2 + ownedDocuments.length
        )

        if (!currentScheduleSnapshot.exists()) return

        if (!canDeleteUnpublishedSchedule(currentScheduleSnapshot.data())) {
          throw new Error(
            'Można usunąć tylko gotowy, nieopublikowany grafik.'
          )
        }

        const existingPublicHeader = publicScheduleSnapshot.exists()
          ? publicScheduleSnapshot.data()
          : null
        const existingPublicDays = publicDaySnapshots
          .filter(snapshot => snapshot.exists())
          .map(snapshot => ({
            id: snapshot.id,
            ...snapshot.data()
          }))

        assertPublicProjectionOwnership({
          scheduleId,
          publicHeader: existingPublicHeader,
          publicDays: existingPublicDays
        })

        prepareScheduleDeletion({
          schedule: {
            id: currentScheduleSnapshot.id,
            ...currentScheduleSnapshot.data()
          },
          days: ownedSnapshots
            .map((snapshot, index) => ({ snapshot, index }))
            .filter(({ snapshot, index }) => (
              snapshot.exists() &&
              ownedDocuments[index].type === 'day'
            ))
            .map(({ snapshot }) => ({
              id: snapshot.id,
              ...snapshot.data()
            })),
          updates: ownedSnapshots
            .map((snapshot, index) => ({ snapshot, index }))
            .filter(({ snapshot, index }) => (
              snapshot.exists() &&
              ownedDocuments[index].type === 'update'
            ))
            .map(({ snapshot }) => ({
              id: snapshot.id,
              ...snapshot.data()
            })),
          publicHeader: existingPublicHeader,
          publicDays: existingPublicDays
        })

        ownedSnapshots.forEach((ownedSnapshot, index) => {
          if (!ownedSnapshot.exists()) return

          const ownedDocument = ownedDocuments[index]
          const ownedData = ownedSnapshot.data()

          if (ownedDocument.type === 'day') {
            assertScheduleDayBelongsToSchedule(ownedData, scheduleId)
          } else if (ownedData.scheduleId !== scheduleId) {
            throw new Error(
              'Dane aktualizacji nie należą do tego grafiku.'
            )
          }

          transaction.delete(ownedSnapshot.ref)
        })
        publicDaySnapshots.forEach(publicDaySnapshot => {
          if (publicDaySnapshot.exists()) {
            transaction.delete(publicDaySnapshot.ref)
          }
        })

        if (publicScheduleSnapshot.exists()) {
          transaction.delete(publicScheduleRef)
        }

        transaction.delete(scheduleRef)
      })

      schedules.value = schedules.value.filter(
        schedule => schedule.id !== scheduleId
      )

      if (currentSchedule.value?.id === scheduleId) {
        currentSchedule.value = null
        currentDays.value = []
        currentPlanningContext.value = null
        planningEmployees.value = []
        planningPositions.value = []
        planningEmploymentProfiles.value = []
        planningGeneratorSettings.value = {}
        availabilityEntries.value = []
      }

      return true
    }

    const fetchSchedule = async scheduleId => {
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !scheduleId) {
        currentSchedule.value = null
        currentPlanningContext.value = null
        return null
      }

      if (currentSchedule.value?.id !== scheduleId) {
        currentPlanningContext.value = null
        planningEmployees.value = []
        planningPositions.value = []
        planningEmploymentProfiles.value = []
        planningGeneratorSettings.value = {}
        availabilityEntries.value = []
      }

      const snapshot = await getDoc(
        doc(db, 'users', restaurantId, 'grafiki', scheduleId)
      )

      currentSchedule.value = snapshot.exists()
        ? { id: snapshot.id, ...snapshot.data() }
        : null

      return currentSchedule.value
    }

    const fetchScheduleDays = async scheduleId => {
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !scheduleId) {
        currentDays.value = []
        return []
      }

      const daysQuery = query(
        collection(db, 'users', restaurantId, 'grafik_dni'),
        where('scheduleId', '==', scheduleId)
      )
      const snapshot = await getDocs(daysQuery)

      currentDays.value = snapshot.docs
        .map(documentSnapshot => ({
          id: documentSnapshot.id,
          ...documentSnapshot.data()
        }))
        .sort((first, second) => first.date.localeCompare(second.date))

      return currentDays.value
    }

    const saveEmployeeOrder = async ({ scheduleId, employeeOrder }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !scheduleId) {
        throw new Error('Brak danych grafiku do zapisania kolejności pracowników.')
      }

      const normalizedOrder = [...new Set(
        (Array.isArray(employeeOrder) ? employeeOrder : [])
          .map(employeeId => String(employeeId || '').trim())
          .filter(Boolean)
      )]
      const scheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki',
        scheduleId
      )

      const result = await runTransaction(db, async transaction => {
        const scheduleSnapshot = await transaction.get(scheduleRef)
        if (!scheduleSnapshot.exists()) {
          throw new Error('Grafik nie istnieje.')
        }

        const nextSchedule = {
          id: scheduleSnapshot.id,
          ...scheduleSnapshot.data(),
          employeeOrder: normalizedOrder,
          updatedAt: serverTimestamp()
        }
        transaction.update(scheduleRef, {
          employeeOrder: normalizedOrder,
          updatedAt: nextSchedule.updatedAt
        })
        return nextSchedule
      })

      if (currentSchedule.value?.id === result.id) {
        currentSchedule.value = result
      }
      const scheduleIndex = schedules.value.findIndex(
        item => item.id === result.id
      )
      if (scheduleIndex !== -1) schedules.value[scheduleIndex] = result
      return result
    }

    const publishSchedule = async ({
      scheduleId,
      publishUntil,
      expectedSchedule,
      expectedDayRevisions
    }) => {
      const authorizationStore = useAuthorizationStore()
      authorizationStore.requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !scheduleId) {
        throw new Error('Brak danych grafiku do publikacji.')
      }

      const auth = getAuth()
      const hasEmployeeSession = authorizationStore.isEmployee

      if (!canPublishSchedule({
        employeePermissions: authorizationStore.permissions,
        isOwner: authorizationStore.isOwner,
        isFirebaseEmployee: authorizationStore.isFirebaseEmployee
      })) {
        throw new Error(
          'Nie masz uprawnienia do publikowania grafiku.'
        )
      }

      const expectedHeader = {
        ...(expectedSchedule || {}),
        id: scheduleId,
        publishedUntil:
          expectedSchedule?.publishedUntil ?? null,
        publishedRevision:
          Number(expectedSchedule?.publishedRevision) || 0,
        notificationPublicationSequence:
          Number(expectedSchedule?.notificationPublicationSequence) || 0
      }
      const notificationPublication =
        getNextSchedulePublicationNotification({
          scheduleId,
          previousSequence:
            expectedHeader.notificationPublicationSequence
        })
      const dateKeys = getPublicationDateKeys({
        schedule: expectedHeader,
        publishUntil
      })
      assertAtomicPublicationSize(dateKeys.length)
      const scheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki',
        scheduleId
      )
      const dayRefs = dateKeys.map(dateKey => doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        getScheduleDayDocumentId(dateKey)
      ))
      const publicScheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki_opublikowane',
        scheduleId
      )
      const publicDayRefs = dateKeys.map(dateKey => doc(
        db,
        'users',
        restaurantId,
        'grafik_opublikowane_dni',
        getScheduleDayDocumentId(dateKey)
      ))
      const notificationEventRef = doc(
        db,
        'restaurants',
        restaurantId,
        'notificationEvents',
        notificationPublication.eventId
      )
      const legacyNotificationEventRef = doc(
        db,
        'restaurants',
        restaurantId,
        'notificationEvents',
        buildLegacySchedulePublishedEventId(scheduleId)
      )
      const performer = {
        employeeId:
          authorizationStore.employeeId || null,
        employeeNameSnapshot:
          authorizationStore.employeeNameSnapshot || null,
        authUid: hasEmployeeSession
          ? null
          : auth.currentUser?.uid || null
      }

      const result = await runTransaction(
        db,
        async transaction => {
          const publicationSnapshots = await Promise.all([
            transaction.get(scheduleRef),
            transaction.get(publicScheduleRef),
            ...dayRefs.map(dayRef => transaction.get(dayRef)),
            ...publicDayRefs.map(dayRef => transaction.get(dayRef)),
            transaction.get(notificationEventRef),
            transaction.get(legacyNotificationEventRef)
          ])
          const scheduleSnapshot = publicationSnapshots[0]
          const publicScheduleSnapshot = publicationSnapshots[1]
          const daySnapshots = publicationSnapshots.slice(
            2,
            2 + dayRefs.length
          )
          const publicDaySnapshots = publicationSnapshots.slice(
            2 + dayRefs.length,
            2 + dayRefs.length + publicDayRefs.length
          )
          const notificationEventSnapshot = publicationSnapshots.at(-2)
          const legacyNotificationEventSnapshot = publicationSnapshots.at(-1)

          if (!scheduleSnapshot.exists()) {
            throw new Error('Nie znaleziono nagłówka grafiku.')
          }

          const scheduleData = scheduleSnapshot.data()

          if (
            (Number(scheduleData.notificationPublicationSequence) || 0) !==
              expectedHeader.notificationPublicationSequence
          ) {
            throw new Error(
              'Grafik został opublikowany na innym urządzeniu. Odśwież widok.'
            )
          }

          if (notificationEventSnapshot.exists()) {
            throw new Error(
              'Ta publikacja została już zapisana. Odśwież widok.'
            )
          }

          if (
            scheduleData.dateFrom !== expectedHeader.dateFrom ||
            scheduleData.dateTo !== expectedHeader.dateTo
          ) {
            throw new Error(
              'Zakres grafiku zmienił się. Odśwież widok.'
            )
          }

          const existingDays = daySnapshots
            .filter(daySnapshot => daySnapshot.exists())
            .map(daySnapshot => ({
              id: daySnapshot.id,
              ...daySnapshot.data()
            }))
          const prepared = prepareSchedulePublication({
            schedule: {
              id: scheduleSnapshot.id,
              ...scheduleData
            },
            publishUntil,
            days: existingDays,
            expectedPublicationStatus:
              expectedHeader.publicationStatus,
            expectedPublishedUntil:
              expectedHeader.publishedUntil || null,
            expectedPublishedRevision:
              Number(expectedHeader.publishedRevision) || 0,
            expectedDayRevisions
          })
          const preparedDaysByDate = new Map(
            prepared.days.map(day => [day.date, day])
          )
          const publishedAt = serverTimestamp()
          const isFirstPublication =
            scheduleData.publicationStatus === 'unpublished'
          const wasPreviouslyPublished =
            expectedHeader.notificationPublicationSequence > 0 ||
            legacyNotificationEventSnapshot.exists() ||
            scheduleData.publicationStatus !== 'unpublished'
          const headerUpdate = {
            ...prepared.header,
            notificationPublicationSequence:
              notificationPublication.publicationSequence,
            notificationPublicationEventId:
              notificationPublication.eventId,
            lastPublishedAt: publishedAt,
            lastPublishedByEmployeeId: performer.employeeId,
            lastPublishedByEmployeeNameSnapshot:
              performer.employeeNameSnapshot,
            lastPublishedByAuthUid: performer.authUid,
            updatedAt: publishedAt
          }

          if (isFirstPublication) {
            headerUpdate.publishedAt = publishedAt
            headerUpdate.publishedByEmployeeId = performer.employeeId
            headerUpdate.publishedByEmployeeNameSnapshot =
              performer.employeeNameSnapshot
            headerUpdate.publishedByAuthUid = performer.authUid
          }

          const publicProjection = preparePublicScheduleProjection({
            previousSchedule: {
              id: scheduleSnapshot.id,
              ...scheduleData
            },
            publishedSchedule: {
              id: scheduleSnapshot.id,
              ...scheduleData,
              ...headerUpdate
            },
            publishedDays: prepared.days,
            existingHeader: publicScheduleSnapshot.exists()
              ? {
                  id: publicScheduleSnapshot.id,
                  ...publicScheduleSnapshot.data()
                }
              : null,
            existingDays: publicDaySnapshots
              .filter(snapshot => snapshot.exists())
              .map(snapshot => ({
                id: snapshot.id,
                ...snapshot.data()
              })),
            publishedAt,
            updatedAt: publishedAt
          })
          const publicDayRefsByDate = new Map(
            publicDayRefs.map((publicDayRef, index) => [
              dateKeys[index],
              publicDayRef
            ])
          )

          daySnapshots.forEach(daySnapshot => {
            if (!daySnapshot.exists()) return

            const publishedDay = preparedDaysByDate.get(
              daySnapshot.id
            )

            transaction.update(daySnapshot.ref, {
              publishedShifts: publishedDay.publishedShifts,
              publishedRevision: publishedDay.publishedRevision,
              hasUnpublishedChanges: false,
              updatedAt: publishedAt
            })
          })
          publicProjection.daysToCreate.forEach(publicDay => {
            transaction.set(
              publicDayRefsByDate.get(publicDay.date),
              publicDay
            )
          })
          transaction.update(scheduleRef, headerUpdate)
          transaction.set(publicScheduleRef, publicProjection.header)
          transaction.set(
            notificationEventRef,
            buildSchedulePublishedEvent({
              restaurantId,
              scheduleId,
              publicationSequence:
                notificationPublication.publicationSequence,
              isRepublish: wasPreviouslyPublished,
              createdAt: publishedAt,
              createdByAuthUid: auth.currentUser?.uid || null
            })
          )

          return {
            schedule: {
              ...scheduleData,
              id: scheduleSnapshot.id,
              ...headerUpdate
            },
            days: prepared.days,
            publicProjection,
            publishedUntil: publishUntil
          }
        }
      )

      result.days.forEach(publishedDay => {
        const dayIndex = currentDays.value.findIndex(
          day => day.id === publishedDay.id
        )

        if (dayIndex !== -1) {
          currentDays.value[dayIndex] = publishedDay
        }
      })

      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }

      const scheduleIndex = schedules.value.findIndex(
        schedule => schedule.id === result.schedule.id
      )

      if (scheduleIndex !== -1) {
        schedules.value[scheduleIndex] = result.schedule
      }

      return result
    }

    const publishScheduleChanges = async ({
      scheduleId,
      expectedSchedule
    } = {}) => {
      const authorizationStore = useAuthorizationStore()
      authorizationStore.requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !scheduleId) {
        throw new Error('Brak danych grafiku do publikacji zmian.')
      }

      if (!canPublishSchedule({
        employeePermissions: authorizationStore.permissions,
        isOwner: authorizationStore.isOwner,
        isFirebaseEmployee: authorizationStore.isFirebaseEmployee
      })) {
        throw new Error(
          'Nie masz uprawnienia do publikowania zmian grafiku.'
        )
      }

      const expectedHeader = {
        ...(expectedSchedule || {}),
        id: scheduleId,
        publishedUntil: expectedSchedule?.publishedUntil ?? null,
        publishedRevision:
          Number(expectedSchedule?.publishedRevision) || 0,
        notificationPublicationSequence:
          Number(expectedSchedule?.notificationPublicationSequence) || 0
      }
      const notificationPublication =
        getNextSchedulePublicationNotification({
          scheduleId,
          previousSequence:
            expectedHeader.notificationPublicationSequence
        })
      const publishedDateKeys = getDateKeysInRange(
        expectedHeader.dateFrom,
        expectedHeader.publishedUntil
      )
      const scheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki',
        scheduleId
      )
      const publicScheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki_opublikowane',
        scheduleId
      )
      const dayRefs = publishedDateKeys.map(dateKey => doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        getScheduleDayDocumentId(dateKey)
      ))
      const publicDayRefs = publishedDateKeys.map(dateKey => doc(
        db,
        'users',
        restaurantId,
        'grafik_opublikowane_dni',
        getScheduleDayDocumentId(dateKey)
      ))
      const notificationEventRef = doc(
        db,
        'restaurants',
        restaurantId,
        'notificationEvents',
        notificationPublication.eventId
      )
      const legacyNotificationEventRef = doc(
        db,
        'restaurants',
        restaurantId,
        'notificationEvents',
        buildLegacySchedulePublishedEventId(scheduleId)
      )
      const auth = getAuth()
      const performer = {
        employeeId: authorizationStore.employeeId || null,
        employeeNameSnapshot:
          authorizationStore.employeeNameSnapshot || null,
        authUid: authorizationStore.isEmployee
          ? null
          : auth.currentUser?.uid || null
      }

      const result = await runTransaction(db, async transaction => {
        const snapshots = await Promise.all([
          transaction.get(scheduleRef),
          transaction.get(publicScheduleRef),
          ...dayRefs.map(dayRef => transaction.get(dayRef)),
          ...publicDayRefs.map(dayRef => transaction.get(dayRef)),
          transaction.get(notificationEventRef),
          transaction.get(legacyNotificationEventRef)
        ])
        const scheduleSnapshot = snapshots[0]
        const publicScheduleSnapshot = snapshots[1]
        const daySnapshots = snapshots.slice(2, 2 + dayRefs.length)
        const publicDaySnapshots = snapshots.slice(
          2 + dayRefs.length,
          2 + dayRefs.length + publicDayRefs.length
        )
        const notificationEventSnapshot = snapshots.at(-2)
        const legacyNotificationEventSnapshot = snapshots.at(-1)

        if (!scheduleSnapshot.exists()) {
          throw new Error('Nie znaleziono nagĹ‚Ăłwka grafiku.')
        }

        const scheduleData = scheduleSnapshot.data()
        if (
          (Number(scheduleData.notificationPublicationSequence) || 0) !==
            expectedHeader.notificationPublicationSequence
        ) {
          throw new Error(
            'Grafik został opublikowany na innym urządzeniu. Odśwież widok.'
          )
        }
        if (notificationEventSnapshot.exists()) {
          throw new Error(
            'Ta publikacja została już zapisana. Odśwież widok.'
          )
        }
        const existingDays = daySnapshots
          .filter(snapshot => snapshot.exists())
          .map(snapshot => ({
            id: snapshot.id,
            ...snapshot.data()
          }))
        const prepared = prepareSchedulePublicationChanges({
          schedule: {
            id: scheduleSnapshot.id,
            ...scheduleData
          },
          days: existingDays,
          expectedPublicationStatus:
            expectedHeader.publicationStatus,
          expectedPublishedUntil:
            expectedHeader.publishedUntil,
          expectedPublishedRevision:
            expectedHeader.publishedRevision
        })
        const publishedAt = serverTimestamp()
        const headerUpdate = {
          ...prepared.header,
          notificationPublicationSequence:
            notificationPublication.publicationSequence,
          notificationPublicationEventId:
            notificationPublication.eventId,
          lastPublishedAt: publishedAt,
          lastPublishedByEmployeeId: performer.employeeId,
          lastPublishedByEmployeeNameSnapshot:
            performer.employeeNameSnapshot,
          lastPublishedByAuthUid: performer.authUid,
          updatedAt: publishedAt
        }
        const publicProjection = preparePublicScheduleChangesProjection({
          previousSchedule: {
            id: scheduleSnapshot.id,
            ...scheduleData
          },
          publishedSchedule: {
            id: scheduleSnapshot.id,
            ...scheduleData,
            ...headerUpdate
          },
          previousDays: prepared.previousDays,
          publishedDays: prepared.days,
          existingHeader: publicScheduleSnapshot.exists()
            ? {
                id: publicScheduleSnapshot.id,
                ...publicScheduleSnapshot.data()
              }
            : null,
          existingDays: publicDaySnapshots
            .filter(snapshot => snapshot.exists())
            .map(snapshot => ({
              id: snapshot.id,
              ...snapshot.data()
            })),
          updatedAt: publishedAt
        })
        const preparedDaysByDate = new Map(
          prepared.days.map(day => [day.date, day])
        )
        const publicDaysByDate = new Map(
          publicProjection.days.map(day => [day.date, day])
        )

        daySnapshots.forEach(daySnapshot => {
          const preparedDay = preparedDaysByDate.get(daySnapshot.id)

          if (!preparedDay) return

          transaction.update(daySnapshot.ref, {
            publishedShifts: preparedDay.publishedShifts,
            publishedRevision: preparedDay.publishedRevision,
            hasUnpublishedChanges: false,
            updatedAt: publishedAt
          })
          transaction.set(
            publicDayRefs[publishedDateKeys.indexOf(daySnapshot.id)],
            publicDaysByDate.get(daySnapshot.id)
          )
        })
        transaction.update(scheduleRef, headerUpdate)
        transaction.set(publicScheduleRef, publicProjection.header)
        transaction.set(
          notificationEventRef,
          buildSchedulePublishedEvent({
            restaurantId,
            scheduleId,
            publicationSequence:
              notificationPublication.publicationSequence,
            isRepublish:
              expectedHeader.notificationPublicationSequence > 0 ||
              legacyNotificationEventSnapshot.exists() ||
              scheduleData.publicationStatus !== 'unpublished',
            createdAt: publishedAt,
            createdByAuthUid: auth.currentUser?.uid || null
          })
        )

        return {
          schedule: {
            id: scheduleSnapshot.id,
            ...scheduleData,
            ...headerUpdate
          },
          days: prepared.days,
          publicProjection
        }
      })

      result.days.forEach(publishedDay => {
        const dayIndex = currentDays.value.findIndex(
          day => day.id === publishedDay.id
        )

        if (dayIndex !== -1) {
          currentDays.value[dayIndex] = publishedDay
        }
      })

      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }

      const scheduleIndex = schedules.value.findIndex(
        schedule => schedule.id === result.schedule.id
      )

      if (scheduleIndex !== -1) {
        schedules.value[scheduleIndex] = result.schedule
      }

      return result
    }

    const unpublishSchedule = async ({
      scheduleId,
      expectedSchedule = null
    } = {}) => {
      const authorizationStore = useAuthorizationStore()
      authorizationStore.requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !scheduleId) {
        throw new Error('Brak danych grafiku do wycofania publikacji.')
      }

      const auth = getAuth()
      const hasEmployeeSession = authorizationStore.isEmployee

      if (!canUnpublishSchedule({
        employeePermissions: authorizationStore.permissions,
        isOwner: authorizationStore.isOwner,
        isFirebaseEmployee: authorizationStore.isFirebaseEmployee
      })) {
        throw new Error(
          'Nie masz uprawnienia do wycofania publikacji grafiku.'
        )
      }

      const scheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki',
        scheduleId
      )
      let expectedHeader = expectedSchedule

      if (
        !expectedHeader?.dateFrom ||
        !expectedHeader?.dateTo ||
        !expectedHeader?.publicationStatus
      ) {
        const scheduleSnapshot = await getDoc(scheduleRef)

        if (!scheduleSnapshot.exists()) {
          throw new Error('Nie znaleziono nagłówka grafiku.')
        }

        expectedHeader = {
          id: scheduleSnapshot.id,
          ...scheduleSnapshot.data()
        }
      }

      expectedHeader = {
        ...expectedHeader,
        id: scheduleId,
        publishedUntil: expectedHeader.publishedUntil ?? null,
        publishedRevision:
          Number(expectedHeader.publishedRevision) || 0
      }

      const dateKeys = getUnpublicationDateKeys(expectedHeader)
      assertAtomicUnpublicationSize(dateKeys.length)
      const dayRefs = dateKeys.map(dateKey => doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        getScheduleDayDocumentId(dateKey)
      ))
      const publicScheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki_opublikowane',
        scheduleId
      )
      const publicDayRefs = dateKeys.map(dateKey => doc(
        db,
        'users',
        restaurantId,
        'grafik_opublikowane_dni',
        getScheduleDayDocumentId(dateKey)
      ))

      const result = await runTransaction(db, async transaction => {
        const withdrawalSnapshots = await Promise.all([
          transaction.get(scheduleRef),
          ...dayRefs.map(dayRef => transaction.get(dayRef)),
          transaction.get(publicScheduleRef),
          ...publicDayRefs.map(publicDayRef => (
            transaction.get(publicDayRef)
          ))
        ])
        const scheduleSnapshot = withdrawalSnapshots[0]
        const daySnapshots = withdrawalSnapshots.slice(
          1,
          1 + dayRefs.length
        )
        const publicScheduleSnapshot = withdrawalSnapshots[
          1 + dayRefs.length
        ]
        const publicDaySnapshots = withdrawalSnapshots.slice(
          2 + dayRefs.length
        )

        if (!scheduleSnapshot.exists()) {
          throw new Error('Nie znaleziono nagłówka grafiku.')
        }

        const scheduleData = scheduleSnapshot.data()

        if (
          scheduleData.dateFrom !== expectedHeader.dateFrom ||
          scheduleData.dateTo !== expectedHeader.dateTo
        ) {
          throw new Error(
            'Zakres grafiku zmienił się. Odśwież widok.'
          )
        }

        const existingDays = daySnapshots
          .filter(daySnapshot => daySnapshot.exists())
          .map(daySnapshot => ({
            id: daySnapshot.id,
            ...daySnapshot.data()
          }))
        const existingPublicHeader = publicScheduleSnapshot.exists()
          ? {
              id: publicScheduleSnapshot.id,
              ...publicScheduleSnapshot.data()
            }
          : null
        const existingPublicDays = publicDaySnapshots
          .filter(snapshot => snapshot.exists())
          .map(snapshot => ({
            id: snapshot.id,
            ...snapshot.data()
          }))
        const prepared = prepareScheduleUnpublication({
          schedule: {
            id: scheduleSnapshot.id,
            ...scheduleData
          },
          days: existingDays,
          publicHeader: existingPublicHeader,
          publicDays: existingPublicDays,
          expectedPublicationStatus:
            expectedHeader.publicationStatus,
          expectedPublishedUntil:
            expectedHeader.publishedUntil,
          expectedPublishedRevision:
            expectedHeader.publishedRevision
        })
        const resetDaysByDate = new Map(
          prepared.days.map(day => [day.date, day])
        )
        const publicDaySnapshotsByDate = new Map(
          publicDaySnapshots.map(snapshot => [
            snapshot.id,
            snapshot
          ])
        )
        const updatedAt = serverTimestamp()
        const headerUpdate = {
          ...prepared.header,
          updatedAt
        }

        daySnapshots.forEach(daySnapshot => {
          const resetDay = resetDaysByDate.get(daySnapshot.id)

          transaction.update(daySnapshot.ref, {
            publishedShifts: resetDay.publishedShifts,
            publishedRevision: resetDay.publishedRevision,
            hasUnpublishedChanges: false,
            updatedAt
          })
        })
        prepared.publicDayDateKeysToDelete.forEach(dateKey => {
          transaction.delete(
            publicDaySnapshotsByDate.get(dateKey).ref
          )
        })

        if (prepared.publicHeaderShouldDelete) {
          transaction.delete(publicScheduleRef)
        }

        transaction.update(scheduleRef, headerUpdate)

        return {
          schedule: {
            ...scheduleData,
            id: scheduleSnapshot.id,
            ...headerUpdate
          },
          days: prepared.days
        }
      })

      result.days.forEach(resetDay => {
        const dayIndex = currentDays.value.findIndex(
          day => day.id === resetDay.id
        )

        if (dayIndex !== -1) {
          currentDays.value[dayIndex] = resetDay
        }
      })

      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }

      const scheduleIndex = schedules.value.findIndex(
        schedule => schedule.id === result.schedule.id
      )

      if (scheduleIndex !== -1) {
        schedules.value[scheduleIndex] = result.schedule
      }

      return result
    }

    const fetchPlanningContext = async scheduleId => {
      const restaurantId = await getRestaurantId()

      currentPlanningContext.value = null
      planningEmployees.value = []
      planningPositions.value = []
      planningEmploymentProfiles.value = []
      planningGeneratorSettings.value = {}
      availabilityEntries.value = []

      if (!restaurantId || !scheduleId) {
        return null
      }

      const planningContextQuery = query(
        collection(
          db,
          'users',
          restaurantId,
          PLANNING_CONTEXT_COLLECTION
        ),
        where('scheduleId', '==', scheduleId)
      )
      const snapshot = await getDocs(planningContextQuery)
      const planningContext = hydratePlanningContext(
        snapshot.docs.map(documentSnapshot => ({
          id: documentSnapshot.id,
          ...documentSnapshot.data()
        }))
      )

      currentPlanningContext.value = planningContext
      planningEmployees.value = planningContext.employees
      planningPositions.value = planningContext.positions
      planningEmploymentProfiles.value =
        planningContext.employmentProfiles
      planningGeneratorSettings.value =
        planningContext.generatorSettings
      availabilityEntries.value = planningContext.availabilityEntries

      return planningContext
    }

    const updateWorkingShift = async ({
      scheduleId,
      dayId,
      shiftId,
      employeeId,
      employeeNameSnapshot = null,
      decision = null,
      warnings = []
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId) {
        throw new Error('Nie udało się rozpoznać restauracji.')
      }

      if (!scheduleId || !dayId || !shiftId) {
        throw new Error('Brak danych zmiany do zapisania.')
      }

      const scheduleDayId = getScheduleDayDocumentId(dayId)

      const normalizedWarnings = Array.isArray(warnings)
        ? warnings.filter(Boolean).map(String)
        : []
      const normalizedEmployeeName = String(
        employeeNameSnapshot || ''
      ).trim()

      if (employeeId && !normalizedEmployeeName) {
        throw new Error(
          'Nie udało się zapisać nazwy pracownika w historii grafiku.'
        )
      }
      const scheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki',
        scheduleId
      )
      const dayRef = doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        scheduleDayId
      )

      const result = await runTransaction(db, async transaction => {
        const daySnapshot = await transaction.get(dayRef)
        const scheduleSnapshot = await transaction.get(scheduleRef)

        if (!daySnapshot.exists()) {
          throw new Error('Nie znaleziono dnia grafiku.')
        }

        if (!scheduleSnapshot.exists()) {
          throw new Error('Nie znaleziono nagłówka grafiku.')
        }

        const dayData = daySnapshot.data()
        const scheduleData = scheduleSnapshot.data()

        assertScheduleDayBelongsToSchedule(dayData, scheduleId)
        if (dayData.isClosed === true) {
          throw new Error('W dniu „Lokal nieczynny” nie można przydzielać zmian.')
        }

        const workingShifts = Array.isArray(dayData.workingShifts)
          ? dayData.workingShifts
          : []
        const shiftIndex = workingShifts.findIndex(
          shift => shift.id === shiftId
        )

        if (shiftIndex === -1) {
          throw new Error('Nie znaleziono wybranego wakatu.')
        }

        const nextEmployeeId = employeeId || null
        const nextShifts = workingShifts.map((shift, index) => {
          if (index !== shiftIndex) {
            return shift
          }

          return nextEmployeeId
            ? assignShiftManually(shift, {
                employeeId: nextEmployeeId,
                employeeNameSnapshot: normalizedEmployeeName,
                decision,
                warnings: normalizedWarnings
              })
            : clearRegularVacancyAssignment(shift)
        })
        const employeeIds = [
          ...new Set(
            nextShifts
              .map(shift => shift.employeeId)
              .filter(Boolean)
          )
        ]
        const previousCounters = getWorkingShiftCounters(workingShifts)
        const nextCounters = getWorkingShiftCounters(nextShifts)
        const assignedDelta =
          nextCounters.assignedCount - previousCounters.assignedCount
        const unfilledDelta =
          nextCounters.unfilledCount - previousCounters.unfilledCount
        const nextAssignedCount = Math.max(
          0,
          (Number(scheduleData.assignedCount) || 0) + assignedDelta
        )
        const nextUnfilledCount = Math.max(
          0,
          (Number(scheduleData.unfilledCount) || 0) + unfilledDelta
        )
        const publicationState = getWorkingEditPublicationState({
          day: dayData,
          schedule: scheduleData,
          nextWorkingShifts: nextShifts,
          knownDays: currentDays.value
        })
        const nextDay = {
          ...dayData,
          id: daySnapshot.id,
          workingShifts: nextShifts,
          employeeIds,
          workingRevision:
            (Number(dayData.workingRevision) || 0) + 1,
          hasUnpublishedChanges:
            publicationState.dayHasUnpublishedChanges
        }
        const nextSchedule = {
          ...scheduleData,
          id: scheduleSnapshot.id,
          assignedCount: nextAssignedCount,
          unfilledCount: nextUnfilledCount,
          workingRevision:
            (Number(scheduleData.workingRevision) || 0) + 1,
          hasUnpublishedChanges:
            publicationState.scheduleHasUnpublishedChanges,
          unpublishedChangedDayIds:
            publicationState.unpublishedChangedDayIds
        }

        transaction.update(dayRef, {
          workingShifts: nextShifts,
          employeeIds,
          workingRevision: nextDay.workingRevision,
          hasUnpublishedChanges:
            publicationState.dayHasUnpublishedChanges,
          updatedAt: serverTimestamp()
        })

        transaction.update(scheduleRef, {
          assignedCount: nextAssignedCount,
          unfilledCount: nextSchedule.unfilledCount,
          workingRevision: nextSchedule.workingRevision,
          hasUnpublishedChanges:
            publicationState.scheduleHasUnpublishedChanges,
          unpublishedChangedDayIds:
            publicationState.unpublishedChangedDayIds,
          updatedAt: serverTimestamp()
        })

        return {
          day: nextDay,
          schedule: nextSchedule
        }
      })

      const dayIndex = currentDays.value.findIndex(
        day => day.id === result.day.id
      )

      if (dayIndex !== -1) {
        currentDays.value[dayIndex] = result.day
      }

      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }

      return result
    }

    const splitWorkingShift = async ({
      scheduleId,
      dayId,
      shiftId,
      boundaryTimes,
      expectedScheduleRevision,
      expectedDayRevision
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()
      if (!restaurantId) {
        throw new Error('Nie udało się rozpoznać restauracji.')
      }
      if (!scheduleId || !dayId || !shiftId) {
        throw new Error('Brak danych wakatu do podziału.')
      }

      const scheduleRef = doc(db, 'users', restaurantId, 'grafiki', scheduleId)
      const dayRef = doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        getScheduleDayDocumentId(dayId)
      )

      const result = await runTransaction(db, async transaction => {
        const daySnapshot = await transaction.get(dayRef)
        const scheduleSnapshot = await transaction.get(scheduleRef)
        if (!daySnapshot.exists()) throw new Error('Nie znaleziono dnia grafiku.')
        if (!scheduleSnapshot.exists()) throw new Error('Nie znaleziono nagłówka grafiku.')

        const dayData = daySnapshot.data()
        const scheduleData = scheduleSnapshot.data()
        assertScheduleDayBelongsToSchedule(dayData, scheduleId)
        if (dayData.isClosed === true) {
          throw new Error('W dniu „Lokal nieczynny” nie można dzielić zmian.')
        }
        assertShiftSplitRevision({
          schedule: scheduleData,
          day: dayData,
          expectedScheduleRevision,
          expectedDayRevision
        })

        const workingShifts = Array.isArray(dayData.workingShifts)
          ? dayData.workingShifts
          : []
        const shiftIndex = workingShifts.findIndex(shift => shift.id === shiftId)
        if (shiftIndex === -1) throw new Error('Nie znaleziono wybranego wakatu.')

        const segments = splitRegularVacancy({
          shift: workingShifts[shiftIndex],
          boundaryTimes
        })
        const nextShifts = [
          ...workingShifts.slice(0, shiftIndex),
          ...segments,
          ...workingShifts.slice(shiftIndex + 1)
        ]
        const previousCounters = getWorkingShiftCounters(workingShifts)
        const nextCounters = getWorkingShiftCounters(nextShifts)
        const employeeIds = [...new Set(
          nextShifts.map(shift => shift.employeeId).filter(Boolean)
        )]
        const publicationState = getWorkingEditPublicationState({
          day: dayData,
          schedule: scheduleData,
          nextWorkingShifts: nextShifts,
          knownDays: currentDays.value
        })
        const nextDay = {
          ...dayData,
          id: daySnapshot.id,
          workingShifts: nextShifts,
          employeeIds,
          workingRevision: (Number(dayData.workingRevision) || 0) + 1,
          hasUnpublishedChanges: publicationState.dayHasUnpublishedChanges
        }
        const nextSchedule = {
          ...scheduleData,
          id: scheduleSnapshot.id,
          assignedCount: Math.max(0,
            (Number(scheduleData.assignedCount) || 0) +
            nextCounters.assignedCount - previousCounters.assignedCount
          ),
          unfilledCount: Math.max(0,
            (Number(scheduleData.unfilledCount) || 0) +
            nextCounters.unfilledCount - previousCounters.unfilledCount
          ),
          workingRevision: (Number(scheduleData.workingRevision) || 0) + 1,
          hasUnpublishedChanges: publicationState.scheduleHasUnpublishedChanges,
          unpublishedChangedDayIds: publicationState.unpublishedChangedDayIds
        }

        transaction.update(dayRef, {
          workingShifts: nextShifts,
          employeeIds,
          workingRevision: nextDay.workingRevision,
          hasUnpublishedChanges: nextDay.hasUnpublishedChanges,
          updatedAt: serverTimestamp()
        })
        transaction.update(scheduleRef, {
          assignedCount: nextSchedule.assignedCount,
          unfilledCount: nextSchedule.unfilledCount,
          workingRevision: nextSchedule.workingRevision,
          hasUnpublishedChanges: nextSchedule.hasUnpublishedChanges,
          unpublishedChangedDayIds: nextSchedule.unpublishedChangedDayIds,
          updatedAt: serverTimestamp()
        })
        return { day: nextDay, schedule: nextSchedule, segments }
      })

      const dayIndex = currentDays.value.findIndex(day => day.id === result.day.id)
      if (dayIndex !== -1) currentDays.value[dayIndex] = result.day
      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }
      return result
    }

    const splitAndAssignWorkingShift = async ({
      scheduleId,
      dayId,
      shiftId,
      boundaryTime,
      assignedPart,
      employeeId,
      employeeNameSnapshot,
      decision = null,
      warnings = [],
      expectedScheduleRevision,
      expectedDayRevision
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()
      if (!restaurantId) {
        throw new Error('Nie udało się rozpoznać restauracji.')
      }
      if (!scheduleId || !dayId || !shiftId || !employeeId) {
        throw new Error('Brak danych podziału i przypisania zmiany.')
      }

      const normalizedEmployeeName = String(employeeNameSnapshot || '').trim()
      if (!normalizedEmployeeName) {
        throw new Error('Nie udało się zapisać nazwy pracownika w historii grafiku.')
      }
      const normalizedWarnings = Array.isArray(warnings)
        ? warnings.filter(Boolean).map(String)
        : []
      const scheduleRef = doc(db, 'users', restaurantId, 'grafiki', scheduleId)
      const dayRef = doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        getScheduleDayDocumentId(dayId)
      )

      const result = await runTransaction(db, async transaction => {
        const daySnapshot = await transaction.get(dayRef)
        const scheduleSnapshot = await transaction.get(scheduleRef)
        if (!daySnapshot.exists()) throw new Error('Nie znaleziono dnia grafiku.')
        if (!scheduleSnapshot.exists()) throw new Error('Nie znaleziono nagłówka grafiku.')

        const dayData = daySnapshot.data()
        const scheduleData = scheduleSnapshot.data()
        assertScheduleDayBelongsToSchedule(dayData, scheduleId)
        if (dayData.isClosed === true) {
          throw new Error('W dniu „Lokal nieczynny” nie można przydzielać zmian.')
        }
        assertShiftSplitRevision({
          schedule: scheduleData,
          day: dayData,
          expectedScheduleRevision,
          expectedDayRevision
        })

        const workingShifts = Array.isArray(dayData.workingShifts)
          ? dayData.workingShifts
          : []
        const shiftIndex = workingShifts.findIndex(shift => shift.id === shiftId)
        if (shiftIndex === -1) throw new Error('Nie znaleziono wybranego wakatu.')

        const splitResult = splitAndAssignRegularVacancy({
          shift: workingShifts[shiftIndex],
          boundaryTime,
          assignedPart,
          employeeId,
          employeeNameSnapshot: normalizedEmployeeName,
          warnings: normalizedWarnings,
          decision
        })
        const nextShifts = [
          ...workingShifts.slice(0, shiftIndex),
          ...splitResult.segments,
          ...workingShifts.slice(shiftIndex + 1)
        ]
        const previousCounters = getWorkingShiftCounters(workingShifts)
        const nextCounters = getWorkingShiftCounters(nextShifts)
        const employeeIds = [...new Set(
          nextShifts.map(shift => shift.employeeId).filter(Boolean)
        )]
        const publicationState = getWorkingEditPublicationState({
          day: dayData,
          schedule: scheduleData,
          nextWorkingShifts: nextShifts,
          knownDays: currentDays.value
        })
        const nextDay = {
          ...dayData,
          id: daySnapshot.id,
          workingShifts: nextShifts,
          employeeIds,
          workingRevision: (Number(dayData.workingRevision) || 0) + 1,
          hasUnpublishedChanges: publicationState.dayHasUnpublishedChanges
        }
        const nextSchedule = {
          ...scheduleData,
          id: scheduleSnapshot.id,
          assignedCount: Math.max(
            0,
            (Number(scheduleData.assignedCount) || 0) +
              nextCounters.assignedCount - previousCounters.assignedCount
          ),
          unfilledCount: Math.max(
            0,
            (Number(scheduleData.unfilledCount) || 0) +
              nextCounters.unfilledCount - previousCounters.unfilledCount
          ),
          workingRevision: (Number(scheduleData.workingRevision) || 0) + 1,
          hasUnpublishedChanges: publicationState.scheduleHasUnpublishedChanges,
          unpublishedChangedDayIds: publicationState.unpublishedChangedDayIds
        }

        transaction.update(dayRef, {
          workingShifts: nextShifts,
          employeeIds,
          workingRevision: nextDay.workingRevision,
          hasUnpublishedChanges: nextDay.hasUnpublishedChanges,
          updatedAt: serverTimestamp()
        })
        transaction.update(scheduleRef, {
          assignedCount: nextSchedule.assignedCount,
          unfilledCount: nextSchedule.unfilledCount,
          workingRevision: nextSchedule.workingRevision,
          hasUnpublishedChanges: nextSchedule.hasUnpublishedChanges,
          unpublishedChangedDayIds: nextSchedule.unpublishedChangedDayIds,
          updatedAt: serverTimestamp()
        })

        return {
          day: nextDay,
          schedule: nextSchedule,
          assignedSegment: splitResult.assignedSegment,
          vacancySegment: splitResult.vacancySegment
        }
      })

      const dayIndex = currentDays.value.findIndex(day => day.id === result.day.id)
      if (dayIndex !== -1) currentDays.value[dayIndex] = result.day
      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }
      return result
    }

    const restoreSplitWorkingShift = async ({
      scheduleId,
      dayId,
      requirementId,
      expectedScheduleRevision,
      expectedDayRevision
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()
      if (!restaurantId) {
        throw new Error('Nie udało się rozpoznać restauracji.')
      }
      if (!scheduleId || !dayId || !requirementId) {
        throw new Error('Brak danych podzielonego wakatu.')
      }

      const scheduleRef = doc(db, 'users', restaurantId, 'grafiki', scheduleId)
      const dayRef = doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        getScheduleDayDocumentId(dayId)
      )

      const result = await runTransaction(db, async transaction => {
        const daySnapshot = await transaction.get(dayRef)
        const scheduleSnapshot = await transaction.get(scheduleRef)
        if (!daySnapshot.exists()) throw new Error('Nie znaleziono dnia grafiku.')
        if (!scheduleSnapshot.exists()) throw new Error('Nie znaleziono nagłówka grafiku.')

        const dayData = daySnapshot.data()
        const scheduleData = scheduleSnapshot.data()
        assertScheduleDayBelongsToSchedule(dayData, scheduleId)
        assertShiftSplitRevision({
          schedule: scheduleData,
          day: dayData,
          expectedScheduleRevision,
          expectedDayRevision
        })

        const workingShifts = Array.isArray(dayData.workingShifts)
          ? dayData.workingShifts
          : []
        const segmentIndexes = workingShifts.reduce((indexes, shift, index) => {
          if (shift?.requirementId === requirementId) indexes.push(index)
          return indexes
        }, [])
        if (!segmentIndexes.length) {
          throw new Error('Nie znaleziono podzielonego wakatu.')
        }

        const segments = segmentIndexes.map(index => workingShifts[index])
        const restoredShift = restoreSplitVacancy(segments)
        const firstIndex = Math.min(...segmentIndexes)
        const segmentIndexSet = new Set(segmentIndexes)
        const nextShifts = workingShifts.flatMap((shift, index) => {
          if (index === firstIndex) return [restoredShift]
          if (segmentIndexSet.has(index)) return []
          return [shift]
        })
        const previousCounters = getWorkingShiftCounters(workingShifts)
        const nextCounters = getWorkingShiftCounters(nextShifts)
        const employeeIds = [...new Set(
          nextShifts.map(shift => shift.employeeId).filter(Boolean)
        )]
        const publicationState = getWorkingEditPublicationState({
          day: dayData,
          schedule: scheduleData,
          nextWorkingShifts: nextShifts,
          knownDays: currentDays.value
        })
        const nextDay = {
          ...dayData,
          id: daySnapshot.id,
          workingShifts: nextShifts,
          employeeIds,
          workingRevision: (Number(dayData.workingRevision) || 0) + 1,
          hasUnpublishedChanges: publicationState.dayHasUnpublishedChanges
        }
        const nextSchedule = {
          ...scheduleData,
          id: scheduleSnapshot.id,
          assignedCount: Math.max(0,
            (Number(scheduleData.assignedCount) || 0) +
            nextCounters.assignedCount - previousCounters.assignedCount
          ),
          unfilledCount: Math.max(0,
            (Number(scheduleData.unfilledCount) || 0) +
            nextCounters.unfilledCount - previousCounters.unfilledCount
          ),
          workingRevision: (Number(scheduleData.workingRevision) || 0) + 1,
          hasUnpublishedChanges: publicationState.scheduleHasUnpublishedChanges,
          unpublishedChangedDayIds: publicationState.unpublishedChangedDayIds
        }

        transaction.update(dayRef, {
          workingShifts: nextShifts,
          employeeIds,
          workingRevision: nextDay.workingRevision,
          hasUnpublishedChanges: nextDay.hasUnpublishedChanges,
          updatedAt: serverTimestamp()
        })
        transaction.update(scheduleRef, {
          assignedCount: nextSchedule.assignedCount,
          unfilledCount: nextSchedule.unfilledCount,
          workingRevision: nextSchedule.workingRevision,
          hasUnpublishedChanges: nextSchedule.hasUnpublishedChanges,
          unpublishedChangedDayIds: nextSchedule.unpublishedChangedDayIds,
          updatedAt: serverTimestamp()
        })
        return { day: nextDay, schedule: nextSchedule, restoredShift }
      })

      const dayIndex = currentDays.value.findIndex(day => day.id === result.day.id)
      if (dayIndex !== -1) currentDays.value[dayIndex] = result.day
      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }
      return result
    }

    const copySplitWorkingShift = async ({
      scheduleId,
      sourceDayId,
      sourceRequirementId,
      targets = [],
      includeAssignments = false,
      expectedScheduleRevision,
      expectedSourceDayRevision
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()
      if (!restaurantId) {
        throw new Error('Nie udało się rozpoznać restauracji.')
      }
      if (!scheduleId || !sourceDayId || !sourceRequirementId) {
        throw new Error('Brak danych podziału do skopiowania.')
      }
      if (!Array.isArray(targets) || !targets.length) {
        throw new Error('Wybierz co najmniej jeden wakat docelowy.')
      }

      const uniqueTargetKeys = new Set()
      targets.forEach(target => {
        const key = `${target?.dayId || ''}::${target?.shiftId || ''}`
        if (!target?.dayId || !target?.shiftId || uniqueTargetKeys.has(key)) {
          throw new Error('Lista wakatów docelowych jest nieprawidłowa.')
        }
        uniqueTargetKeys.add(key)
      })

      const targetDayIds = [...new Set(targets.map(target => target.dayId))]
      const readDayIds = [...new Set([sourceDayId, ...targetDayIds])]
      if (readDayIds.length + 1 > FIRESTORE_ATOMIC_WRITE_LIMIT) {
        throw new Error('Wybrano zbyt wiele dni do jednego kopiowania.')
      }

      const scheduleRef = doc(db, 'users', restaurantId, 'grafiki', scheduleId)
      const dayRefs = readDayIds.map(dayId => doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        getScheduleDayDocumentId(dayId)
      ))

      const result = await runTransaction(db, async transaction => {
        const scheduleSnapshot = await transaction.get(scheduleRef)
        const daySnapshots = []
        for (const dayRef of dayRefs) {
          daySnapshots.push(await transaction.get(dayRef))
        }
        if (!scheduleSnapshot.exists()) {
          throw new Error('Nie znaleziono nagłówka grafiku.')
        }
        if (daySnapshots.some(snapshot => !snapshot.exists())) {
          throw new Error(
            'Jeden z wybranych dni już nie istnieje. Wyjdź z tego grafiku i otwórz go ponownie.'
          )
        }

        const scheduleData = scheduleSnapshot.data()
        const daysById = new Map(daySnapshots.map(snapshot => [
          snapshot.id,
          { id: snapshot.id, ...snapshot.data() }
        ]))
        const sourceDay = daysById.get(getScheduleDayDocumentId(sourceDayId))
        assertScheduleDayBelongsToSchedule(sourceDay, scheduleId)
        assertShiftSplitRevision({
          schedule: scheduleData,
          day: sourceDay,
          expectedScheduleRevision,
          expectedDayRevision: expectedSourceDayRevision
        })

        const sourceRequirement = getWorkingRequirementSummaries(
          sourceDay.workingShifts
        ).find(requirement => requirement.requirementId === sourceRequirementId)
        if (!sourceRequirement) {
          throw new Error(
            'Źródłowy podział uległ zmianie. Otwórz kopiowanie ponownie.'
          )
        }
        getSplitCopySourceDefinition(sourceRequirement)

        const targetsByDay = new Map()
        targets.forEach(target => {
          const current = targetsByDay.get(target.dayId) || []
          current.push(target)
          targetsByDay.set(target.dayId, current)
        })

        const changedDays = []
        let assignedDelta = 0
        let unfilledDelta = 0
        let publicationSchedule = {
          ...scheduleData,
          id: scheduleSnapshot.id
        }

        for (const [dayId, dayTargets] of targetsByDay) {
          const normalizedDayId = getScheduleDayDocumentId(dayId)
          const sourceDayData = daysById.get(normalizedDayId)
          assertScheduleDayBelongsToSchedule(sourceDayData, scheduleId)
          if (sourceDayData.isClosed === true) {
            throw new Error('Nie można kopiować podziału do zamkniętego dnia.')
          }
          dayTargets.forEach(target => {
            assertShiftSplitRevision({
              schedule: scheduleData,
              day: sourceDayData,
              expectedScheduleRevision,
              expectedDayRevision: target.expectedDayRevision
            })
          })

          let nextDay = sourceDayData
          dayTargets.forEach(target => {
            nextDay = copySplitRequirementToDay({
              day: nextDay,
              targetShiftId: target.shiftId,
              sourceRequirement,
              includeAssignments,
              assignments: target.assignments
            }).day
          })

          const previousCounters = getWorkingShiftCounters(
            sourceDayData.workingShifts
          )
          const nextCounters = getWorkingShiftCounters(nextDay.workingShifts)
          assignedDelta += nextCounters.assignedCount - previousCounters.assignedCount
          unfilledDelta += nextCounters.unfilledCount - previousCounters.unfilledCount
          const employeeIds = [...new Set(
            nextDay.workingShifts.map(shift => shift.employeeId).filter(Boolean)
          )]
          const publicationState = getWorkingEditPublicationState({
            day: sourceDayData,
            schedule: publicationSchedule,
            nextWorkingShifts: nextDay.workingShifts,
            knownDays: currentDays.value
          })
          nextDay = {
            ...nextDay,
            employeeIds,
            workingRevision: (Number(sourceDayData.workingRevision) || 0) + 1,
            hasUnpublishedChanges: publicationState.dayHasUnpublishedChanges
          }
          publicationSchedule = {
            ...publicationSchedule,
            hasUnpublishedChanges: publicationState.scheduleHasUnpublishedChanges,
            unpublishedChangedDayIds: publicationState.unpublishedChangedDayIds
          }
          changedDays.push(nextDay)
        }

        const nextSchedule = {
          ...publicationSchedule,
          assignedCount: Math.max(
            0,
            (Number(scheduleData.assignedCount) || 0) + assignedDelta
          ),
          unfilledCount: Math.max(
            0,
            (Number(scheduleData.unfilledCount) || 0) + unfilledDelta
          ),
          workingRevision: (Number(scheduleData.workingRevision) || 0) + 1
        }

        changedDays.forEach(nextDay => {
          const dayRef = doc(
            db,
            'users',
            restaurantId,
            'grafik_dni',
            getScheduleDayDocumentId(nextDay.id)
          )
          transaction.update(dayRef, {
            workingShifts: nextDay.workingShifts,
            employeeIds: nextDay.employeeIds,
            workingRevision: nextDay.workingRevision,
            hasUnpublishedChanges: nextDay.hasUnpublishedChanges,
            updatedAt: serverTimestamp()
          })
        })
        transaction.update(scheduleRef, {
          assignedCount: nextSchedule.assignedCount,
          unfilledCount: nextSchedule.unfilledCount,
          workingRevision: nextSchedule.workingRevision,
          hasUnpublishedChanges: nextSchedule.hasUnpublishedChanges,
          unpublishedChangedDayIds: nextSchedule.unpublishedChangedDayIds,
          updatedAt: serverTimestamp()
        })

        return {
          days: changedDays,
          schedule: nextSchedule
        }
      })

      const nextDaysById = new Map(result.days.map(day => [day.id, day]))
      currentDays.value = currentDays.value.map(day => (
        nextDaysById.get(day.id) || day
      ))
      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }
      return result
    }

    const createFragmentId = () => {
      if (globalThis.crypto?.randomUUID) {
        return globalThis.crypto.randomUUID()
      }

      return (
        `${Date.now()}_` +
        `${Math.random().toString(36).slice(2, 11)}`
      )
    }

    const addExtraShift = async ({
      scheduleId,
      dayId,
      employeeId,
      employeeNameSnapshot,
      positionId = null,
      positionNameSnapshot = 'Bez stanowiska',
      positionColorSnapshot,
      from,
      to,
      decision = null,
      warnings = []
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId) {
        throw new Error('Nie udało się rozpoznać restauracji.')
      }

      if (!scheduleId || !dayId || !employeeId || !from || !to) {
        throw new Error('Brak danych zmiany dodatkowej.')
      }

      const scheduleDayId = getScheduleDayDocumentId(dayId)

      if (from === to) {
        throw new Error('Godzina rozpoczęcia i zakończenia muszą być różne.')
      }

      const normalizedWarnings = Array.isArray(warnings)
        ? warnings.filter(Boolean).map(String)
        : []
      const normalizedEmployeeName = String(
        employeeNameSnapshot || ''
      ).trim()

      if (!normalizedEmployeeName) {
        throw new Error(
          'Nie udało się zapisać nazwy pracownika w historii grafiku.'
        )
      }
      const extraShiftId = `extra_${createFragmentId()}`
      const scheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki',
        scheduleId
      )
      const dayRef = doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        scheduleDayId
      )

      const result = await runTransaction(db, async transaction => {
        const daySnapshot = await transaction.get(dayRef)
        const scheduleSnapshot = await transaction.get(scheduleRef)

        if (!daySnapshot.exists() || !scheduleSnapshot.exists()) {
          throw new Error('Nie znaleziono grafiku lub wybranego dnia.')
        }

        const dayData = daySnapshot.data()
        const scheduleData = scheduleSnapshot.data()

        assertScheduleDayBelongsToSchedule(dayData, scheduleId)
        if (dayData.isClosed === true) {
          throw new Error('W dniu „Lokal nieczynny” nie można dodawać zmian.')
        }
        assertScheduleShiftAllowed({
          date: dayData.date || daySnapshot.id,
          from,
          to,
          closedDateKeys: scheduleData.closedDateKeys
        })

        const workingShifts = Array.isArray(dayData.workingShifts)
          ? dayData.workingShifts
          : []
        const normalizedPositionId = positionId || null
        const extraShiftData = {
          id: extraShiftId,
          shiftGroupId: null,
          positionId: normalizedPositionId,
          positionNameSnapshot:
            positionNameSnapshot || 'Bez stanowiska',
          from,
          to,
          employeeId,
          employeeNameSnapshot: normalizedEmployeeName,
          decision,
          warnings: normalizedWarnings
        }

        if (normalizedPositionId) {
          extraShiftData.positionColorSnapshot =
            normalizeSchedulePositionColor(positionColorSnapshot)
        }

        const extraShift = createManualExtraShift(extraShiftData)
        const nextShifts = [...workingShifts, extraShift]
        const employeeIds = [
          ...new Set(
            nextShifts
              .map(shift => shift.employeeId)
              .filter(Boolean)
          )
        ]
        const positionIds = [
          ...new Set(
            nextShifts
              .map(shift => shift.positionId)
              .filter(Boolean)
          )
        ]
        const publicationState = getWorkingEditPublicationState({
          day: dayData,
          schedule: scheduleData,
          nextWorkingShifts: nextShifts,
          knownDays: currentDays.value
        })
        const nextDay = {
          ...dayData,
          id: daySnapshot.id,
          workingShifts: nextShifts,
          employeeIds,
          positionIds,
          workingRevision:
            (Number(dayData.workingRevision) || 0) + 1,
          hasUnpublishedChanges:
            publicationState.dayHasUnpublishedChanges
        }
        const nextSchedule = {
          ...scheduleData,
          id: scheduleSnapshot.id,
          assignedCount:
            Number(scheduleData.assignedCount) || 0,
          extraShiftsCount:
            (Number(scheduleData.extraShiftsCount) || 0) + 1,
          workingRevision:
            (Number(scheduleData.workingRevision) || 0) + 1,
          hasUnpublishedChanges:
            publicationState.scheduleHasUnpublishedChanges,
          unpublishedChangedDayIds:
            publicationState.unpublishedChangedDayIds
        }

        transaction.update(dayRef, {
          workingShifts: nextShifts,
          employeeIds,
          positionIds,
          workingRevision: nextDay.workingRevision,
          hasUnpublishedChanges:
            publicationState.dayHasUnpublishedChanges,
          updatedAt: serverTimestamp()
        })

        transaction.update(scheduleRef, {
          extraShiftsCount: nextSchedule.extraShiftsCount,
          workingRevision: nextSchedule.workingRevision,
          hasUnpublishedChanges:
            publicationState.scheduleHasUnpublishedChanges,
          unpublishedChangedDayIds:
            publicationState.unpublishedChangedDayIds,
          updatedAt: serverTimestamp()
        })

        return {
          day: nextDay,
          schedule: nextSchedule,
          shift: extraShift
        }
      })

      const dayIndex = currentDays.value.findIndex(
        day => day.id === result.day.id
      )

      if (dayIndex !== -1) {
        currentDays.value[dayIndex] = result.day
      }

      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }

      return result
    }

    const removeExtraShift = async ({
      scheduleId,
      dayId,
      shiftId
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId) {
        throw new Error('Nie udało się rozpoznać restauracji.')
      }

      if (!scheduleId || !dayId || !shiftId) {
        throw new Error('Brak danych zmiany dodatkowej do usunięcia.')
      }

      const scheduleDayId = getScheduleDayDocumentId(dayId)

      const scheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki',
        scheduleId
      )
      const dayRef = doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        scheduleDayId
      )

      const result = await runTransaction(db, async transaction => {
        const daySnapshot = await transaction.get(dayRef)
        const scheduleSnapshot = await transaction.get(scheduleRef)

        if (!daySnapshot.exists() || !scheduleSnapshot.exists()) {
          throw new Error('Nie znaleziono grafiku lub wybranego dnia.')
        }

        const dayData = daySnapshot.data()
        const scheduleData = scheduleSnapshot.data()

        assertScheduleDayBelongsToSchedule(dayData, scheduleId)

        const workingShifts = Array.isArray(dayData.workingShifts)
          ? dayData.workingShifts
          : []
        const removedShift = workingShifts.find(
          shift => shift.id === shiftId
        )

        if (!removedShift || !isExtraShift(removedShift)) {
          throw new Error('Nie znaleziono zmiany dodatkowej.')
        }

        const nextShifts = workingShifts.filter(
          shift => shift.id !== shiftId
        )
        const employeeIds = [
          ...new Set(
            nextShifts
              .map(shift => shift.employeeId)
              .filter(Boolean)
          )
        ]
        const positionIds = [
          ...new Set(
            nextShifts
              .map(shift => shift.positionId)
              .filter(Boolean)
          )
        ]
        const publicationState = getWorkingEditPublicationState({
          day: dayData,
          schedule: scheduleData,
          nextWorkingShifts: nextShifts,
          knownDays: currentDays.value
        })
        const nextDay = {
          ...dayData,
          id: daySnapshot.id,
          workingShifts: nextShifts,
          employeeIds,
          positionIds,
          workingRevision:
            (Number(dayData.workingRevision) || 0) + 1,
          hasUnpublishedChanges:
            publicationState.dayHasUnpublishedChanges
        }
        const nextSchedule = {
          ...scheduleData,
          id: scheduleSnapshot.id,
          assignedCount:
            Number(scheduleData.assignedCount) || 0,
          extraShiftsCount: Math.max(
            0,
            (Number(scheduleData.extraShiftsCount) || 0) - 1
          ),
          workingRevision:
            (Number(scheduleData.workingRevision) || 0) + 1,
          hasUnpublishedChanges:
            publicationState.scheduleHasUnpublishedChanges,
          unpublishedChangedDayIds:
            publicationState.unpublishedChangedDayIds
        }

        transaction.update(dayRef, {
          workingShifts: nextShifts,
          employeeIds,
          positionIds,
          workingRevision: nextDay.workingRevision,
          hasUnpublishedChanges:
            publicationState.dayHasUnpublishedChanges,
          updatedAt: serverTimestamp()
        })

        transaction.update(scheduleRef, {
          extraShiftsCount: nextSchedule.extraShiftsCount,
          workingRevision: nextSchedule.workingRevision,
          hasUnpublishedChanges:
            publicationState.scheduleHasUnpublishedChanges,
          unpublishedChangedDayIds:
            publicationState.unpublishedChangedDayIds,
          updatedAt: serverTimestamp()
        })

        return {
          day: nextDay,
          schedule: nextSchedule
        }
      })

      const dayIndex = currentDays.value.findIndex(
        day => day.id === result.day.id
      )

      if (dayIndex !== -1) {
        currentDays.value[dayIndex] = result.day
      }

      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }

      return result
    }

    const applyGeneratorProposal = async ({
      scheduleId,
      sourceScheduleId,
      expectedScheduleRevision,
      expectedDayRevisions,
      proposalDays
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()
      if (!restaurantId || !scheduleId || sourceScheduleId !== scheduleId) {
        throw createGeneratorApplicationError(
          GENERATOR_APPLICATION_ERROR_CODES.INVALID_PROPOSAL,
          'Propozycja nie należy do tego grafiku.'
        )
      }

      const dateKeys = Object.keys(expectedDayRevisions || {}).sort()
      if (!dateKeys.length) {
        throw createGeneratorApplicationError(
          GENERATOR_APPLICATION_ERROR_CODES.INVALID_PROPOSAL,
          'Propozycja nie zawiera dni grafiku.'
        )
      }
      const scheduleRef = doc(db, 'users', restaurantId, 'grafiki', scheduleId)
      const dayRefs = dateKeys.map(dateKey => doc(
        db, 'users', restaurantId, 'grafik_dni', getScheduleDayDocumentId(dateKey)
      ))
      const operationId = createFragmentId()

      const result = await runTransaction(db, async transaction => {
        const scheduleSnapshot = await transaction.get(scheduleRef)
        const daySnapshots = []
        for (const dayRef of dayRefs) daySnapshots.push(await transaction.get(dayRef))

        if (!scheduleSnapshot.exists() || daySnapshots.some(snapshot => !snapshot.exists())) {
          throw createGeneratorApplicationError(
            GENERATOR_APPLICATION_ERROR_CODES.STALE_PROPOSAL,
            'Grafik zmienił się od czasu wygenerowania propozycji. Wygeneruj ją ponownie.'
          )
        }
        const scheduleData = scheduleSnapshot.data()
        const expectedDates = getDateKeysInRange(scheduleData.dateFrom, scheduleData.dateTo)
        if (JSON.stringify(expectedDates) !== JSON.stringify(dateKeys)) {
          throw createGeneratorApplicationError(
            GENERATOR_APPLICATION_ERROR_CODES.STALE_PROPOSAL,
            'Zakres grafiku zmienił się. Wygeneruj propozycję ponownie.'
          )
        }
        const sourceDays = daySnapshots.map(snapshot => ({
          id: snapshot.id,
          ...snapshot.data()
        }))
        assertGeneratorProposalRevision({
          schedule: scheduleData,
          days: sourceDays,
          expectedScheduleRevision,
          expectedDayRevisions
        })
        const plan = buildGeneratorApplicationPlan({ sourceDays, proposalDays })
        if (!plan.hasChanges) {
          return {
            changed: false,
            summary: plan,
            days: sourceDays,
            schedule: { id: scheduleSnapshot.id, ...scheduleData }
          }
        }

        const previousUndoIds = Array.isArray(
          scheduleData.lastGeneratorApplication?.undoDocumentIds
        ) ? scheduleData.lastGeneratorApplication.undoDocumentIds : []
        const undoEntries = plan.changedDays.map(change => {
          const undoId = `generator_${operationId}_${change.dayId}`
          return {
            change,
            undoId,
            ref: doc(db, 'users', restaurantId, 'grafik_aktualizacje', undoId)
          }
        })
        const writesCount = plan.changedDays.length * 2 + previousUndoIds.length + 1
        if (writesCount > FIRESTORE_ATOMIC_WRITE_LIMIT) {
          throw new Error('Grafik jest zbyt duży, aby atomowo zastosować propozycję.')
        }

        const nextByDate = new Map(plan.days.map(day => [day.date, day]))
        const nextDays = sourceDays.map(sourceDay => {
          const planned = nextByDate.get(sourceDay.date)
          const changed = plan.changedDays.some(item => item.dayId === sourceDay.date)
          if (!changed) return sourceDay
          const workingRevision = (Number(sourceDay.workingRevision) || 0) + 1
          return {
            ...planned,
            id: sourceDay.id,
            workingRevision,
            employeeIds: [...new Set(
              planned.workingShifts.map(shift => shift.employeeId).filter(Boolean)
            )],
            hasUnpublishedChanges: hasUnpublishedPublicChangesForDay({
              day: sourceDay,
              workingShifts: planned.workingShifts
            })
          }
        })
        const unpublishedChangedDayIds = nextDays
          .filter(day => day.hasUnpublishedChanges === true)
          .map(day => day.date)
          .sort()
        const nextWorkingRevision = (Number(scheduleData.workingRevision) || 0) + 1
        const lastGeneratorApplication = {
          operationId,
          sourceWorkingRevision: Number(scheduleData.workingRevision) || 0,
          appliedWorkingRevision: nextWorkingRevision,
          publishedRevisionAtApply: Number(scheduleData.publishedRevision) || 0,
          changedDayIds: undoEntries.map(entry => entry.change.dayId),
          undoDocumentIds: undoEntries.map(entry => entry.undoId),
          beforeAssignedCount: Number(scheduleData.assignedCount) || 0,
          beforeUnfilledCount: Number(scheduleData.unfilledCount) || 0,
          beforeHasUnpublishedChanges: scheduleData.hasUnpublishedChanges === true,
          beforeUnpublishedChangedDayIds: Array.isArray(scheduleData.unpublishedChangedDayIds)
            ? [...scheduleData.unpublishedChangedDayIds]
            : []
        }

        previousUndoIds.forEach(undoId => transaction.delete(doc(
          db, 'users', restaurantId, 'grafik_aktualizacje', undoId
        )))
        undoEntries.forEach(({ change, ref }) => transaction.set(ref, {
          type: 'GENERATOR_APPLICATION_UNDO',
          scheduleId,
          operationId,
          dayId: change.dayId,
          previousAssignments: change.previousAssignments,
          beforeWorkingRevision: change.beforeWorkingRevision,
          afterWorkingRevision: change.beforeWorkingRevision + 1,
          beforeHasUnpublishedChanges: change.beforeHasUnpublishedChanges,
          createdAt: serverTimestamp()
        }))
        nextDays.forEach((nextDay, index) => {
          if (!plan.changedDays.some(item => item.dayId === nextDay.date)) return
          transaction.update(daySnapshots[index].ref, {
            workingShifts: nextDay.workingShifts,
            employeeIds: nextDay.employeeIds,
            workingRevision: nextDay.workingRevision,
            hasUnpublishedChanges: nextDay.hasUnpublishedChanges,
            updatedAt: serverTimestamp()
          })
        })
        transaction.update(scheduleRef, {
          assignedCount: plan.assignedCount,
          unfilledCount: plan.unfilledCount,
          workingRevision: nextWorkingRevision,
          hasUnpublishedChanges: unpublishedChangedDayIds.length > 0,
          unpublishedChangedDayIds,
          lastGeneratorApplication,
          updatedAt: serverTimestamp()
        })

        return {
          changed: true,
          summary: plan,
          days: nextDays,
          schedule: {
            id: scheduleSnapshot.id,
            ...scheduleData,
            assignedCount: plan.assignedCount,
            unfilledCount: plan.unfilledCount,
            workingRevision: nextWorkingRevision,
            hasUnpublishedChanges: unpublishedChangedDayIds.length > 0,
            unpublishedChangedDayIds,
            lastGeneratorApplication
          }
        }
      })

      currentDays.value = result.days
      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }
      return result
    }

    const undoLastGeneratorApplication = async ({ scheduleId }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()
      if (!restaurantId || !scheduleId) {
        throw createGeneratorApplicationError(
          GENERATOR_APPLICATION_ERROR_CODES.UNDO_UNAVAILABLE,
          'Brak grafiku do cofnięcia.'
        )
      }
      const scheduleRef = doc(db, 'users', restaurantId, 'grafiki', scheduleId)

      const result = await runTransaction(db, async transaction => {
        const scheduleSnapshot = await transaction.get(scheduleRef)
        if (!scheduleSnapshot.exists()) {
          throw createGeneratorApplicationError(
            GENERATOR_APPLICATION_ERROR_CODES.UNDO_UNAVAILABLE,
            'Grafik nie istnieje.'
          )
        }
        const scheduleData = scheduleSnapshot.data()
        const undo = scheduleData.lastGeneratorApplication
        const undoIds = Array.isArray(undo?.undoDocumentIds)
          ? undo.undoDocumentIds
          : []
        const dayIds = Array.isArray(undo?.changedDayIds) ? undo.changedDayIds : []
        if (!undo?.operationId || !undoIds.length || undoIds.length !== dayIds.length) {
          throw createGeneratorApplicationError(
            GENERATOR_APPLICATION_ERROR_CODES.UNDO_UNAVAILABLE,
            'Nie ma operacji generatora do cofnięcia.'
          )
        }
        if (
          Number(scheduleData.workingRevision) !== Number(undo.appliedWorkingRevision) ||
          Number(scheduleData.publishedRevision || 0) !== Number(undo.publishedRevisionAtApply || 0)
        ) {
          throw createGeneratorApplicationError(
            GENERATOR_APPLICATION_ERROR_CODES.UNDO_STALE,
            'Po zastosowaniu generatora grafik został ponownie zmieniony lub opublikowany. Cofnięcie nie jest już bezpieczne.'
          )
        }

        const undoRefs = undoIds.map(undoId => doc(
          db, 'users', restaurantId, 'grafik_aktualizacje', undoId
        ))
        const dayRefs = dayIds.map(dayId => doc(
          db, 'users', restaurantId, 'grafik_dni', getScheduleDayDocumentId(dayId)
        ))
        const undoSnapshots = []
        for (const undoRef of undoRefs) undoSnapshots.push(await transaction.get(undoRef))
        const daySnapshots = []
        for (const dayRef of dayRefs) daySnapshots.push(await transaction.get(dayRef))
        if (
          undoSnapshots.some(snapshot => !snapshot.exists()) ||
          daySnapshots.some(snapshot => !snapshot.exists())
        ) {
          throw createGeneratorApplicationError(
            GENERATOR_APPLICATION_ERROR_CODES.UNDO_STALE,
            'Brakuje danych potrzebnych do bezpiecznego cofnięcia generatora.'
          )
        }

        const restoredDays = daySnapshots.map((daySnapshot, index) => {
          const undoData = undoSnapshots[index].data()
          const dayData = daySnapshot.data()
          if (
            undoData.scheduleId !== scheduleId ||
            undoData.operationId !== undo.operationId ||
            Number(dayData.workingRevision) !== Number(undoData.afterWorkingRevision)
          ) {
            throw createGeneratorApplicationError(
              GENERATOR_APPLICATION_ERROR_CODES.UNDO_STALE,
              'Dzień grafiku został później zmieniony. Cofnięcie nie jest już bezpieczne.'
            )
          }
          const restored = restoreGeneratorApplicationDay({
            currentDay: { id: daySnapshot.id, ...dayData },
            previousAssignments: undoData.previousAssignments
          })
          return {
            ...restored,
            workingRevision: (Number(dayData.workingRevision) || 0) + 1,
            employeeIds: [...new Set(
              restored.workingShifts.map(shift => shift.employeeId).filter(Boolean)
            )],
            hasUnpublishedChanges: undoData.beforeHasUnpublishedChanges === true
          }
        })
        restoredDays.forEach((day, index) => transaction.update(daySnapshots[index].ref, {
          workingShifts: day.workingShifts,
          employeeIds: day.employeeIds,
          workingRevision: day.workingRevision,
          hasUnpublishedChanges: day.hasUnpublishedChanges,
          updatedAt: serverTimestamp()
        }))
        undoSnapshots.forEach(snapshot => transaction.delete(snapshot.ref))
        const nextWorkingRevision = (Number(scheduleData.workingRevision) || 0) + 1
        transaction.update(scheduleRef, {
          assignedCount: Number(undo.beforeAssignedCount) || 0,
          unfilledCount: Number(undo.beforeUnfilledCount) || 0,
          workingRevision: nextWorkingRevision,
          hasUnpublishedChanges: undo.beforeHasUnpublishedChanges === true,
          unpublishedChangedDayIds: Array.isArray(undo.beforeUnpublishedChangedDayIds)
            ? undo.beforeUnpublishedChangedDayIds
            : [],
          lastGeneratorApplication: null,
          updatedAt: serverTimestamp()
        })
        return {
          days: restoredDays,
          schedule: {
            id: scheduleSnapshot.id,
            ...scheduleData,
            assignedCount: Number(undo.beforeAssignedCount) || 0,
            unfilledCount: Number(undo.beforeUnfilledCount) || 0,
            workingRevision: nextWorkingRevision,
            hasUnpublishedChanges: undo.beforeHasUnpublishedChanges === true,
            unpublishedChangedDayIds: Array.isArray(undo.beforeUnpublishedChangedDayIds)
              ? undo.beforeUnpublishedChangedDayIds
              : [],
            lastGeneratorApplication: null
          }
        }
      })

      result.days.forEach(restoredDay => {
        const index = currentDays.value.findIndex(day => day.id === restoredDay.id)
        if (index !== -1) currentDays.value[index] = restoredDay
      })
      if (currentSchedule.value?.id === result.schedule.id) {
        currentSchedule.value = result.schedule
      }
      return result
    }

    const updateWorkingShiftAssessments = async ({
      scheduleId,
      assessments
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId) {
        throw new Error('Nie udało się rozpoznać restauracji.')
      }

      if (!scheduleId) {
        throw new Error('Brak grafiku do aktualizacji ostrzeżeń.')
      }

      const assessmentsByDay = new Map()
      const normalizedAssessments = Array.isArray(assessments)
        ? assessments
        : []

      normalizedAssessments.forEach(assessment => {
        const rawDayId = String(assessment?.dayId || '').trim()
        const shiftId = String(assessment?.shiftId || '').trim()
        const employeeId = String(
          assessment?.employeeId || ''
        ).trim()

        if (!rawDayId || !shiftId || !employeeId) return

        const dayId = getScheduleDayDocumentId(rawDayId)

        if (!assessmentsByDay.has(dayId)) {
          assessmentsByDay.set(dayId, new Map())
        }

        assessmentsByDay.get(dayId).set(shiftId, {
          employeeId,
          warnings: [...new Set(
            (Array.isArray(assessment.warnings)
              ? assessment.warnings
              : [])
              .filter(Boolean)
              .map(String)
          )]
        })
      })

      if (!assessmentsByDay.size) {
        return { days: [], schedule: currentSchedule.value }
      }

      const scheduleRef = doc(
        db,
        'users',
        restaurantId,
        'grafiki',
        scheduleId
      )
      const dayEntries = [...assessmentsByDay.entries()]
      const dayRefs = dayEntries.map(([dayId]) => doc(
        db,
        'users',
        restaurantId,
        'grafik_dni',
        dayId
      ))

      const result = await runTransaction(db, async transaction => {
        const scheduleSnapshot = await transaction.get(scheduleRef)
        const daySnapshots = []

        for (const dayRef of dayRefs) {
          daySnapshots.push(await transaction.get(dayRef))
        }

        if (!scheduleSnapshot.exists()) {
          throw new Error('Nie znaleziono nagłówka grafiku.')
        }

        const scheduleData = scheduleSnapshot.data()
        const changedDays = []
        let publicationScheduleState = scheduleData

        daySnapshots.forEach((daySnapshot, dayIndex) => {
          if (!daySnapshot.exists()) return

          const dayData = daySnapshot.data()
          const dayAssessments = dayEntries[dayIndex][1]

          assertScheduleDayBelongsToSchedule(dayData, scheduleId)

          let changed = false
          const nextShifts = (
            Array.isArray(dayData.workingShifts)
              ? dayData.workingShifts
              : []
          ).map(shift => {
            const assessment = dayAssessments.get(shift.id)

            if (
              !assessment ||
              shift.employeeId !== assessment.employeeId
            ) {
              return shift
            }

            const currentWarnings = Array.isArray(shift.warnings)
              ? shift.warnings.map(String)
              : []
            const nextWarnings = assessment.warnings
            const warningsChanged =
              currentWarnings.length !== nextWarnings.length ||
              currentWarnings.some(
                (warning, index) => warning !== nextWarnings[index]
              )

            if (!warningsChanged) {
              return shift
            }

            changed = true
            return replaceShiftWarnings(shift, nextWarnings)
          })

          if (!changed) return

          const publicationState = getWorkingEditPublicationState({
            day: dayData,
            schedule: publicationScheduleState,
            nextWorkingShifts: nextShifts,
            knownDays: currentDays.value
          })
          publicationScheduleState = {
            ...publicationScheduleState,
            hasUnpublishedChanges:
              publicationState.scheduleHasUnpublishedChanges,
            unpublishedChangedDayIds:
              publicationState.unpublishedChangedDayIds
          }

          const nextDay = {
            ...dayData,
            id: daySnapshot.id,
            workingShifts: nextShifts,
            workingRevision:
              (Number(dayData.workingRevision) || 0) + 1,
            hasUnpublishedChanges:
              publicationState.dayHasUnpublishedChanges
          }

          transaction.update(daySnapshot.ref, {
            workingShifts: nextShifts,
            workingRevision: nextDay.workingRevision,
            hasUnpublishedChanges:
              publicationState.dayHasUnpublishedChanges,
            updatedAt: serverTimestamp()
          })
          changedDays.push(nextDay)
        })

        if (!changedDays.length) {
          return {
            days: [],
            schedule: {
              ...scheduleData,
              id: scheduleSnapshot.id
            }
          }
        }

        const nextSchedule = {
          ...scheduleData,
          id: scheduleSnapshot.id,
          workingRevision:
            (Number(scheduleData.workingRevision) || 0) + 1,
          hasUnpublishedChanges:
            publicationScheduleState.hasUnpublishedChanges,
          unpublishedChangedDayIds:
            publicationScheduleState.unpublishedChangedDayIds
        }

        transaction.update(scheduleRef, {
          workingRevision: nextSchedule.workingRevision,
          hasUnpublishedChanges:
            nextSchedule.hasUnpublishedChanges,
          unpublishedChangedDayIds:
            nextSchedule.unpublishedChangedDayIds,
          updatedAt: serverTimestamp()
        })

        return { days: changedDays, schedule: nextSchedule }
      })

      result.days.forEach(updatedDay => {
        const dayIndex = currentDays.value.findIndex(
          day => day.id === updatedDay.id
        )

        if (dayIndex !== -1) {
          currentDays.value[dayIndex] = updatedDay
        }
      })

      if (currentSchedule.value?.id === result.schedule?.id) {
        currentSchedule.value = result.schedule
      }

      return result
    }

    const clearSensitiveData = () => {
      schedules.value = []
      currentSchedule.value = null
      currentDays.value = []
      currentPlanningContext.value = null
      planningEmployees.value = []
      planningPositions.value = []
      planningEmploymentProfiles.value = []
      planningGeneratorSettings.value = {}
      availabilityEntries.value = []
      isLoading.value = false
      isCreating.value = false
    }

    return {
      schedules,
      currentSchedule,
      currentDays,
      currentPlanningContext,
      planningEmployees,
      planningPositions,
      planningEmploymentProfiles,
      planningGeneratorSettings,
      availabilityEntries,
      isLoading,
      isCreating,
      getCreationSafety,
      createSchedule,
      fetchSchedules,
      deleteSchedule,
      fetchSchedule,
      fetchScheduleDays,
      saveEmployeeOrder,
      publishSchedule,
      publishScheduleChanges,
      unpublishSchedule,
      fetchPlanningContext,
      updateWorkingShift,
      splitWorkingShift,
      splitAndAssignWorkingShift,
      restoreSplitWorkingShift,
      copySplitWorkingShift,
      addExtraShift,
      removeExtraShift,
      applyGeneratorProposal,
      undoLastGeneratorApplication,
      updateWorkingShiftAssessments,
      clearSensitiveData
    }
  }
)
