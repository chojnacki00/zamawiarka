<template>
  <main class="screen-with-topbar published-calendar-screen">
    <div class="zamawiarka-menu-topbar">
      <button
        class="zamawiarka-menu-back"
        type="button"
        title="Wróć"
        @click="router.push('/grafik')"
      >←</button>
      <h2 class="zamawiarka-menu-title">KALENDARZ ZMIAN</h2>
    </div>

    <div class="scroll-area published-calendar-scroll">
      <div class="employee-control">
        <div
          v-if="access.canSelectEmployee"
          class="employee-selector"
        >
          <EmployeeSearchSelect
            v-model="selectedEmployeeId"
            aria-label="Pracownik"
            :options="selectableEmployeeOptions"
            placeholder="Wybierz pracownika"
          />
        </div>

        <div
          v-else
          class="employee-readonly"
          aria-label="Pracownik"
        >
          {{ ownEmployeeName }}
        </div>

        <div v-if="sessionEmployeeError" class="calendar-message error">
          Nie udało się rozpoznać pracownika dla tej sesji.
        </div>
      </div>

      <div v-if="isLoading" class="published-calendar-card calendar-state">
        Pobieranie opublikowanego grafiku...
      </div>

      <section
        v-else-if="loadError"
        class="published-calendar-card calendar-state error"
      >
        <strong>{{ loadError }}</strong>
        <button type="button" @click="refreshCalendar">Spróbuj ponownie</button>
      </section>

      <section v-else class="published-calendar-card calendar-panel">
        <div class="month-navigation">
          <button
            type="button"
            title="Poprzedni opublikowany miesiąc"
            aria-label="Poprzedni opublikowany miesiąc"
            :disabled="!previousMonthKey"
            @click="changeMonth(previousMonthKey)"
          >‹</button>
          <strong>{{ displayedMonthLabel }}</strong>
          <button
            type="button"
            title="Następny opublikowany miesiąc"
            aria-label="Następny opublikowany miesiąc"
            :disabled="!nextMonthKey"
            @click="changeMonth(nextMonthKey)"
          >›</button>
        </div>

        <div v-if="hasNoPublishedSchedules" class="calendar-message">
          Brak opublikowanego grafiku.
        </div>

        <div class="calendar-weekdays" aria-hidden="true">
          <span
            v-for="weekday in PUBLISHED_CALENDAR_WEEKDAYS"
            :key="weekday"
          >{{ weekday }}</span>
        </div>

        <div class="calendar-grid" aria-label="Miesięczny kalendarz zmian">
          <div
            v-for="day in calendarDays"
            :key="day.dateKey"
            class="calendar-day"
            :class="{
              outside: !day.isCurrentMonth,
              inactive: !day.isPublished,
              published: day.isPublished,
              closed: day.isClosed,
              selected: selectedDateKey === day.dateKey
            }"
            :role="day.isInteractive ? 'button' : undefined"
            :tabindex="day.isInteractive ? 0 : undefined"
            :aria-label="day.ariaLabel || undefined"
            :aria-pressed="day.isInteractive
              ? selectedDateKey === day.dateKey
              : undefined"
            @click="selectPublishedDay(day)"
            @keydown.enter.prevent="selectPublishedDay(day)"
            @keydown.space.prevent="selectPublishedDay(day)"
          >
            <span
              class="day-number"
              :class="{ today: day.isToday }"
              aria-hidden="true"
            >{{ day.dayNumber }}</span>
            <span
              v-if="day.isClosed"
              class="published-closed-label"
              aria-hidden="true"
            >Lokal nieczynny</span>
            <div
              v-if="!day.isClosed && day.shiftStack.cards.length"
              class="shift-card-stack"
              aria-hidden="true"
            >
              <div
                v-for="card in day.shiftStack.cards"
                :key="card.id"
                class="published-shift-card"
                :class="{
                  extra: card.isExtra,
                  'has-overflow': day.shiftStack.hiddenCount > 0 &&
                    card.layerIndex === 0
                }"
                :style="getPublishedShiftCardStyle(card)"
              >
                <span class="shift-card-time full-time">
                  {{ card.timeLabel }}
                </span>
                <span
                  v-if="card.isExtra"
                  class="extra-symbol"
                >+</span>
                <span class="shift-card-position">
                  <span class="position-label compact-position-label">
                    {{ card.compactPositionLabel }}
                  </span>
                  <span class="position-label medium-position-label">
                    {{ card.mediumPositionLabel }}
                  </span>
                  <span class="position-label desktop-position-label">
                    {{ card.desktopPositionLabel }}
                  </span>
                </span>
              </div>
              <span
                v-if="day.shiftStack.hiddenCount > 0"
                class="hidden-shifts-count"
              >+{{ day.shiftStack.hiddenCount }}</span>
            </div>
          </div>
        </div>
      </section>
    </div>
  </main>

  <Teleport to="body">
    <div
      v-if="selectedDateKey"
      class="day-details-overlay"
      @click.self="closeDayDetails"
    >
      <section
        ref="dayDetailsDialog"
        class="day-details-dialog"
        role="dialog"
        aria-modal="true"
        :aria-labelledby="dayDetailsTitleId"
        tabindex="-1"
      >
        <header class="day-details-header">
          <button
            v-if="dayDetailsMode === 'roster'"
            type="button"
            class="zamawiarka-menu-back day-details-header-back"
            aria-label="Wróć do mojej zmiany"
            title="Wróć do mojej zmiany"
            @click="dayDetailsMode = 'employee'"
          >←</button>
          <div class="day-details-header-copy">
            <p class="day-details-eyebrow">
              {{ dayDetailsMode === 'roster'
                ? 'Pełna obsada dnia'
                : 'Szczegóły dnia' }}
            </p>
            <h3 :id="dayDetailsTitleId">{{ selectedDateLabel }}</h3>
          </div>
          <button
            type="button"
            class="day-details-close"
            aria-label="Zamknij szczegóły dnia"
            @click="closeDayDetails"
          >×</button>
        </header>

        <div class="day-details-content">
          <template v-if="dayDetailsMode === 'employee'">
            <h4>{{ selectedEmployeeName }}</h4>

            <div
              v-if="selectedEmployeeShifts.length"
              class="day-details-shifts"
            >
              <article
                v-for="shift in selectedEmployeeShifts"
                :key="shift.id"
                class="day-details-shift"
              >
                <strong>{{ shift.timeLabel }}</strong>
                <span>{{ shift.positionLabel }}</span>
                <small v-if="shift.isExtra">Zmiana dodatkowa</small>
              </article>
            </div>
            <p v-else class="day-details-empty">
              {{ access.canSelectEmployee
                ? selectedPublicDay?.isClosed
                  ? 'Lokal nieczynny'
                  : 'Wybrany pracownik nie ma zmiany.'
                : selectedPublicDay?.isClosed
                  ? 'Lokal nieczynny'
                  : 'Nie masz zmiany' }}
            </p>

            <section
              class="day-details-availability"
              :class="selectedAvailabilityDetails.className"
            >
              <h4>Dyspozycja</h4>
              <p v-if="!authorizedEmployeeId">
                Wybierz pracownika, aby zobaczyć jego dyspozycję.
              </p>
              <p v-else-if="isAvailabilityLoading">Pobieranie dyspozycji...</p>
              <p v-else-if="availabilityError" class="error">
                {{ availabilityError }}
              </p>
              <template v-else>
                <strong>{{ selectedAvailabilityDetails.label }}</strong>
                <span>{{ selectedAvailabilityDetails.sourceLabel }}</span>
                <span v-if="selectedAvailabilityDetails.authorName">
                  Autor: {{ selectedAvailabilityDetails.authorName }}
                </span>
                <span v-if="selectedAvailabilityDetails.enteredAtLabel">
                  Wpisano: {{ selectedAvailabilityDetails.enteredAtLabel }}
                </span>
                <span v-if="selectedAvailabilityDetails.note">
                  Informacja: {{ selectedAvailabilityDetails.note }}
                </span>
              </template>
            </section>

            <button
              type="button"
              class="day-details-primary"
              @click="dayDetailsMode = 'roster'"
            >Pełna obsada dnia</button>
          </template>

          <template v-else>
            <div v-if="selectedDayRoster.length" class="day-roster-list">
              <article
                v-for="employee in selectedDayRoster"
                :key="employee.employeeId"
                class="day-roster-person"
              >
                <strong>{{ employee.employeeName }}</strong>
                <div
                  v-for="shift in employee.shifts"
                  :key="shift.id"
                  class="day-roster-shift"
                >
                  <span>{{ shift.timeLabel }}</span>
                  <span>{{ shift.positionLabel }}</span>
                </div>
              </article>
            </div>
            <p v-else class="day-details-empty">
              {{ selectedPublicDay?.isClosed
                ? 'Lokal nieczynny'
                : 'W tym dniu nie ma opublikowanych zmian.' }}
            </p>
          </template>
        </div>
      </section>
    </div>
  </Teleport>
