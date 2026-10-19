import { defineStore } from 'pinia'
import { watch } from 'vue'
import { collection, deleteDoc, doc, getDoc, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore'
import { getAuth } from 'firebase/auth'
import { db } from '../firebase.js'
import { useAuthorizationStore } from './authorizationStore.js'
import { isRestaurantContextCurrent } from '../utils/restaurantDataContext.js'
import {
  getWeeklyMaximumValidationMessage
} from '../utils/employmentRules.js'
import {
  normalizeSettlementPeriodConfig
} from '../domain/scheduleGenerator/settlementPeriods.js'
import {
  createScheduleListenerSlot,
  shouldIgnoreScheduleListenerError
} from '../utils/scheduleAvailabilityAccess.js'
import {
  createProfileInUseError,
  getEmployeeProfileDependencies
} from '../utils/employeeProfileDependencies.js'

const TARGET_UNITS = ['week', 'month', 'settlementPeriod']
export const EMPLOYMENT_PROFILE_ACCESS_PERMISSIONS = Object.freeze([
  'can_manage_employees',
  'can_manage_schedule'
])

const createId = prefix => {
  if (globalThis.crypto?.randomUUID) return `${prefix}_${globalThis.crypto.randomUUID()}`
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`
}

const padNumber = value => String(value).padStart(2, '0')

const createVersionId = () => {
  const now = new Date()
  const date = [now.getFullYear(), padNumber(now.getMonth() + 1), padNumber(now.getDate())].join('')
  const time = [padNumber(now.getHours()), padNumber(now.getMinutes()), padNumber(now.getSeconds())].join('')
  return `${date}_${time}`
}

const normalizeNumber = (value, fallback, minimum, maximum, integer = false) => {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  const normalized = Math.min(maximum, Math.max(minimum, number))
  return integer ? Math.round(normalized) : normalized
}

const normalizeApplies = (value, fallback = true) => {
  return typeof value === 'boolean' ? value : fallback
}

const normalizeSimpleRule = (rule, valueKey, fallback, minimum, maximum, integer = false) => ({
  applies: normalizeApplies(rule?.applies),
  [valueKey]: normalizeNumber(rule?.[valueKey], fallback, minimum, maximum, integer)
})

export const createDefaultEmploymentProfile = () => ({
  id: null,
  name: '',
  description: '',
  profileVersionNumber: 0,
  profileVersionId: null,
  targetHours: { applies: true, amount: 40, unit: 'week' },
  settlementPeriod: {
    applies: true,
    amount: 1,
    unit: 'month',
    startDate: null
  },
  targetTolerance: { applies: true, minusHours: 4, plusHours: 4 },
  maximumDailyHours: { applies: true, hours: 12 },
  maximumWeeklyHours: { applies: true, hours: 48 },
  minimumRest: { applies: true, hours: 11 },
  minimumWeeklyRest: { applies: true, hours: 35 },
  maximumConsecutiveDays: { applies: true, days: 6 },
  weekendRotation: {
    applies: true,
    maxConsecutiveSaturdays: 1,
    maxConsecutiveSundays: 1
  },
  breaks: [{
    id: createId('break'),
    applies: true,
    afterHours: 6,
    minutes: 15
  }]
})

const legacyRuleApplies = rule => rule?.mode ? rule.mode !== 'off' : true

export const normalizeEmploymentProfile = profile => {
  const source = profile || {}
  const legacyRules = source.rules || {}
  const sourceBreaks = Array.isArray(source.breaks) ? source.breaks : []
  const targetHours = source.targetHours || {
    applies: legacyRuleApplies(legacyRules.weeklyHours),
    amount: legacyRules.weeklyHours?.hours ?? 40,
    unit: 'week'
  }
  const minimumRest = source.minimumRest || {
    applies: legacyRuleApplies(legacyRules.dailyRest),
    hours: legacyRules.dailyRest?.hours ?? 11
  }
  const minimumWeeklyRest = source.minimumWeeklyRest || {
    applies: legacyRuleApplies(legacyRules.weeklyRest),
    hours: legacyRules.weeklyRest?.hours ?? 35
  }
  const maximumConsecutiveDays = source.maximumConsecutiveDays || {
    applies: legacyRuleApplies(legacyRules.maximumConsecutiveDays),
    days: legacyRules.maximumConsecutiveDays?.days ?? 6
  }
  const settlementPeriod = normalizeSettlementPeriodConfig(
    source.settlementPeriod
  )

  return {
    id: source.id || null,
    name: String(source.name || '').trim(),
    description: String(source.description || source.note || '').trim(),
    profileVersionNumber: normalizeNumber(
      source.profileVersionNumber,
      0,
      0,
      Number.MAX_SAFE_INTEGER,
      true
    ),
    profileVersionId: source.profileVersionId || null,
    targetHours: {
      applies: normalizeApplies(targetHours.applies),
      amount: normalizeNumber(targetHours.amount, 40, 0, 744),
      unit: TARGET_UNITS.includes(targetHours.unit) ? targetHours.unit : 'week'
    },
    settlementPeriod,
    targetTolerance: {
      applies: normalizeApplies(source.targetTolerance?.applies) && normalizeApplies(targetHours.applies),
      minusHours: normalizeNumber(source.targetTolerance?.minusHours, 4, 0, 168),
      plusHours: normalizeNumber(source.targetTolerance?.plusHours, 4, 0, 168)
    },
    maximumDailyHours: normalizeSimpleRule(
      source.maximumDailyHours || {
        applies: legacyRuleApplies(legacyRules.dailyHours),
        hours: legacyRules.dailyHours?.hours ?? 12
      },
      'hours', 12, 1, 24
    ),
    maximumWeeklyHours: normalizeSimpleRule(
      source.maximumWeeklyHours, 'hours', 48, 1, 168
    ),
    minimumRest: normalizeSimpleRule(minimumRest, 'hours', 11, 0, 72),
    minimumWeeklyRest: normalizeSimpleRule(minimumWeeklyRest, 'hours', 35, 0, 168),
    maximumConsecutiveDays: normalizeSimpleRule(
      maximumConsecutiveDays, 'days', 6, 1, 31, true
    ),
    weekendRotation: {
      applies: normalizeApplies(source.weekendRotation?.applies),
      maxConsecutiveSaturdays: normalizeNumber(
        source.weekendRotation?.maxConsecutiveSaturdays, 1, 1, 12, true
      ),
      maxConsecutiveSundays: normalizeNumber(
        source.weekendRotation?.maxConsecutiveSundays, 1, 1, 12, true
      )
    },
    breaks: sourceBreaks.map(item => ({
      id: item?.id || createId('break'),
      applies: normalizeApplies(item?.applies, item?.mode ? item.mode !== 'off' : true),
      afterHours: normalizeNumber(item?.afterHours, 6, 0, 24),
      minutes: normalizeNumber(item?.minutes, 15, 0, 180, true),
      ...(typeof item?.includedInWorkTime === 'boolean'
        ? { includedInWorkTime: item.includedInWorkTime }
        : {})
    }))
  }
}

const validateProfileConsistency = profile => {
  if (
    profile.targetHours.applies
    && profile.targetHours.unit === 'settlementPeriod'
    && !profile.settlementPeriod.applies
  ) {
    throw new Error(
      'Włącz okres rozliczeniowy, ponieważ docelowa liczba godzin została podana dla całego okresu.'
    )
  }

  const weeklyMaximumError = getWeeklyMaximumValidationMessage(
    profile
  )
  if (weeklyMaximumError) throw new Error(weeklyMaximumError)
}

const cloneProfile = profile => JSON.parse(JSON.stringify(profile))

let employmentProfilesRestaurantId = null
let employmentProfilesReadyPromise = null
let resolveEmploymentProfilesReady = null
let stopEmploymentProfilesAccessWatch = null
const employmentProfilesListenerSlot = createScheduleListenerSlot(
  'employment-profiles'
)

export const hasEmploymentProfileAccess = authorizationStore => (
  authorizationStore?.hasAnyPermission?.(
    EMPLOYMENT_PROFILE_ACCESS_PERMISSIONS
  ) === true
)

const requireEmploymentProfileAccess = () => {
  if (!hasEmploymentProfileAccess(useAuthorizationStore())) {
    throw new Error(
      'Nie masz uprawnienia do zarządzania profilami zatrudnienia.'
    )
  }
}

export const useScheduleEmploymentProfilesStore = defineStore('scheduleEmploymentProfiles', {
  state: () => ({
    profiles: [],
    isLoading: false,
    isSaving: false,
    isDeleting: false,
    error: ''
  }),

  actions: {
    stopProfilesListener({ clearProfiles = true } = {}) {
      employmentProfilesListenerSlot.stop()
      employmentProfilesRestaurantId = null
      employmentProfilesReadyPromise = null
      const resolveReady = resolveEmploymentProfilesReady
      resolveEmploymentProfilesReady = null
      this.isLoading = false
      if (clearProfiles) {
        this.profiles = []
        this.error = ''
      }
      if (resolveReady) resolveReady(this.profiles)
    },

    ensureAccessWatcher() {
      if (stopEmploymentProfilesAccessWatch) return

      const store = this
      const authorizationStore = useAuthorizationStore()
      stopEmploymentProfilesAccessWatch = watch(
        () => ({
          restaurantId: authorizationStore.restaurantId,
          hasAccess: hasEmploymentProfileAccess(authorizationStore)
        }),
        async (current, previous) => {
          if (!current.hasAccess || !current.restaurantId) {
            store.stopProfilesListener({ clearProfiles: true })
            return
          }

          if (
            previous?.hasAccess !== true ||
            previous?.restaurantId !== current.restaurantId
          ) {
            await store.fetchProfiles({ installAccessWatcher: false })
          }
        },
        { deep: true }
      )
    },

    clearSensitiveData() {
      this.stopProfilesListener({ clearProfiles: true })
      if (stopEmploymentProfilesAccessWatch) {
        stopEmploymentProfilesAccessWatch()
        stopEmploymentProfilesAccessWatch = null
      }
      this.$reset()
    },

    async getRestaurantId() {
      return useAuthorizationStore().requireRestaurantId()
    },

    async fetchProfiles({ installAccessWatcher = true } = {}) {
      const authorizationStore = useAuthorizationStore()
      if (installAccessWatcher) this.ensureAccessWatcher()
      if (!hasEmploymentProfileAccess(authorizationStore)) {
        this.stopProfilesListener({ clearProfiles: true })
        return []
      }

      const restaurantId = await this.getRestaurantId()
      if (!restaurantId) throw new Error('Nie udało się rozpoznać restauracji.')
      if (
        employmentProfilesListenerSlot.hasActive() &&
        employmentProfilesRestaurantId === restaurantId
      ) {
        return employmentProfilesReadyPromise || this.profiles
      }

      const listener = employmentProfilesListenerSlot.begin()
      employmentProfilesRestaurantId = restaurantId
      this.isLoading = true
      this.error = ''
      const store = this

      employmentProfilesReadyPromise = new Promise(resolve => {
        let firstSnapshot = true
        const finishInitialLoad = () => {
          if (!firstSnapshot) return
          firstSnapshot = false
          if (employmentProfilesListenerSlot.isCurrent(listener)) {
            store.isLoading = false
          }
          if (resolveEmploymentProfilesReady === finishInitialLoad) {
            resolveEmploymentProfilesReady = null
          }
          resolve(store.profiles)
        }
        resolveEmploymentProfilesReady = finishInitialLoad
        const unsubscribe = onSnapshot(
          collection(db, 'users', restaurantId, 'grafik_profile_zatrudnienia'),
          snapshot => {
            const currentAuthorizationStore = useAuthorizationStore()
            if (
              !employmentProfilesListenerSlot.isCurrent(listener) ||
              !hasEmploymentProfileAccess(currentAuthorizationStore) ||
              !isRestaurantContextCurrent(
                restaurantId,
                currentAuthorizationStore.restaurantId
              )
            ) {
              finishInitialLoad()
              return
            }
            employmentProfilesListenerSlot.markSnapshotDelivered(listener)
            store.profiles = snapshot.docs
              .map(profileSnapshot => normalizeEmploymentProfile({
                id: profileSnapshot.id,
                ...profileSnapshot.data()
              }))
              .sort((first, second) => first.name.localeCompare(second.name, 'pl'))
            finishInitialLoad()
          },
          error => {
            if (shouldIgnoreScheduleListenerError({
              listener,
              isCurrentListener: employmentProfilesListenerSlot.isCurrent,
              managerAccessRequired: true,
              managerAccessAtStart: true,
              error
            })) {
              finishInitialLoad()
              employmentProfilesListenerSlot.finish(listener)
              return
            }

            console.error('Błąd pobierania profili zatrudnienia:', error)
            if (employmentProfilesListenerSlot.isCurrent(listener)) {
              employmentProfilesRestaurantId = null
              store.error = error?.message || 'Nie udało się pobrać profili zatrudnienia.'
              store.isLoading = false
            }
            employmentProfilesListenerSlot.finish(listener)
            finishInitialLoad()
          }
        )
        employmentProfilesListenerSlot.attach(listener, unsubscribe)
      })

      return employmentProfilesReadyPromise
    },

    async saveProfile(profile) {
      if (this.isSaving) return null
      const normalizedProfile = normalizeEmploymentProfile(profile)
      if (!normalizedProfile.name) throw new Error('Wpisz nazwę profilu zatrudnienia.')
      validateProfileConsistency(normalizedProfile)
      requireEmploymentProfileAccess()

      this.isSaving = true
      this.error = ''

      try {
        const restaurantId = await this.getRestaurantId()
        if (!restaurantId) throw new Error('Nie udało się rozpoznać restauracji.')

        const isNew = !normalizedProfile.id
        const profileRef = isNew
          ? doc(collection(db, 'users', restaurantId, 'grafik_profile_zatrudnienia'))
          : doc(db, 'users', restaurantId, 'grafik_profile_zatrudnienia', normalizedProfile.id)
        const authorizationStore = useAuthorizationStore()
        const auth = getAuth()
        const nextVersionNumber = normalizedProfile.profileVersionNumber + 1
        const nextVersionId = createVersionId()
        const currentSnapshot = isNew ? null : await getDoc(profileRef)
        const currentCreatedAt = currentSnapshot?.data()?.createdAt || serverTimestamp()
        const storedProfile = {
          ...normalizedProfile,
          id: profileRef.id,
          profileVersionNumber: nextVersionNumber,
          profileVersionId: nextVersionId,
          schemaVersion: 5,
          updatedAt: serverTimestamp(),
          updatedBy: authorizationStore.employeeId || auth.currentUser?.uid || null,
          createdAt: currentCreatedAt
        }

        await setDoc(profileRef, storedProfile, { merge: false })

        const savedSnapshot = await getDoc(profileRef)
        if (!savedSnapshot.exists()) throw new Error('Nie udało się potwierdzić zapisu profilu.')

        const localProfile = cloneProfile(normalizeEmploymentProfile({
          id: profileRef.id,
          ...savedSnapshot.data()
        }))
        if (
          localProfile.settlementPeriod.applies !== normalizedProfile.settlementPeriod.applies
          || localProfile.settlementPeriod.amount !== normalizedProfile.settlementPeriod.amount
          || localProfile.settlementPeriod.unit !== normalizedProfile.settlementPeriod.unit
          || localProfile.settlementPeriod.startDate !== normalizedProfile.settlementPeriod.startDate
        ) {
          throw new Error('Nie udało się potwierdzić zapisu okresu rozliczeniowego.')
        }
        const profileIndex = this.profiles.findIndex(item => item.id === profileRef.id)

        if (profileIndex === -1) this.profiles.push(localProfile)
        else this.profiles[profileIndex] = localProfile

        this.profiles.sort((first, second) => first.name.localeCompare(second.name, 'pl'))
        return localProfile
      } catch (error) {
        console.error('Błąd zapisywania profilu zatrudnienia:', error)
        this.error = error?.message || 'Nie udało się zapisać profilu zatrudnienia.'
        throw error
      } finally {
        this.isSaving = false
      }
    },

    async deleteProfile(profileId, {
      employees = [],
      dependenciesVerified = false
    } = {}) {
      requireEmploymentProfileAccess()
      if (!profileId || this.isDeleting) return false
      if (!dependenciesVerified) {
        throw new Error('Nie udało się bezpiecznie sprawdzić przypisań profilu.')
      }
      const dependencies = getEmployeeProfileDependencies({
        employees,
        profileId,
        field: 'employmentProfileId'
      })
      if (dependencies.length) {
        throw createProfileInUseError({
          profileType: 'Profil zatrudnienia',
          dependencies
        })
      }
      this.isDeleting = true
      this.error = ''

      try {
        const restaurantId = await this.getRestaurantId()
        if (!restaurantId) throw new Error('Nie udało się rozpoznać restauracji.')

        await deleteDoc(doc(db, 'users', restaurantId, 'grafik_profile_zatrudnienia', profileId))
        this.profiles = this.profiles.filter(profileItem => profileItem.id !== profileId)
        return true
      } catch (error) {
        console.error('Błąd usuwania profilu zatrudnienia:', error)
        this.error = error?.message || 'Nie udało się usunąć profilu zatrudnienia.'
        throw error
      } finally {
        this.isDeleting = false
      }
    }
  }
})
