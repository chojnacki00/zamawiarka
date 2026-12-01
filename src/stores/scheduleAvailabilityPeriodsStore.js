import { defineStore } from 'pinia'
import { ref } from 'vue'
import {
  collection,
  doc,
  addDoc,
  onSnapshot,
  updateDoc,
  deleteDoc,
  getDoc,
  getDocs,
  query,
  where,
  deleteField,
  increment,
  writeBatch,
  Timestamp,
  serverTimestamp
} from 'firebase/firestore'
import { getAuth } from 'firebase/auth'
import { db } from '../firebase.js'
import { useAuthorizationStore } from './authorizationStore.js'
import { isRestaurantContextCurrent } from '../utils/restaurantDataContext.js'
import { normalizeScheduleEmployeeProjection } from '../utils/scheduleEmployeeProjection.js'
import {
  getScheduleRangeConflicts,
  isPeriodEffectivelyOpen
} from '../utils/scheduleCreationValidation.js'
import {
  applyAvailabilityPeriodDeletion,
  buildAvailabilityEntryCleanup
} from '../utils/scheduleAvailability.js'
import {
  INITIAL_PERIOD_REVISION,
  buildOpenedPeriodDaySnapshots,
  buildPeriodDeletionPreview,
  findAvailabilityPeriodRangeConflicts,
  getAvailabilityEntryAfterPeriodDeletion,
  hasAvailabilityPeriodBeenOpened
} from '../utils/schedulePeriodDemandLifecycle.js'
import {
  buildAvailabilityPeriodOpenedEvent,
  buildAvailabilityPeriodOpenedEventId
} from '../utils/notificationRules.js'
import {
  sortAvailabilityPeriodsForList
} from '../utils/scheduleAvailabilityPeriodOrder.js'
import {
  evaluatePeriodOpeningCoverageShortages
} from '../utils/scheduleAvailabilityCoverage.js'

export const AVAILABILITY_PERIOD_ERROR_CODES = Object.freeze({
  SCHEDULE_CONFLICT: 'availability-period/schedule-conflict',
  PERIOD_CONFLICT: 'availability-period/period-conflict',
  COVERAGE_WARNING: 'availability-period/coverage-warning'
})