</template>

<script setup>
import {
  computed,
  nextTick,
  onMounted,
  onUnmounted,
  ref,
  watch
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import EmployeeSearchSelect from '../../components/common/EmployeeSearchSelect.vue'
import { useEmployeeAuthStore } from '../../stores/employeeAuthStore.js'
import { useAuthorizationStore } from '../../stores/authorizationStore.js'
import { useScheduleEmployeesStore as useEmployeesStore } from '../../stores/scheduleEmployeesStore.js'
import {
  PUBLISHED_CALENDAR_ERROR_CODES,
  usePublishedScheduleCalendarStore
} from '../../stores/publishedScheduleCalendarStore.js'
import { getEmployeeFullName } from '../../utils/employeeAssignments.js'
import { buildEmployeeSelectOptions } from '../../utils/employeeSelect.js'
import {
  PUBLISHED_CALENDAR_WEEKDAYS,
  buildPublishedDayRoster,
  buildPublishedCalendarEmployeeOptions,
  buildPublishedCalendarDayPresentation,
  buildPublishedEmployeeDayDetails,
  buildPublishedMonthGrid,
  chooseInitialPublishedMonth,
  getAdjacentPublishedMonth,
  getPublishedCalendarAccess,
  resolvePublishedCalendarEmployeeId
} from '../../utils/publishedScheduleCalendar.js'
import {
  buildPublishedAvailabilityDetails,
  formatPublishedDayDate
} from '../../utils/publishedScheduleDayDetails.js'

const router = useRouter()
const route = useRoute()
const employeeAuthStore = useEmployeeAuthStore()
const authorizationStore = useAuthorizationStore()
const employeesStore = useEmployeesStore()
const calendarStore = usePublishedScheduleCalendarStore()
const displayedMonthKey = ref('')
const selectedEmployeeId = ref('')
const selectedDateKey = ref('')
const dayDetailsMode = ref('employee')
const selectedAvailability = ref(null)
const isAvailabilityLoading = ref(false)
const availabilityError = ref('')
const dayDetailsDialog = ref(null)
const isLoading = ref(false)
const loadError = ref('')
const dayDetailsTitleId = 'published-day-details-title'
let availabilityRequestGeneration = 0
let dayDetailsTrigger = null

const getTodayDateKey = () => {
  const today = new Date()
  const year = today.getFullYear()
  const month = String(today.getMonth() + 1).padStart(2, '0')
  const day = String(today.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

const todayDateKey = getTodayDateKey()
const currentMonthKey = todayDateKey.slice(0, 7)
const requestedScheduleId = computed(() => (
  route.query.fromNotification === '1'
    ? String(route.query.scheduleId || '').trim()
    : ''
))
const access = computed(() => getPublishedCalendarAccess({
  hasEmployeeSession: authorizationStore.isEmployee,
  employeeId: authorizationStore.employeeId,
  employeePermissions: {
    can_view_schedule:
      authorizationStore.hasPermission('can_view_schedule'),
    can_manage_schedule:
      authorizationStore.hasPermission('can_manage_schedule')
  },
  hasOwnerAccess: authorizationStore.isOwner
}))
const sessionEmployeeError = computed(() => (
  Boolean(employeeAuthStore.currentEmployee) &&
  !access.value.ownEmployeeId
))
const ownEmployeeName = computed(() => (
  getEmployeeName(employeeAuthStore.currentEmployee) ||
  'Nieznany pracownik'
))
const selectableEmployees = computed(() => (
  buildPublishedCalendarEmployeeOptions({
    employees: employeesStore.employees,
    daysByDate: displayedMonthKey.value
      ? calendarStore.getMonthDays(displayedMonthKey.value)
      : {}
  })
))
const selectableEmployeeOptions = computed(() => [
  {
    value: '',
    label: 'Wybierz pracownika',
    searchTerms: ['wybierz pracownika']
  },
  ...buildEmployeeSelectOptions(selectableEmployees.value)
])
const publishedMonthKeys = computed(() => (
  calendarStore.calendarIndex.publishedMonthKeys || []
))
const hasNoPublishedSchedules = computed(() => (
  publishedMonthKeys.value.length === 0
))
const previousMonthKey = computed(() => getAdjacentPublishedMonth({
  currentMonthKey: displayedMonthKey.value,
  publishedMonthKeys: publishedMonthKeys.value,
  offset: -1
}))
const nextMonthKey = computed(() => getAdjacentPublishedMonth({
  currentMonthKey: displayedMonthKey.value,
  publishedMonthKeys: publishedMonthKeys.value,
  offset: 1
}))
const displayedMonthLabel = computed(() => {
  if (!displayedMonthKey.value) return ''

  const [year, month] = displayedMonthKey.value
    .split('-')
    .map(Number)
  const date = new Date(year, month - 1, 1)
  const label = new Intl.DateTimeFormat('pl-PL', {
    month: 'long',
    year: 'numeric'
  }).format(date)

  return label.charAt(0).toUpperCase() + label.slice(1)
})
const authorizedEmployeeId = computed(() => (
  resolvePublishedCalendarEmployeeId({
    access: access.value,
    requestedEmployeeId: selectedEmployeeId.value
  })
))
const calendarDays = computed(() => {
  if (!displayedMonthKey.value) return []

  const grid = buildPublishedMonthGrid({
    monthKey: displayedMonthKey.value,
    todayDateKey
  })
  const monthDays = calendarStore.getMonthDays(
    displayedMonthKey.value
  )

  return grid.map(day => {
    const publicDay = day.isCurrentMonth
      ? monthDays[day.dateKey] || null
      : null
    const employeeShifts = publicDay && authorizedEmployeeId.value
      ? calendarStore.getAuthorizedEmployeeShifts({
          dateKey: day.dateKey,
          requestedEmployeeId: selectedEmployeeId.value
        })
      : []
    const presentation = buildPublishedCalendarDayPresentation({
      dateKey: day.dateKey,
      day: publicDay
        ? { ...publicDay, shifts: employeeShifts }
        : null,
      employeeId: authorizedEmployeeId.value
    })

    return {
      ...day,
      publicDay,
      ...presentation
    }
  })
})
const selectedPublicDay = computed(() => {
  if (!selectedDateKey.value) return null
  const monthKey = selectedDateKey.value.slice(0, 7)
  return calendarStore.getMonthDays(monthKey)[selectedDateKey.value] || null
})
const selectedEmployeeShifts = computed(() => (
  buildPublishedEmployeeDayDetails({
    day: selectedPublicDay.value,
    employeeId: authorizedEmployeeId.value
  })
))
const selectedDayRoster = computed(() => buildPublishedDayRoster({
  day: selectedPublicDay.value
}))
const selectedDateLabel = computed(() => (
  formatPublishedDayDate(selectedDateKey.value)
))
const selectedEmployeeName = computed(() => {
  const employeeId = authorizedEmployeeId.value
  if (!employeeId) return 'Wybrany pracownik'
  if (employeeId === access.value.ownEmployeeId) return ownEmployeeName.value
  return selectableEmployees.value.find(
    employee => employee.id === employeeId
  )?.displayName || 'Wybrany pracownik'
})
const selectedAvailabilityDetails = computed(() => (
  buildPublishedAvailabilityDetails(selectedAvailability.value)
))

const getPublishedShiftCardStyle = card => ({
  '--shift-card-background': card.backgroundColor,
  '--shift-card-color': card.textColor,
  '--shift-card-layer': card.layerIndex,
  '--shift-card-z-index': card.zIndex
})

const loadSelectedAvailability = async () => {
  const generation = ++availabilityRequestGeneration
  selectedAvailability.value = null
  availabilityError.value = ''
  isAvailabilityLoading.value = true

  try {
    const availability = await calendarStore
      .fetchAuthorizedEmployeeAvailability({
        dateKey: selectedDateKey.value,
        requestedEmployeeId: selectedEmployeeId.value
      })
    if (generation !== availabilityRequestGeneration) return
    selectedAvailability.value = availability
  } catch (error) {
    if (generation !== availabilityRequestGeneration) return
    console.error('Błąd pobierania dyspozycji dnia:', error)
    availabilityError.value = 'Nie udało się pobrać dyspozycji.'
  } finally {
    if (generation === availabilityRequestGeneration) {
      isAvailabilityLoading.value = false
    }
  }
}

const selectPublishedDay = async day => {
  if (!day?.isInteractive) return
  dayDetailsTrigger = document.activeElement
  selectedDateKey.value = day.dateKey
  dayDetailsMode.value = 'employee'
  await nextTick()
  dayDetailsDialog.value?.focus()
  await loadSelectedAvailability()
}

const closeDayDetails = () => {
  availabilityRequestGeneration += 1
  selectedDateKey.value = ''
  selectedAvailability.value = null
  availabilityError.value = ''
  isAvailabilityLoading.value = false
  dayDetailsMode.value = 'employee'
  const trigger = dayDetailsTrigger
  dayDetailsTrigger = null
  nextTick(() => trigger?.focus?.())
}

const handleDayDetailsKeydown = event => {
  if (event.key === 'Escape' && selectedDateKey.value) {
    closeDayDetails()
  }
}

const getEmployeeName = employee => (
  getEmployeeFullName(employee) ||
  String(employee?.displayName || '').trim()
)

const getLoadErrorMessage = error => {
  if (
    error?.code ===
    PUBLISHED_CALENDAR_ERROR_CODES.INCONSISTENT_DATA
  ) {
    return 'Nie udało się pobrać pełnych danych opublikowanego grafiku. Odśwież widok lub skontaktuj się z managerem.'
  }

  return 'Nie udało się pobrać opublikowanego grafiku. Spróbuj ponownie.'
}

const reportLiveCalendarError = error => {
  console.error('Błąd nasłuchiwania opublikowanego kalendarza:', error)
  console.error('Szczegóły danych publicznych:', error?.cause || error)
  loadError.value = getLoadErrorMessage(error)
}

const loadDisplayedMonth = async () => {
  if (!publishedMonthKeys.value.includes(displayedMonthKey.value)) return
  await calendarStore.listenMonth(displayedMonthKey.value, {
    onError: reportLiveCalendarError
  })
}

const getNotificationMonth = index => {
  if (!requestedScheduleId.value) return ''
  const header = index.headersById?.[requestedScheduleId.value]
  return String(header?.dateFrom || '').slice(0, 7)
}

const applyNotificationTarget = index => {
  if (!requestedScheduleId.value) return false
  const monthKey = getNotificationMonth(index)
  if (!monthKey || !index.publishedMonthKeys.includes(monthKey)) {
    loadError.value = 'Grafik wskazany w powiadomieniu nie jest już dostępny.'
    return false
  }
  displayedMonthKey.value = monthKey
  loadError.value = ''
  return true
}

const handleLiveHeadersUpdate = async index => {
  const currentDisplayedMonth = displayedMonthKey.value
  if (!applyNotificationTarget(index)) {
    if (requestedScheduleId.value) return
    displayedMonthKey.value = index.publishedMonthKeys.includes(
      currentDisplayedMonth
    )
      ? currentDisplayedMonth
      : chooseInitialPublishedMonth({
          currentMonthKey,
          publishedMonthKeys: index.publishedMonthKeys
        })
  }

  try {
    await loadDisplayedMonth()
  } catch (error) {
    reportLiveCalendarError(error)
  }
}

const refreshCalendar = async () => {
  if (isLoading.value || !access.value.canAccess) return

  isLoading.value = true
  loadError.value = ''
  calendarStore.stopLiveListeners()

  try {
    const index = await calendarStore.listenHeaders({
      onUpdate: handleLiveHeadersUpdate,
      onError: reportLiveCalendarError
    })
    const currentDisplayedMonth = displayedMonthKey.value

    if (!applyNotificationTarget(index)) {
      if (requestedScheduleId.value) return
      displayedMonthKey.value = index.publishedMonthKeys.includes(
        currentDisplayedMonth
      )
        ? currentDisplayedMonth
        : chooseInitialPublishedMonth({
            currentMonthKey,
            publishedMonthKeys: index.publishedMonthKeys
          })
    }

    await loadDisplayedMonth()
  } catch (error) {
    console.error('Błąd odczytu opublikowanego kalendarza:', error)
    console.error('Szczegóły danych publicznych:', error?.cause || error)
    loadError.value = getLoadErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

const changeMonth = async monthKey => {
  if (!monthKey || isLoading.value) return

  displayedMonthKey.value = monthKey
  isLoading.value = true
  loadError.value = ''

  try {
    await loadDisplayedMonth()
  } catch (error) {
    console.error('Błąd odczytu miesiąca opublikowanego grafiku:', error)
    console.error('Szczegóły danych publicznych:', error?.cause || error)
    loadError.value = getLoadErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

onMounted(async () => {
  document.addEventListener('keydown', handleDayDetailsKeydown)
  if (!access.value.canAccess) {
    router.replace('/grafik')
    return
  }

  if (sessionEmployeeError.value) return

  selectedEmployeeId.value = access.value.defaultEmployeeId || ''

  if (access.value.canSelectEmployee) {
    await employeesStore.fetchEmployees()
  }

  await refreshCalendar()
})

watch(selectedEmployeeId, () => {
  if (selectedDateKey.value) closeDayDetails()
})

onUnmounted(() => {
  document.removeEventListener('keydown', handleDayDetailsKeydown)
  availabilityRequestGeneration += 1
  calendarStore.stopLiveListeners()
})
</script>

<style scoped>
.published-calendar-screen {
  overflow: hidden;
}

.published-calendar-screen > .zamawiarka-menu-topbar {
  margin-bottom: 8px;
  padding-bottom: 8px;
}

.published-calendar-scroll {
  display: flex;
  min-height: 0;
  padding-top: 0;
  padding-bottom: max(4px, env(safe-area-inset-bottom));
  flex-direction: column;
  overflow-y: hidden;
}

.published-calendar-card {
  width: 100%;
  max-width: 920px;
  margin-right: auto;
  margin-left: auto;
  box-sizing: border-box;
  border: 1px solid #e2e8f0;
  border-radius: 22px;
  background: #ffffff;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.07);
}

.employee-control,
.employee-selector,
.employee-readonly {
  width: 100%;
  max-width: 920px;
  margin-right: auto;
  margin-left: auto;
  box-sizing: border-box;
}

.employee-control {
  flex: 0 0 auto;
  margin-bottom: 8px;
}

.employee-selector {
  display: block;
}

.employee-readonly {
  width: 100%;
  height: 44px;
  min-height: 44px;
  padding: 0 14px;
  box-sizing: border-box;
  border: 1px solid #bfdbfe;
  border-radius: 13px;
  color: #1e3a8a;
  background: #eff6ff;
  font-size: 16px;
  font-weight: 750;
}

.employee-selector :deep(.employee-search-select-control),
.employee-selector :deep(.employee-search-select-input),
.employee-selector :deep(.employee-search-select-toggle) {
  height: 44px;
  min-height: 44px;
}

.employee-readonly {
  display: flex;
  align-items: center;
}

.calendar-panel {
  display: flex;
  min-height: 0;
  padding: 5px 6px 7px;
  flex: 1 1 auto;
  flex-direction: column;
  overflow: hidden;
}

.month-navigation {
  display: grid;
  min-height: 44px;
  grid-template-columns: 40px minmax(0, 1fr) 40px;
  align-items: center;
  gap: 8px;
  margin-bottom: 2px;
}

.month-navigation button {
  width: 40px;
  height: 40px;
  padding: 0;
  border: 1px solid #cbd5e1;
  border-radius: 50%;
  color: #1d4ed8;
  background: #f8fafc;
  font-size: 26px;
  line-height: 1;
}

.month-navigation button:disabled {
  color: #cbd5e1;
  background: #f8fafc;
  opacity: 0.65;
}

.month-navigation strong {
  min-width: 0;
  color: #111827;
  font-size: 18px;
  text-align: center;
}

.calendar-weekdays,
.calendar-grid {
  display: grid;
  width: 100%;
  grid-template-columns: repeat(7, minmax(0, 1fr));
}

.calendar-grid {
  min-height: 0;
  grid-template-rows: repeat(6, minmax(72px, 1fr));
  flex: 1 1 auto;
}

.calendar-weekdays span {
  min-width: 0;
  padding: 3px 0 5px;
  color: #64748b;
  font-size: 10px;
  font-weight: 900;
  text-align: center;
}

.calendar-day {
  position: relative;
  min-width: 0;
  min-height: 72px;
  padding: 3px;
  box-sizing: border-box;
  color: #1f2937;
  background: #ffffff;
}

.calendar-day:nth-child(7n + 2),
.calendar-day:nth-child(7n + 3),
.calendar-day:nth-child(7n + 4),
.calendar-day:nth-child(7n + 5),
.calendar-day:nth-child(7n + 6),
.calendar-day:nth-child(7n + 7) {
  border-left: 1px solid #e5e7eb;
}

.calendar-day:nth-child(n + 8) {
  border-top: 1px solid #e5e7eb;
}

.calendar-day.inactive {
  color: #94a3b8;
  background: #f1f5f9;
}

.calendar-day.outside {
  color: #d1d5db;
  background: #fcfcfd;
}

.calendar-day.published {
  background: #ffffff;
  cursor: pointer;
}

.calendar-day.published:focus-visible {
  z-index: 2;
  outline: 2px solid #60a5fa;
  outline-offset: -2px;
}

.calendar-day.published.selected {
  background: #f8fbff;
}

.calendar-day.published.closed {
  background: #fff1f2;
  box-shadow: inset 0 0 0 1px #fecaca;
}

.calendar-day.outside.published.closed {
  background: #fffafa;
  box-shadow: inset 0 0 0 1px #fee2e2;
}

.calendar-day.outside.published.closed .published-closed-label {
  color: #b45353;
}

.published-closed-label {
  display: block;
  margin: 5px 3px 0;
  color: #991b1b;
  font-size: clamp(7px, 1.9vw, 10px);
  font-weight: 900;
  line-height: 1.1;
  text-align: center;
}

.day-number {
  position: relative;
  z-index: 20;
  display: inline-flex;
  width: 26px;
  height: 26px;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  font-size: 13px;
  font-weight: 800;
}

.calendar-day.published .day-number {
  background: #ffffff;
}

.day-number.today,
.calendar-day.published .day-number.today {
  color: #1d4ed8;
  background: #dbeafe;
  box-shadow: inset 0 0 0 1px #93c5fd;
}

.shift-card-stack {
  --extra-symbol-overhang: 3px;
  position: absolute;
  top: 27px;
  right: 0;
  bottom: 3px;
  left: 3px;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  pointer-events: none;
}

.published-shift-card {
  position: absolute;
  z-index: var(--shift-card-z-index);
  top: calc(var(--extra-symbol-overhang) + (var(--shift-card-layer) * 4px));
  right: calc(var(--extra-symbol-overhang) + (var(--shift-card-layer) * 1px));
  left: calc(var(--shift-card-layer) * 1px);
  display: flex;
  height: 30px;
  min-width: 0;
  padding: 3px 4px;
  box-sizing: border-box;
  border: 1px solid #111827;
  border-radius: 6px;
  color: var(--shift-card-color);
  background: var(--shift-card-background);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.14);
  flex-direction: column;
  overflow: visible;
  font-weight: 800;
  line-height: 1.05;
  white-space: nowrap;
}

.published-shift-card.has-overflow {
  padding-right: 4px;
}

.published-shift-card.has-overflow .shift-card-position {
  padding-right: 14px;
}

.shift-card-time,
.shift-card-position,
.shift-card-position span {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: clip;
  white-space: nowrap;
}

.shift-card-time {
  font-size: clamp(5.5px, 1.8vw, 8px);
  letter-spacing: -.025em;
}

.shift-card-position {
  display: flex;
  align-items: center;
  margin-top: 1px;
  font-size: 8px;
}

.shift-card-position .position-label {
  display: none;
  flex: 1 1 auto;
}

.shift-card-position .compact-position-label {
  display: block;
}

.extra-symbol {
  position: absolute;
  z-index: 2;
  top: calc(0px - var(--extra-symbol-overhang));
  right: calc(0px - var(--extra-symbol-overhang));
  display: inline-flex;
  width: 11px;
  height: 11px;
  padding: 0;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  color: #ffffff;
  background: #4c1d95;
  font-size: 8px;
  font-weight: 950;
  line-height: 1;
}

.hidden-shifts-count {
  position: absolute;
  z-index: 10;
  bottom: 1px;
  right: 1px;
  display: inline-flex;
  min-width: 14px;
  height: 13px;
  padding: 0 2px;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  border: 1px solid #c4b5fd;
  border-radius: 7px;
  color: #4c1d95;
  background: #ffffff;
  box-shadow: 0 1px 2px rgba(76, 29, 149, 0.16);
  font-size: 7px;
  font-weight: 950;
  line-height: 1;
}

.calendar-state {
  margin-top: 0;
  padding: 26px 18px;
  color: #64748b;
  text-align: center;
}

.calendar-state.error {
  display: grid;
  justify-items: center;
  gap: 14px;
  color: #b91c1c;
  background: #fff7f7;
}

.calendar-state button {
  min-height: 42px;
  padding: 0 15px;
  border: 0;
  border-radius: 12px;
  color: #ffffff;
  background: #2563eb;
  font-weight: 800;
}

.calendar-message {
  margin: 2px 0 6px;
  padding: 7px 10px;
  border-radius: 12px;
  color: #475569;
  background: #f1f5f9;
  font-size: 13px;
  line-height: 1.4;
  text-align: center;
}

.calendar-message.error {
  margin-top: 6px;
  color: #b91c1c;
  background: #fee2e2;
}

.day-details-overlay {
  position: fixed;
  z-index: 4000;
  inset: 0;
  display: grid;
  padding: max(16px, env(safe-area-inset-top)) 16px
    max(16px, env(safe-area-inset-bottom));
  place-items: center;
  box-sizing: border-box;
  background: rgba(15, 23, 42, .48);
}

.day-details-dialog {
  display: flex;
  width: min(100%, 540px);
  max-height: min(760px, calc(100dvh - 32px));
  box-sizing: border-box;
  border: 1px solid #dbeafe;
  border-radius: 22px;
  flex-direction: column;
  overflow: hidden;
  background: #ffffff;
  box-shadow: 0 24px 70px rgba(15, 23, 42, .3);
}

.day-details-dialog:focus {
  outline: none;
}

.day-details-header {
  position: sticky;
  z-index: 2;
  top: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  flex: 0 0 auto;
  padding: 18px 18px 14px;
  border-bottom: 1px solid #e2e8f0;
  background: #f8fbff;
}

.day-details-header-copy {
  min-width: 0;
  flex: 1 1 auto;
}

.day-details-header-back {
  width: 42px;
  height: 42px;
  flex: 0 0 42px;
  font-size: 21px;
}

.day-details-header h3,
.day-details-header p,
.day-details-content h4,
.day-details-content p {
  margin: 0;
}

.day-details-header h3 {
  color: #111827;
  font-size: 20px;
  line-height: 1.25;
}

.day-details-eyebrow {
  margin-bottom: 4px !important;
  color: #2563eb;
  font-size: 11px;
  font-weight: 900;
  letter-spacing: .08em;
  text-transform: uppercase;
}

.day-details-close {
  display: grid;
  width: 42px;
  height: 42px;
  flex: 0 0 42px;
  padding: 0;
  place-items: center;
  border: 1px solid #fecaca;
  border-radius: 50%;
  color: #dc2626;
  background: #fff1f2;
  font-size: 27px;
  line-height: 1;
}

.day-details-content {
  display: grid;
  gap: 14px;
  padding: 17px 18px 20px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.day-details-content > h4 {
  color: #111827;
  font-size: 18px;
}

.day-details-shifts,
.day-roster-list {
  display: grid;
  gap: 9px;
}

.day-details-shift,
.day-roster-person {
  display: grid;
  gap: 4px;
  padding: 12px 13px;
  border: 1px solid #dbeafe;
  border-radius: 13px;
  background: #f8fbff;
}

.day-details-shift strong,
.day-roster-person > strong {
  color: #111827;
  font-size: 15px;
}

.day-details-shift span,
.day-roster-shift span:last-child {
  color: #334155;
  font-weight: 750;
}

.day-details-shift small {
  color: #5b21b6;
  font-weight: 800;
}

.day-details-empty {
  padding: 16px;
  border-radius: 13px;
  color: #64748b;
  background: #f1f5f9;
  text-align: center;
}

.day-details-availability {
  --availability-border: #86efac;
  --availability-background: #dcfce7;
  --availability-text: #15803d;
  display: grid;
  gap: 5px;
  padding: 13px;
  border: 1px solid var(--availability-border);
  border-radius: 13px;
  color: var(--availability-text);
  background: var(--availability-background);
}

.day-details-availability h4,
.day-details-availability strong {
  color: inherit;
}

.day-details-availability.availability-full {
  --availability-border: #86efac;
  --availability-background: #dcfce7;
  --availability-text: #15803d;
}

.day-details-availability.availability-partial {
  --availability-border: #93c5fd;
  --availability-background: #dbeafe;
  --availability-text: #2563eb;
}

.day-details-availability.availability-preferred-off {
  --availability-border: #fde047;
  --availability-background: #fef3c7;
  --availability-text: #a16207;
}

.day-details-availability.availability-unavailable {
  --availability-border: #fca5a5;
  --availability-background: #fee2e2;
  --availability-text: #dc2626;
}

.day-details-availability .error {
  color: #b91c1c;
}

.day-details-primary {
  min-height: 46px;
  padding: 0 15px;
  border-radius: 12px;
  font-weight: 850;
}

.day-details-primary {
  border: 0;
  color: #ffffff;
  background: #2563eb;
}

.day-roster-shift {
  display: grid;
  grid-template-columns: minmax(90px, auto) minmax(0, 1fr);
  gap: 9px;
  color: #475569;
  font-size: 13px;
}

.day-roster-shift span:first-child {
  font-variant-numeric: tabular-nums;
  font-weight: 850;
}

@media (max-width: 520px) {
  .day-details-overlay {
    padding-right: 10px;
    padding-left: 10px;
  }

  .day-details-dialog {
    max-height: calc(100dvh - max(20px, env(safe-area-inset-top)) -
      max(20px, env(safe-area-inset-bottom)));
    border-radius: 18px;
  }

  .day-details-header,
  .day-details-content {
    padding-right: 14px;
    padding-left: 14px;
  }
}

@media (min-width: 521px) and (max-width: 759px) {
  .shift-card-position .compact-position-label {
    display: none;
  }

  .shift-card-position .medium-position-label {
    display: block;
  }
}

@media (max-width: 420px) {
  .calendar-panel {
    border-radius: 17px;
    padding-right: 4px;
    padding-left: 4px;
  }

  .calendar-day {
    padding: 3px 2px;
  }

  .day-number {
    width: 24px;
    height: 24px;
    font-size: 12px;
  }

  .shift-card-stack {
    --extra-symbol-overhang: 2px;
    top: 25px;
    right: 0;
    bottom: 2px;
    left: 2px;
  }

}

@media (min-width: 760px) {
  .published-calendar-scroll {
    align-items: center;
  }

  .employee-control {
    margin-bottom: 10px;
  }

  .calendar-panel {
    width: 100%;
    max-height: 720px;
    padding: 10px 14px 14px;
    flex: 0 1 720px;
  }

  .calendar-grid {
    grid-template-rows: repeat(6, minmax(94px, 1fr));
  }

  .calendar-day {
    min-height: 94px;
    padding: 6px 8px;
  }

  .day-number {
    font-size: 14px;
  }

  .shift-card-stack {
    top: 31px;
    right: 4px;
    bottom: 5px;
    left: 7px;
  }

  .published-shift-card {
    top: calc(var(--extra-symbol-overhang) + (var(--shift-card-layer) * 5px));
    height: 37px;
    padding: 4px 7px;
    border-radius: 8px;
  }

  .shift-card-time,
  .shift-card-position {
    font-size: 10px;
  }

  .shift-card-time {
    letter-spacing: 0;
  }

  .extra-symbol {
    width: 12px;
    height: 12px;
    font-size: 9px;
  }

  .shift-card-position .compact-position-label,
  .shift-card-position .medium-position-label {
    display: none;
  }

  .shift-card-position .desktop-position-label {
    display: block;
  }
}

@media (max-width: 759px) and (max-height: 620px) {
  .published-calendar-scroll {
    overflow-y: auto;
  }

  .calendar-panel {
    min-height: 520px;
    flex: 0 0 520px;
  }
}
</style>
