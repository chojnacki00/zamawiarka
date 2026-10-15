import { defineStore } from 'pinia'
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore'
import { getAuth } from 'firebase/auth'
import { db } from '../firebase.js'
import { useAuthorizationStore } from './authorizationStore.js'
import { isRestaurantContextCurrent } from '../utils/restaurantDataContext.js'
import {
  buildGeneratorSettingsDocument,
  DEFAULT_GENERATOR_SETTINGS,
  normalizeGeneratorSettings
} from '../utils/scheduleGeneratorSettings.js'

export {
  DEFAULT_GENERATOR_SETTINGS,
  normalizeGeneratorSettings
} from '../utils/scheduleGeneratorSettings.js'

const cloneSettings = settings => JSON.parse(JSON.stringify(settings))

export const useScheduleGeneratorSettingsStore = defineStore('scheduleGeneratorSettings', {
  state: () => ({
    settings: cloneSettings(DEFAULT_GENERATOR_SETTINGS),
    isLoading: false,
    isSaving: false,
    isLoaded: false,
    hasStoredSettings: false,
    loadedRestaurantId: null,
    error: ''
  }),

  actions: {
    clearSensitiveData() {
      this.$reset()
    },

    async getRestaurantId() {
      return useAuthorizationStore().requireRestaurantId()
    },

    async fetchSettings(force = false) {
      const restaurantId = await this.getRestaurantId()
      const restaurantChanged = this.loadedRestaurantId !== restaurantId

      if (restaurantChanged) {
        this.settings = cloneSettings(DEFAULT_GENERATOR_SETTINGS)
        this.isLoaded = false
        this.hasStoredSettings = false
        this.loadedRestaurantId = restaurantId
      }

      if ((!restaurantChanged && this.isLoading) || (this.isLoaded && !force)) {
        return cloneSettings(this.settings)
      }

      this.isLoading = true
      this.error = ''

      try {
        const settingsSnapshot = await getDoc(
          doc(db, 'users', restaurantId, 'grafik_ustawienia', 'generator')
        )
        if (!isRestaurantContextCurrent(
          restaurantId,
          useAuthorizationStore().restaurantId
        )) {
          throw new Error('Aktywna restauracja zmieniła się podczas pobierania danych.')
        }
        const storedData = settingsSnapshot.exists() ? settingsSnapshot.data() : null

        this.hasStoredSettings = Boolean(storedData)
        this.settings = storedData
          ? normalizeGeneratorSettings(storedData)
          : cloneSettings(DEFAULT_GENERATOR_SETTINGS)
        this.isLoaded = true

        return cloneSettings(this.settings)
      } catch (error) {
        console.error('Błąd pobierania ustawień generatora:', error)
        this.error = error?.message || 'Nie udało się pobrać ustawień generatora.'
        throw error
      } finally {
        this.isLoading = false
      }
    },

    async saveSettings(nextSettings) {
      useAuthorizationStore().requirePermission('can_manage_schedule')
      if (this.isSaving) return cloneSettings(this.settings)

      this.isSaving = true
      this.error = ''

      try {
        const restaurantId = await this.getRestaurantId()
        if (!restaurantId) throw new Error('Nie udało się rozpoznać restauracji.')

        const authorizationStore = useAuthorizationStore()
        const auth = getAuth()
        const normalizedSettings = normalizeGeneratorSettings(nextSettings)

        const settingsDocument = buildGeneratorSettingsDocument(
          nextSettings,
          {
            updatedAt: serverTimestamp(),
            updatedBy: authorizationStore.employeeId ||
              auth.currentUser?.uid || null
          }
        )

        await setDoc(
          doc(db, 'users', restaurantId, 'grafik_ustawienia', 'generator'),
          settingsDocument
        )

        if (!isRestaurantContextCurrent(
          restaurantId,
          useAuthorizationStore().restaurantId
        )) {
          throw new Error('Aktywna restauracja zmieniła się podczas zapisywania danych.')
        }

        this.settings = cloneSettings(normalizedSettings)
        this.loadedRestaurantId = restaurantId
        this.isLoaded = true
        this.hasStoredSettings = true
        return cloneSettings(this.settings)
      } catch (error) {
        console.error('Błąd zapisywania ustawień generatora:', error)
        this.error = error?.message || 'Nie udało się zapisać ustawień generatora.'
        throw error
      } finally {
        this.isSaving = false
      }
    }
  }
})