export const useScheduleAvailabilityPeriodsStore = defineStore(
  'scheduleAvailabilityPeriods',
  () => {
    const periods = ref([])
    const isLoading = ref(false)
    const isSaving = ref(false)

    let unsubscribePeriods = null

    const getRestaurantId = async () => (
      useAuthorizationStore().requireRestaurantId()
    )

    const getPeriodsCollectionRef = async () => {
      const restaurantId = await getRestaurantId()

      if (!restaurantId) {
        return null
      }

      return collection(
        db,
        'users',
        restaurantId,
        'grafik_okresy_dyspozycji'
      )
    }

    const assertPeriodDoesNotOverlapSchedule = async (
      restaurantId,
      period
    ) => {
      const schedulesSnapshot = await getDocs(
        collection(
          db,
          'users',
          restaurantId,
          'grafiki'
        )
      )

      const conflicts = getScheduleRangeConflicts({
        schedules: schedulesSnapshot.docs.map(
          documentSnapshot => ({
            id: documentSnapshot.id,
            ...documentSnapshot.data()
          })
        ),
        dateFrom: period.dateFrom,
        dateTo: period.dateTo
      })

      if (!conflicts.length) {
        return
      }

      const error = new Error(
        'Nie można otworzyć dyspozycji dla dni objętych utworzonym grafikiem.'
      )

      error.code =
        AVAILABILITY_PERIOD_ERROR_CODES.SCHEDULE_CONFLICT
      error.conflicts = conflicts.map(schedule => ({
        id: schedule.id,
        name: schedule.name || 'Grafik bez nazwy',
        dateFrom: schedule.dateFrom || '',
        dateTo: schedule.dateTo || ''
      }))

      throw error
    }

    const assertPeriodDoesNotOverlapAnotherPeriod = async ({
      restaurantId,
      dateFrom,
      dateTo,
      excludedPeriodId = null
    }) => {
      const periodsSnapshot = await getDocs(
        collection(
          db,
          'users',
          restaurantId,
          'grafik_okresy_dyspozycji'
        )
      )
      const conflicts = findAvailabilityPeriodRangeConflicts({
        periods: periodsSnapshot.docs.map(documentSnapshot => ({
          id: documentSnapshot.id,
          ...documentSnapshot.data()
        })),
        dateFrom,
        dateTo,
        excludedPeriodId
      })

      if (!conflicts.length) return

      const error = new Error(
        'Wybrany zakres nakłada się na istniejący okres dyspozycji.'
      )
      error.code = AVAILABILITY_PERIOD_ERROR_CODES.PERIOD_CONFLICT
      error.conflicts = conflicts.map(period => ({
        id: period.id,
        name: period.name || 'Okres bez nazwy',
        dateFrom: period.dateFrom || '',
        dateTo: period.dateTo || '',
        status: period.status || 'draft'
      }))

      throw error
    }


        const getEndOfDayTimestamp = (dateKey) => {
      const [year, month, day] =
        dateKey.split('-').map(Number)

      const endOfDay = new Date(
        year,
        month - 1,
        day,
        23,
        59,
        59,
        999
      )

      return Timestamp.fromDate(endOfDay)
    }

    const getExpirationTimestamp = (dateKey) => {
      const [year, month, day] =
        dateKey.split('-').map(Number)

      const expirationDate = new Date(
        year,
        month - 1,
        day + 1,
        0,
        0,
        0,
        0
      )

      return Timestamp.fromDate(expirationDate)
    }


        const formatLocalDateKey = (date) => {
      const year = date.getFullYear()

      const month = String(
        date.getMonth() + 1
      ).padStart(2, '0')

      const day = String(
        date.getDate()
      ).padStart(2, '0')

      return `${year}-${month}-${day}`
    }

    const getTimestampMilliseconds = (timestamp) => {
      if (!timestamp) {
        return 0
      }

      if (typeof timestamp.toMillis === 'function') {
        return timestamp.toMillis()
      }

      if (typeof timestamp.toDate === 'function') {
        return timestamp.toDate().getTime()
      }

      return new Date(timestamp).getTime()
    }

    const rangesOverlap = (
      firstDateFrom,
      firstDateTo,
      secondDateFrom,
      secondDateTo
    ) => {
      return (
        firstDateFrom <= secondDateTo &&
        secondDateFrom <= firstDateTo
      )
    }

    const normalizeBlockedDates = (
      blockedDates,
      dateFrom,
      dateTo
    ) => {
      if (!Array.isArray(blockedDates)) {
        return []
      }

      return [...new Set(blockedDates)]
        .filter(dateKey => {
          return (
            typeof dateKey === 'string' &&
            dateKey >= dateFrom &&
            dateKey <= dateTo
          )
        })
        .sort()
    }

    // Dokument dnia jest trwałym źródłem informacji dla przyszłego grafiku.
    // Okres dyspozycji tylko zbiorczo aktualizuje dokumenty z wybranego zakresu.
    const getDateKeysInRange = (dateFrom, dateTo) => {
      if (!dateFrom || !dateTo || dateFrom > dateTo) {
        return []
      }

      const [fromYear, fromMonth, fromDay] =
        dateFrom.split('-').map(Number)
      const [toYear, toMonth, toDay] =
        dateTo.split('-').map(Number)

      const cursor = new Date(Date.UTC(
        fromYear,
        fromMonth - 1,
        fromDay
      ))
      const rangeEnd = new Date(Date.UTC(
        toYear,
        toMonth - 1,
        toDay
      ))

      const dateKeys = []

      while (cursor <= rangeEnd) {
        dateKeys.push(cursor.toISOString().slice(0, 10))
        cursor.setUTCDate(cursor.getUTCDate() + 1)
      }

      // Jeden batch Firestore może zawierać najwyżej 500 operacji.
      // Jedną operację rezerwujemy dla dokumentu okresu.
      if (dateKeys.length > 499) {
        throw new Error(
          'Okres może obejmować maksymalnie 499 dni.'
        )
      }

      return dateKeys
    }

    const addAvailabilityDaysToBatch = ({
      batch,
      restaurantId,
      period,
      availabilityStatus,
      closesAt,
      blockedDates,
      editorData,
      openedDaySnapshots = null
    }) => {
      const dateKeys = getDateKeysInRange(
        period.dateFrom,
        period.dateTo
      )
      const blockedDateSet = new Set(
        Array.isArray(blockedDates)
          ? blockedDates
          : period.blockedDates || []
      )

      const snapshotByDate = new Map(
        (Array.isArray(openedDaySnapshots) ? openedDaySnapshots : [])
          .map(day => [day.date, day])
      )

      dateKeys.forEach((dateKey) => {
        const openedDaySnapshot = snapshotByDate.get(dateKey)
        batch.set(
          doc(
            db,
            'users',
            restaurantId,
            'dyspozycje_dni',
            dateKey
          ),
          {
            date: dateKey,
            availabilityStatus,
            availabilityClosesAt: closesAt,
            availabilityDisabled:
              blockedDateSet.has(dateKey),
            sourcePeriodId: period.id,
            updatedById: editorData?.id || null,
            updatedByName: editorData?.name || '',
            updatedAt: serverTimestamp(),
            ...(openedDaySnapshot || {})
          },
          { merge: true }
        )
      })
    }

    const assertOpenBatchCapacity = period => {
      const dateKeys = getDateKeysInRange(period.dateFrom, period.dateTo)
      // Po jednej operacji rezerwujemy dla dokumentu okresu i zdarzenia.
      if (dateKeys.length > 498) {
        throw new Error(
          'Okres otwierany dla pracowników może obejmować maksymalnie 498 dni.'
        )
      }
    }

    const fetchPeriods = async () => {
      const restaurantId = await getRestaurantId()
      const periodsRef = await getPeriodsCollectionRef()

      if (!periodsRef) {
        periods.value = []
        return
      }

      if (unsubscribePeriods) {
        unsubscribePeriods()
        unsubscribePeriods = null
      }

      isLoading.value = true

      return new Promise((resolve, reject) => {
        let isFirstSnapshot = true

        unsubscribePeriods = onSnapshot(
          periodsRef,
          (snapshot) => {
            if (!isRestaurantContextCurrent(restaurantId, useAuthorizationStore().restaurantId)) {
              if (isFirstSnapshot) {
                isFirstSnapshot = false
                isLoading.value = false
                resolve()
              }
              return
            }
            periods.value = sortAvailabilityPeriodsForList(
              snapshot.docs.map((document) => ({
                id: document.id,
                ...document.data()
              }))
            )

            isLoading.value = false

            if (isFirstSnapshot) {
              isFirstSnapshot = false
              resolve()
            }
          },
          (error) => {
            console.error(
              'Błąd nasłuchu okresów dyspozycji:',
              error
            )

            isLoading.value = false

            if (isFirstSnapshot) {
              isFirstSnapshot = false
              reject(error)
            }
          }
        )
      })
    }

    const stopPeriodsListener = () => {
      if (!unsubscribePeriods) {
        return
      }

      unsubscribePeriods()
      unsubscribePeriods = null
    }

    const addPeriod = async (periodData) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()
      const periodsRef = await getPeriodsCollectionRef()

      if (!restaurantId || !periodsRef) {
        throw new Error(
          'Nie udało się rozpoznać restauracji.'
        )
      }

      isSaving.value = true

      try {
        await assertPeriodDoesNotOverlapAnotherPeriod({
          restaurantId,
          dateFrom: periodData.dateFrom,
          dateTo: periodData.dateTo
        })

        const dataToSave = {
          name: periodData.name,
          dateFrom: periodData.dateFrom,
          dateTo: periodData.dateTo,

          closesAt:
            getEndOfDayTimestamp(
              periodData.closesOn
            ),

          expiresAt:
            getExpirationTimestamp(
              periodData.dateTo
            ),

          status: 'draft',

          demandModelId:
            periodData.demandModelId || null,

          blockedDates:
            normalizeBlockedDates(
              periodData.blockedDates,
              periodData.dateFrom,
              periodData.dateTo
            ),

          createdById: periodData.createdById || null,
          createdByName: periodData.createdByName || '',
          createdAt: serverTimestamp(),

          updatedById: periodData.createdById || null,
          updatedByName: periodData.createdByName || '',
          updatedAt: serverTimestamp()
        }

        const documentRef = await addDoc(
          periodsRef,
          dataToSave
        )

        const newPeriod = {
          id: documentRef.id,
          name: dataToSave.name,
          dateFrom: dataToSave.dateFrom,
          dateTo: dataToSave.dateTo,
          closesAt: dataToSave.closesAt,
          expiresAt: dataToSave.expiresAt,
          status: dataToSave.status,
          demandModelId: dataToSave.demandModelId,
          blockedDates: dataToSave.blockedDates,
          createdById: dataToSave.createdById,
          createdByName: dataToSave.createdByName,
          updatedById: dataToSave.updatedById,
          updatedByName: dataToSave.updatedByName
        }

        periods.value.push(newPeriod)

        periods.value = sortAvailabilityPeriodsForList(periods.value)

        return newPeriod
      } catch (error) {
        console.error(
          'Błąd zapisu okresu dyspozycji:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }

    

        const updatePeriod = async (
      periodId,
      periodData
        ) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId) {
        throw new Error(
          'Brakuje danych potrzebnych do edycji okresu.'
        )
      }

      const existingPeriod = periods.value.find(
        period => period.id === periodId
      )

      if (
        !existingPeriod ||
        existingPeriod.status !== 'draft' ||
        Number(existingPeriod.periodRevision) > 0 ||
        existingPeriod.firstOpenedAt
      ) {
        throw new Error(
          'Można edytować wyłącznie szkic okresu.'
        )
      }



      isSaving.value = true

      try {
        await assertPeriodDoesNotOverlapAnotherPeriod({
          restaurantId,
          dateFrom: periodData.dateFrom,
          dateTo: periodData.dateTo,
          excludedPeriodId: periodId
        })

        const periodRef = doc(
          db,
          'users',
          restaurantId,
          'grafik_okresy_dyspozycji',
          periodId
        )

        const dataToSave = {
          name: periodData.name,
          dateFrom: periodData.dateFrom,
          dateTo: periodData.dateTo,

          closesAt:
            getEndOfDayTimestamp(
              periodData.closesOn
            ),

            expiresAt:
            getExpirationTimestamp(
              periodData.dateTo
            ),

          demandModelId:
            periodData.demandModelId || null,

          blockedDates:
            normalizeBlockedDates(
              periodData.blockedDates,
              periodData.dateFrom,
              periodData.dateTo
            ),

          updatedById:
            periodData.updatedById || null,

          updatedByName:
            periodData.updatedByName || '',

          updatedAt: serverTimestamp()
        }

        await updateDoc(
          periodRef,
          dataToSave
        )

        const periodIndex = periods.value.findIndex(
          period => period.id === periodId
        )

        if (periodIndex !== -1) {
          periods.value[periodIndex] = {
            ...periods.value[periodIndex],
            ...dataToSave,
            id: periodId
          }
        }

        periods.value = sortAvailabilityPeriodsForList(periods.value)
      } catch (error) {
        console.error(
          'Błąd aktualizacji okresu dyspozycji:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }

    const updateBlockedDates = async (
      periodId,
      blockedDates,
      editorData
    ) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId) {
        throw new Error(
          'Brakuje danych potrzebnych do zapisu wyłączonych dni.'
        )
      }

      const period = periods.value.find(
        item => item.id === periodId
      )

      if (!period) {
        throw new Error(
          'Nie znaleziono wybranego okresu.'
        )
      }

      const canEditBlockedDates =
        period.status === 'draft' ||
        hasAvailabilityPeriodBeenOpened(period)

      if (!canEditBlockedDates) {
        throw new Error(
          'Nie można zmienić wyłączonych dni w tym okresie.'
        )
      }

      const normalizedBlockedDates =
        normalizeBlockedDates(
          blockedDates,
          period.dateFrom,
          period.dateTo
        )

      isSaving.value = true

      try {
        const batch = writeBatch(db)

        batch.update(
          doc(
            db,
            'users',
            restaurantId,
            'grafik_okresy_dyspozycji',
            periodId
          ),
          {
            blockedDates: normalizedBlockedDates,
            blockedDatesUpdatedById:
              editorData?.id || null,
            blockedDatesUpdatedByName:
              editorData?.name || '',
            blockedDatesUpdatedAt:
              serverTimestamp(),
            updatedById: editorData?.id || null,
            updatedByName: editorData?.name || '',
            updatedAt: serverTimestamp()
          }
        )

        if (hasAvailabilityPeriodBeenOpened(period)) {
          addAvailabilityDaysToBatch({
            batch,
            restaurantId,
            period,
            availabilityStatus:
              isPeriodEffectivelyOpen(period)
                ? 'open'
                : 'closed',
            closesAt: period.closesAt,
            blockedDates: normalizedBlockedDates,
            editorData
          })
        }

        await batch.commit()

        return normalizedBlockedDates
      } catch (error) {
        console.error(
          'Błąd zapisu wyłączonych dni:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }

    const getPeriodDeletionPreview = async periodId => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId) {
        throw new Error(
          'Brakuje danych potrzebnych do usunięcia okresu.'
        )
      }

      const existingPeriod = periods.value.find(
        period => period.id === periodId
      )

      if (!existingPeriod) {
        throw new Error(
          'Nie znaleziono wybranego okresu.'
        )
      }

      if (isPeriodEffectivelyOpen(existingPeriod)) {
        throw new Error(
          'Najpierw zamknij otwarty okres dyspozycji.'
        )
      }

      if (!hasAvailabilityPeriodBeenOpened(existingPeriod)) {
        throw new Error(
          'Ten szkic nie był jeszcze otwarty i nie ma danych okresu do wyboru.'
        )
      }

      const getRangeSnapshot = collectionName => getDocs(query(
        collection(db, 'users', restaurantId, collectionName),
        where('date', '>=', existingPeriod.dateFrom),
        where('date', '<=', existingPeriod.dateTo)
      ))

      const [availabilityDaysSnapshot, availabilityEntriesSnapshot] =
        await Promise.all([
          getRangeSnapshot('dyspozycje_dni'),
          getRangeSnapshot('grafik_dyspozycyjnosc')
        ])

      return buildPeriodDeletionPreview({
        period: existingPeriod,
        daySnapshots: availabilityDaysSnapshot.docs.map(snapshot => ({
          id: snapshot.id,
          ...snapshot.data()
        })),
        availabilityEntries: availabilityEntriesSnapshot.docs.map(snapshot => ({
          id: snapshot.id,
          ...snapshot.data()
        }))
      })
    }

    const deleteNeverOpenedDraft = async periodId => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId) {
        throw new Error(
          'Brakuje danych potrzebnych do usunięcia szkicu.'
        )
      }

      const existingPeriod = periods.value.find(
        period => period.id === periodId
      )

      if (!existingPeriod) {
        throw new Error('Nie znaleziono wybranego szkicu.')
      }

      if (
        isPeriodEffectivelyOpen(existingPeriod) ||
        hasAvailabilityPeriodBeenOpened(existingPeriod)
      ) {
        throw new Error(
          'Proste usunięcie jest dostępne wyłącznie dla nigdy nieotwartego szkicu.'
        )
      }

      isSaving.value = true

      try {
        await deleteDoc(doc(
          db,
          'users',
          restaurantId,
          'grafik_okresy_dyspozycji',
          periodId
        ))

        periods.value = applyAvailabilityPeriodDeletion(
          { periods: periods.value },
          periodId
        ).periods

        return { period: 1 }
      } finally {
        isSaving.value = false
      }
    }

    const deletePeriod = async (
      periodId,
      {
        removeEmployeeEntries = true,
        removeManagerEntries = false,
        removeManagerCorrections = false
      } = {}
    ) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId) {
        throw new Error(
          'Brakuje danych potrzebnych do usunięcia okresu.'
        )
      }

      const existingPeriod = periods.value.find(
        period => period.id === periodId
      )

      if (!existingPeriod) {
        throw new Error('Nie znaleziono wybranego okresu.')
      }

      if (isPeriodEffectivelyOpen(existingPeriod)) {
        throw new Error('Najpierw zamknij otwarty okres dyspozycji.')
      }

      if (!hasAvailabilityPeriodBeenOpened(existingPeriod)) {
        throw new Error(
          'Nigdy nieotwarty szkic usuń bez czyszczenia danych okresu.'
        )
      }

      isSaving.value = true

      try {
        const preview = await getPeriodDeletionPreview(periodId)
        const operations = []
        const changedAvailabilityDates = new Set()

        preview.daySnapshots.forEach(day => {
          operations.push({
            type: 'delete',
            ref: doc(db, 'users', restaurantId, 'dyspozycje_dni', day.id)
          })
        })

        preview.availabilityEntries.forEach(entry => {
          const result = getAvailabilityEntryAfterPeriodDeletion({
            entry,
            removeEmployeeEntries,
            removeManagerEntries,
            removeManagerCorrections
          })
          if (result.action === 'keep') return

          changedAvailabilityDates.add(entry.date)
          const entryRef = doc(
            db,
            'users',
            restaurantId,
            'grafik_dyspozycyjnosc',
            entry.id
          )

          if (result.action === 'delete') {
            operations.push({ type: 'delete', ref: entryRef })
            return
          }

          const updateData = {
            ...result.data,
            updatedAt: serverTimestamp()
          }
          if (updateData.removeEmployeeEntry) {
            delete updateData.removeEmployeeEntry
            updateData.employeeEntry = deleteField()
          }
          if (updateData.removeManagerEntry) {
            delete updateData.removeManagerEntry
            updateData.managerEntry = deleteField()
          }
          operations.push({
            type: 'update',
            ref: entryRef,
            data: updateData
          })
        })

        changedAvailabilityDates.forEach(dateKey => {
          operations.push({
            type: 'set',
            ref: doc(
              db,
              'users',
              restaurantId,
              'grafik_dyspozycyjnosc_wersje',
              dateKey
            ),
            data: {
              date: dateKey,
              version: increment(1),
              updatedAt: serverTimestamp()
            },
            options: { merge: true }
          })
        })

        // Nagłówek jest usuwany jako ostatni. Jeżeli wcześniejszy batch zawiedzie,
        // okres pozostaje widoczny i operację można bezpiecznie ponowić.
        await commitCleanupOperations(operations)
        await deleteDoc(doc(
          db,
          'users',
          restaurantId,
          'grafik_okresy_dyspozycji',
          periodId
        ))

        periods.value = applyAvailabilityPeriodDeletion(
          { periods: periods.value },
          periodId
        ).periods

        return {
          period: 1,
          daySnapshots: preview.counts.daySnapshots,
          employeeEntries: removeEmployeeEntries
            ? preview.counts.employeeEntries
            : 0,
          managerEntries: removeManagerEntries
            ? preview.counts.managerEntries
            : 0,
          managerCorrections: removeManagerCorrections
            ? preview.counts.managerCorrections
            : 0
        }
      } catch (error) {
        console.error(
          'Błąd usuwania okresu dyspozycji:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }

    const commitCleanupOperations = async (
      operations,
      chunkSize = 400
    ) => {
      for (
        let startIndex = 0;
        startIndex < operations.length;
        startIndex += chunkSize
      ) {
        const batch = writeBatch(db)

        operations
          .slice(startIndex, startIndex + chunkSize)
          .forEach(operation => {
            if (operation.type === 'delete') {
              batch.delete(operation.ref)
              return
            }

            if (operation.type === 'set') {
              batch.set(
                operation.ref,
                operation.data,
                operation.options || {}
              )
              return
            }

            batch.update(
              operation.ref,
              operation.data
            )
          })

        await batch.commit()
      }
    }

    const clearAvailabilityDataRange = async ({
      dateFrom,
      dateTo,
      clearEmployeeEntries = false,
      clearManagerEntries = false
    }) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId) {
        throw new Error(
          'Nie udało się rozpoznać restauracji.'
        )
      }

      if (!dateFrom || !dateTo || dateFrom > dateTo) {
        throw new Error(
          'Wybierz prawidłowy zakres dat do wyczyszczenia.'
        )
      }

      if (
        !clearEmployeeEntries &&
        !clearManagerEntries
      ) {
        throw new Error(
          'Zaznacz przynajmniej jeden rodzaj danych do usunięcia.'
        )
      }

      isSaving.value = true

      try {
        const periodsRef = collection(
          db,
          'users',
          restaurantId,
          'grafik_okresy_dyspozycji'
        )

        const periodsSnapshot = await getDocs(periodsRef)

        const overlappingPeriods = periodsSnapshot.docs
          .map(documentSnapshot => ({
            id: documentSnapshot.id,
            ref: documentSnapshot.ref,
            ...documentSnapshot.data()
          }))
          .filter(period => {
            return rangesOverlap(
              dateFrom,
              dateTo,
              period.dateFrom,
              period.dateTo
            )
          })

        const openPeriod = overlappingPeriods.find(
          period => isPeriodEffectivelyOpen(period)
        )

        if (openPeriod) {
          throw new Error(
            `Najpierw wstrzymaj otwarty okres „${openPeriod.name}”.`
          )
        }

        const getRangeSnapshot = collectionName => {
          return getDocs(
            query(
              collection(
                db,
                'users',
                restaurantId,
                collectionName
              ),
              where('date', '>=', dateFrom),
              where('date', '<=', dateTo)
            )
          )
        }

        const availabilityEntriesSnapshot = await getRangeSnapshot(
          'grafik_dyspozycyjnosc'
        )

        const operations = []
        const changedAvailabilityDates = new Set()
        let changedEntriesCount = 0

        if (availabilityEntriesSnapshot) {
          availabilityEntriesSnapshot.docs.forEach(
            documentSnapshot => {
              const data = documentSnapshot.data()
              const cleanupOperation = buildAvailabilityEntryCleanup({
                entry: data,
                clearEmployeeEntries,
                clearManagerEntries,
                deletedField: deleteField(),
                updatedAt: serverTimestamp()
              })

              if (!cleanupOperation) return

              operations.push({
                ...cleanupOperation,
                ref: documentSnapshot.ref
              })

              changedEntriesCount += 1

              if (data.date) {
                changedAvailabilityDates.add(data.date)
              }
            }
          )
        }

        changedAvailabilityDates.forEach(dateKey => {
          operations.push({
            type: 'set',
            ref: doc(
              db,
              'users',
              restaurantId,
              'grafik_dyspozycyjnosc_wersje',
              dateKey
            ),
            data: {
              date: dateKey,
              version: increment(1),
              updatedAt: serverTimestamp()
            },
            options: { merge: true }
          })
        })

        await commitCleanupOperations(operations)

        return {
          entriesCount: changedEntriesCount
        }
      } catch (error) {
        console.error(
          'Błąd czyszczenia danych dyspozycji:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }




    const openPeriod = async (
      periodId,
      editorData,
      { confirmCoverageShortage = false } = {}
    ) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId) {
        throw new Error(
          'Brakuje danych potrzebnych do otwarcia okresu.'
        )
      }

      const period = periods.value.find(
        item => item.id === periodId
      )

      if (!period) {
        throw new Error(
          'Nie znaleziono wybranego okresu.'
        )
      }

      if (period.status !== 'draft') {
        throw new Error(
          'Można otworzyć wyłącznie okres zapisany jako szkic.'
        )
      }

      if (!period.demandModelId) {
        throw new Error(
          'Wybierz model zapotrzebowania przed otwarciem dyspozycji.'
        )
      }

      if (
        getTimestampMilliseconds(period.closesAt) <
        Date.now()
      ) {
        throw new Error(
          'Termin wprowadzania zmian już minął. Ustaw nowy termin.'
        )
      }

      const todayDateKey =
        formatLocalDateKey(new Date())

      if (
        !period.dateTo ||
        period.dateTo < todayDateKey
      ) {
        throw new Error(
          'Nie można otworzyć okresu, którego zakres już się zakończył.'
        )
      }

      const conflictingPeriod = periods.value.find(
        otherPeriod => {
          return (
            otherPeriod.id !== period.id &&
            isPeriodEffectivelyOpen(otherPeriod) &&
            rangesOverlap(
              period.dateFrom,
              period.dateTo,
              otherPeriod.dateFrom,
              otherPeriod.dateTo
            )
          )
        }
      )

      if (conflictingPeriod) {
        throw new Error(
          `Ten zakres pokrywa się z otwartym okresem „${conflictingPeriod.name}”.`
        )
      }

      isSaving.value = true

      try {
        assertOpenBatchCapacity(period)
        await assertPeriodDoesNotOverlapSchedule(
          restaurantId,
          period
        )

        const periodRef = doc(
          db,
          'users',
          restaurantId,
          'grafik_okresy_dyspozycji',
          periodId
        )

        const [
          demandModelSnapshot,
          positionsSnapshot,
          employeesSnapshot,
          availabilitySnapshot
        ] = await Promise.all([
          getDoc(doc(
            db,
            'users',
            restaurantId,
            'scheduleDemandModels',
            period.demandModelId
          )),
          getDocs(collection(db, 'users', restaurantId, 'positions')),
          getDocs(collection(db, 'users', restaurantId, 'scheduleEmployees')),
          getDocs(query(
            collection(
              db,
              'users',
              restaurantId,
              'grafik_dyspozycyjnosc'
            ),
            where('date', '>=', period.dateFrom),
            where('date', '<=', period.dateTo)
          ))
        ])

        if (!demandModelSnapshot.exists()) {
          throw new Error(
            'Wybrany model zapotrzebowania już nie istnieje. Wybierz inny model.'
          )
        }

        if (employeesSnapshot.empty) {
          throw new Error(
            'Dane pracowników dla Grafiku nie są jeszcze przygotowane. Poproś właściciela o przygotowanie danych przed otwarciem okresu.'
          )
        }

        const periodRevision = INITIAL_PERIOD_REVISION
        const openedDaySnapshots = buildOpenedPeriodDaySnapshots({
          period,
          demandModel: {
            id: demandModelSnapshot.id,
            ...demandModelSnapshot.data()
          },
          positions: positionsSnapshot.docs.map(snapshot => ({
            id: snapshot.id,
            ...snapshot.data()
          })),
          periodRevision
        })

        const coverageShortages = evaluatePeriodOpeningCoverageShortages({
          period,
          openedDaySnapshots,
          employees: employeesSnapshot.docs.map(snapshot => (
            normalizeScheduleEmployeeProjection(snapshot.data(), snapshot.id)
          )),
          availabilityEntries: availabilitySnapshot.docs.map(
            snapshot => ({
              id: snapshot.id,
              ...snapshot.data()
            })
          )
        })

        if (coverageShortages.length && !confirmCoverageShortage) {
          const error = new Error(
            'Zapisane dyspozycje nie zapewniają pełnej obsady dla wybranego modelu.'
          )
          error.code = AVAILABILITY_PERIOD_ERROR_CODES.COVERAGE_WARNING
          error.shortages = coverageShortages
          throw error
        }

        const batch = writeBatch(db)
        const notificationOpenSequence = 1
        const notificationEventRef = doc(
          db,
          'restaurants',
          restaurantId,
          'notificationEvents',
          buildAvailabilityPeriodOpenedEventId(
            periodId,
            notificationOpenSequence
          )
        )
        const notificationOpenEventId = notificationEventRef.id

        batch.update(periodRef, {
          status: 'open',

          openedById:
            editorData?.id || null,

          openedByName:
            editorData?.name || '',

          openedAt: serverTimestamp(),
          firstOpenedAt: serverTimestamp(),
          notificationOpenSequence,
          notificationOpenEventId,
          periodRevision,
          demandModelNameSnapshot:
            openedDaySnapshots[0]?.demandModelNameSnapshot || '',
          demandModelVersionSnapshot:
            openedDaySnapshots[0]?.demandModelVersionSnapshot || null,
          demandModelSnapshotSchemaVersion:
            openedDaySnapshots[0]?.demandModelSnapshotSchemaVersion || 1,
          demandModelSnapshot:
            openedDaySnapshots[0]?.demandModelSnapshot || null,

          updatedById:
            editorData?.id || null,

          updatedByName:
            editorData?.name || '',

          updatedAt: serverTimestamp()
        })

        addAvailabilityDaysToBatch({
          batch,
          restaurantId,
          period,
          availabilityStatus: 'open',
          closesAt: period.closesAt,
          blockedDates: period.blockedDates,
          editorData,
          openedDaySnapshots
        })
        batch.set(
          notificationEventRef,
          buildAvailabilityPeriodOpenedEvent({
            restaurantId,
            periodId,
            openSequence: notificationOpenSequence,
            dateFrom: period.dateFrom,
            dateTo: period.dateTo,
            createdAt: serverTimestamp(),
            createdByAuthUid: getAuth().currentUser?.uid || null
          })
        )

        await batch.commit()
      } catch (error) {
        console.error(
          'Błąd otwierania okresu dyspozycji:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }

    const closePeriod = async (
      periodId,
      editorData
    ) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId) {
        throw new Error(
          'Brakuje danych potrzebnych do zamknięcia okresu.'
        )
      }

      const period = periods.value.find(
        item => item.id === periodId
      )

      if (!period || !isPeriodEffectivelyOpen(period)) {
        throw new Error(
          'Ten okres nie jest obecnie otwarty.'
        )
      }

      isSaving.value = true

      try {
        const batch = writeBatch(db)

        batch.update(
          doc(
            db,
            'users',
            restaurantId,
            'grafik_okresy_dyspozycji',
            periodId
          ),
          {
            status: 'closed',
            closedById: editorData?.id || null,
            closedByName: editorData?.name || '',
            closedAt: serverTimestamp(),
            updatedById: editorData?.id || null,
            updatedByName: editorData?.name || '',
            updatedAt: serverTimestamp()
          }
        )

        addAvailabilityDaysToBatch({
          batch,
          restaurantId,
          period,
          availabilityStatus: 'closed',
          closesAt: period.closesAt,
          blockedDates: period.blockedDates,
          editorData
        })

        await batch.commit()
      } catch (error) {
        console.error(
          'Błąd zamykania okresu dyspozycji:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }

    const extendPeriodDeadline = async (
      periodId,
      closesOn,
      editorData
    ) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId || !closesOn) {
        throw new Error(
          'Brakuje danych potrzebnych do przedłużenia terminu.'
        )
      }

      const period = periods.value.find(
        item => item.id === periodId
      )

      if (!period || !isPeriodEffectivelyOpen(period)) {
        throw new Error(
          'Można przedłużyć wyłącznie aktualnie otwarty okres.'
        )
      }

      const todayDateKey = formatLocalDateKey(new Date())
      const newClosesAt = getEndOfDayTimestamp(closesOn)

      if (
        closesOn < todayDateKey ||
        closesOn > period.dateTo
      ) {
        throw new Error(
          'Nowy termin musi przypadać od dzisiaj do końca okresu.'
        )
      }

      

      isSaving.value = true

      try {
        const batch = writeBatch(db)

        batch.update(
          doc(
            db,
            'users',
            restaurantId,
            'grafik_okresy_dyspozycji',
            periodId
          ),
          {
            closesAt: newClosesAt,
            deadlineExtendedById: editorData?.id || null,
            deadlineExtendedByName: editorData?.name || '',
            deadlineExtendedAt: serverTimestamp(),
            updatedById: editorData?.id || null,
            updatedByName: editorData?.name || '',
            updatedAt: serverTimestamp()
          }
        )

        addAvailabilityDaysToBatch({
          batch,
          restaurantId,
          period,
          availabilityStatus: 'open',
          closesAt: newClosesAt,
          blockedDates: period.blockedDates,
          editorData
        })

        await batch.commit()
      } catch (error) {
        console.error(
          'Błąd przedłużania terminu okresu dyspozycji:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }

    const updatePeriodAvailabilitySettings = async (
      periodId,
      {
        closesOn,
        blockedDates
      },
      editorData
    ) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId || !closesOn) {
        throw new Error(
          'Brakuje danych potrzebnych do zapisania zmian okresu.'
        )
      }

      const period = periods.value.find(
        item => item.id === periodId
      )

      if (
        !period ||
        period.status === 'draft' ||
        !hasAvailabilityPeriodBeenOpened(period)
      ) {
        throw new Error(
          'Te zmiany można zapisać dopiero po pierwszym otwarciu okresu.'
        )
      }

      const todayDateKey = formatLocalDateKey(new Date())
      const currentClosesOn = formatLocalDateKey(
        new Date(getTimestampMilliseconds(period.closesAt))
      )

      if (
        closesOn > period.dateTo ||
        (
          closesOn < todayDateKey &&
          closesOn !== currentClosesOn
        )
      ) {
        throw new Error(
          'Termin musi przypadać od dzisiaj do końca okresu.'
        )
      }

      const normalizedBlockedDates = normalizeBlockedDates(
        blockedDates,
        period.dateFrom,
        period.dateTo
      )
      const newClosesAt = getEndOfDayTimestamp(closesOn)
      const availabilityStatus = isPeriodEffectivelyOpen(period)
        ? 'open'
        : 'closed'

      isSaving.value = true

      try {
        const batch = writeBatch(db)

        batch.update(
          doc(
            db,
            'users',
            restaurantId,
            'grafik_okresy_dyspozycji',
            periodId
          ),
          {
            closesAt: newClosesAt,
            blockedDates: normalizedBlockedDates,
            availabilitySettingsUpdatedById:
              editorData?.id || null,
            availabilitySettingsUpdatedByName:
              editorData?.name || '',
            availabilitySettingsUpdatedAt:
              serverTimestamp(),
            updatedById: editorData?.id || null,
            updatedByName: editorData?.name || '',
            updatedAt: serverTimestamp()
          }
        )

        addAvailabilityDaysToBatch({
          batch,
          restaurantId,
          period,
          availabilityStatus,
          closesAt: newClosesAt,
          blockedDates: normalizedBlockedDates,
          editorData
        })

        await batch.commit()

        return {
          closesOn,
          blockedDates: normalizedBlockedDates
        }
      } catch (error) {
        console.error(
          'Błąd zapisu zmian okresu dyspozycji:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }

    const updatePeriodAvailabilitySettingsAndClose = async (
      periodId,
      {
        closesOn,
        blockedDates
      },
      editorData
    ) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId || !closesOn) {
        throw new Error(
          'Brakuje danych potrzebnych do zapisania i wstrzymania okresu.'
        )
      }

      const period = periods.value.find(
        item => item.id === periodId
      )

      if (!period || !isPeriodEffectivelyOpen(period)) {
        throw new Error(
          'Można zapisać i wstrzymać wyłącznie aktualnie otwarty okres.'
        )
      }

      const todayDateKey = formatLocalDateKey(new Date())
      const currentClosesOn = formatLocalDateKey(
        new Date(getTimestampMilliseconds(period.closesAt))
      )

      if (
        closesOn > period.dateTo ||
        (
          closesOn < todayDateKey &&
          closesOn !== currentClosesOn
        )
      ) {
        throw new Error(
          'Termin musi przypadać od dzisiaj do końca okresu.'
        )
      }

      const normalizedBlockedDates = normalizeBlockedDates(
        blockedDates,
        period.dateFrom,
        period.dateTo
      )
      const newClosesAt = getEndOfDayTimestamp(closesOn)

      isSaving.value = true

      try {
        const batch = writeBatch(db)

        batch.update(
          doc(
            db,
            'users',
            restaurantId,
            'grafik_okresy_dyspozycji',
            periodId
          ),
          {
            status: 'closed',
            closesAt: newClosesAt,
            blockedDates: normalizedBlockedDates,
            availabilitySettingsUpdatedById:
              editorData?.id || null,
            availabilitySettingsUpdatedByName:
              editorData?.name || '',
            availabilitySettingsUpdatedAt:
              serverTimestamp(),
            closedById: editorData?.id || null,
            closedByName: editorData?.name || '',
            closedAt: serverTimestamp(),
            updatedById: editorData?.id || null,
            updatedByName: editorData?.name || '',
            updatedAt: serverTimestamp()
          }
        )

        addAvailabilityDaysToBatch({
          batch,
          restaurantId,
          period,
          availabilityStatus: 'closed',
          closesAt: newClosesAt,
          blockedDates: normalizedBlockedDates,
          editorData
        })

        await batch.commit()

        return {
          closesOn,
          blockedDates: normalizedBlockedDates
        }
      } catch (error) {
        console.error(
          'Błąd zapisu zmian i wstrzymywania okresu dyspozycji:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }

    const reopenPeriod = async (
      periodId,
      closesOn,
      editorData,
      blockedDates = null
    ) => {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      const restaurantId = await getRestaurantId()

      if (!restaurantId || !periodId || !closesOn) {
        throw new Error(
          'Brakuje danych potrzebnych do ponownego otwarcia okresu.'
        )
      }

      const period = periods.value.find(
        item => item.id === periodId
      )

      if (!period) {
        throw new Error(
          'Nie znaleziono wybranego okresu.'
        )
      }

      if (isPeriodEffectivelyOpen(period)) {
        throw new Error(
          'Ten okres jest już otwarty.'
        )
      }

      if (period.status === 'draft') {
        throw new Error(
          'Szkic otwórz przyciskiem „Otwórz dyspozycje”.'
        )
      }

      if (!period.demandModelId) {
        throw new Error(
          'Ten okres nie ma wybranego modelu zapotrzebowania.'
        )
      }

      if (
        !Number(period.periodRevision) ||
        !period.demandModelSnapshot ||
        !Number(period.demandModelSnapshotSchemaVersion)
      ) {
        throw new Error(
          'Ten starszy okres nie ma kompletnego snapshotu modelu. Usuń go i utwórz nowy okres.'
        )
      }

      const todayDateKey = formatLocalDateKey(new Date())

      if (!period.dateTo || period.dateTo < todayDateKey) {
        throw new Error(
          'Nie można ponownie otworzyć okresu, którego zakres już minął.'
        )
      }

      if (
        closesOn < todayDateKey ||
        closesOn > period.dateTo
      ) {
        throw new Error(
          'Nowy termin musi przypadać od dzisiaj do końca okresu.'
        )
      }

      const normalizedBlockedDates = normalizeBlockedDates(
        Array.isArray(blockedDates)
          ? blockedDates
          : period.blockedDates,
        period.dateFrom,
        period.dateTo
      )

      const conflictingPeriod = periods.value.find(
        otherPeriod => {
          return (
            otherPeriod.id !== period.id &&
            isPeriodEffectivelyOpen(otherPeriod) &&
            rangesOverlap(
              period.dateFrom,
              period.dateTo,
              otherPeriod.dateFrom,
              otherPeriod.dateTo
            )
          )
        }
      )

      if (conflictingPeriod) {
        throw new Error(
          `Ten zakres pokrywa się z otwartym okresem „${conflictingPeriod.name}”.`
        )
      }

      isSaving.value = true

      try {
        assertOpenBatchCapacity(period)
        await assertPeriodDoesNotOverlapSchedule(
          restaurantId,
          period
        )

        const newClosesAt = getEndOfDayTimestamp(closesOn)
        const batch = writeBatch(db)
        const notificationOpenSequence =
          (Number(period.notificationOpenSequence) || 0) + 1
        const notificationEventRef = doc(
          db,
          'restaurants',
          restaurantId,
          'notificationEvents',
          buildAvailabilityPeriodOpenedEventId(
            periodId,
            notificationOpenSequence
          )
        )
        const notificationOpenEventId = notificationEventRef.id

        batch.update(
          doc(
            db,
            'users',
            restaurantId,
            'grafik_okresy_dyspozycji',
            periodId
          ),
          {
            status: 'open',
            closesAt: newClosesAt,
            blockedDates: normalizedBlockedDates,
            reopenedById: editorData?.id || null,
            reopenedByName: editorData?.name || '',
            reopenedAt: serverTimestamp(),
            notificationOpenSequence,
            notificationOpenEventId,
            updatedById: editorData?.id || null,
            updatedByName: editorData?.name || '',
            updatedAt: serverTimestamp()
          }
        )

        addAvailabilityDaysToBatch({
          batch,
          restaurantId,
          period,
          availabilityStatus: 'open',
          closesAt: newClosesAt,
          blockedDates: normalizedBlockedDates,
          editorData
        })
        batch.set(
          notificationEventRef,
          buildAvailabilityPeriodOpenedEvent({
            restaurantId,
            periodId,
            openSequence: notificationOpenSequence,
            dateFrom: period.dateFrom,
            dateTo: period.dateTo,
            createdAt: serverTimestamp(),
            createdByAuthUid: getAuth().currentUser?.uid || null
          })
        )

        await batch.commit()
      } catch (error) {
        console.error(
          'Błąd ponownego otwierania okresu dyspozycji:',
          error
        )

        throw error
      } finally {
        isSaving.value = false
      }
    }


      

    const clearSensitiveData = () => {
      stopPeriodsListener()
      periods.value = []
      isLoading.value = false
      isSaving.value = false
    }

    return {
      periods,
      isLoading,
      isSaving,
      fetchPeriods,
      stopPeriodsListener,
      addPeriod,
      updatePeriod,
      updateBlockedDates,
      getPeriodDeletionPreview,
      deleteNeverOpenedDraft,
      deletePeriod,
      clearAvailabilityDataRange,
      openPeriod,
      closePeriod,
      extendPeriodDeadline,
      updatePeriodAvailabilitySettings,
      updatePeriodAvailabilitySettingsAndClose,
      reopenPeriod,
      clearSensitiveData
    }


  }
)
