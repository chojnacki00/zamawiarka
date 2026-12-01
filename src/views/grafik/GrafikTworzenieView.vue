<template>
  <main class="screen-with-topbar">
    <div class="zamawiarka-menu-topbar">
      <button
        class="zamawiarka-menu-back"
        type="button"
        title="Wróć"
        @click="router.push({ name: 'GrafikiLista' })"
      >
        ←
      </button>

      <h2 class="zamawiarka-menu-title">
        TWORZENIE GRAFIKU
      </h2>
    </div>

    <div class="scroll-area schedule-create-scroll">
      <section class="schedule-create-card">
        <div class="schedule-create-step">
          KROK 1
        </div>

        <h3 class="schedule-create-heading">
          Wybierz zakres grafiku
        </h3>

        <p class="schedule-create-description">
          Wybierz daty, aby sprawdzić, czy każdy dzień zakresu ma przypisany
          model zapotrzebowania oraz czy wprowadzanie dyspozycji dla wybranego
          zakresu zostało wstrzymane.
        </p>

        <div class="schedule-create-date-grid">
          <div class="supplier-form-group">
            <label
              class="supplier-form-label notranslate"
              translate="no"
            >
              Data od
            </label>

            <button
              class="availability-period-date-button"
              type="button"
              :disabled="isAnalyzing"
              @click="openDatePicker('from')"
            >
              <span :class="{ 'schedule-date-placeholder': !dateFrom }">
                {{ formatDate(dateFrom, 'Wybierz datę od') }}
              </span>
              <span class="availability-period-date-button-icon">📅</span>
            </button>
          </div>

          <div class="supplier-form-group">
            <label
              class="supplier-form-label notranslate"
              translate="no"
            >
              Data do
            </label>

            <button
              class="availability-period-date-button"
              type="button"
              :disabled="isAnalyzing"
              @click="openDatePicker('to')"
            >
              <span :class="{ 'schedule-date-placeholder': !dateTo }">
                {{ formatDate(dateTo, 'Wybierz datę do') }}
              </span>
              <span class="availability-period-date-button-icon">📅</span>
            </button>
          </div>
        </div>

        <div class="schedule-closed-days-field">
          <button
            class="schedule-closed-days-button"
            type="button"
            :disabled="isAnalyzing || !scheduleDateKeys.length"
            @click="openClosedDatesPicker"
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <rect x="3" y="5" width="18" height="16" rx="2" />
              <path d="M16 3v4M8 3v4M3 10h18" />
            </svg>
            <span>Lokal nieczynny</span>
          </button>
          <p class="schedule-closed-days-summary" aria-live="polite">
            {{ closedDatesSummary }}
          </p>
        </div>

        <button
          class="schedule-create-primary-button"
          type="button"
          :disabled="isAnalyzing || !hasValidScheduleRange"
          @click="analyzeRange"
        >
          {{ isAnalyzing ? 'Sprawdzanie...' : 'Sprawdź zakres' }}
        </button>

        <div
          v-if="analysisError"
          class="schedule-create-error"
        >
          {{ analysisError }}
        </div>
      </section>

      <section
        v-if="analysisResult"
        class="schedule-create-results"
      >
        <div
          class="schedule-create-status"
          :class="analysisResult.ready ? 'ready' : 'blocked'"
        >
          <div class="schedule-create-status-icon">
            {{ analysisResult.ready ? '✓' : '!' }}
          </div>

          <div>
            <strong>
              {{
                analysisResult.ready
                  ? 'Zakres jest gotowy'
                  : 'Generator nie może być uruchomiony'
              }}
            </strong>

            <span>
              Sprawdzono {{ formatDaysCount(analysisResult.daysCount) }}.
              {{
                analysisResult.ready
                  ? 'Można przejść do generowania obsady.'
                  : 'Uzupełnij wybrany zakres. Zawiera dni, które nie mają przypisanego modelu zapotrzebowania.'
              }}
            </span>
          </div>
        </div>

        <div
          v-if="analysisResult.modelGroups.length > 1"
          class="schedule-create-notice"
        >
          <strong>
            Zakres zawiera {{ analysisResult.modelGroups.length }} modele
            zapotrzebowania.
          </strong>

          <span>
            Generator zastosuje model przypisany do konkretnego dnia.
            Podział znajduje się poniżej.
          </span>
        </div>

        <div
          v-if="analysisResult.missingDates.length > 0"
          class="schedule-create-problem-card"
        >
          <div class="schedule-create-result-title">
            Dni bez przypisanego modelu
          </div>

          <div class="schedule-create-result-dates">
            {{ formatDateRanges(analysisResult.missingDates) }}
          </div>

          <div class="schedule-create-result-help">
            Przypisz model zapotrzebowania poprzez otwarcie okresu
            dyspozycji dla wskazanych dni.
          </div>
        </div>

        <div
          v-if="analysisResult.unknownModelGroups.length > 0"
          class="schedule-create-problem-card"
        >
          <div class="schedule-create-result-title">
            Przypisano nieistniejący model
          </div>

          <div
            v-for="group in analysisResult.unknownModelGroups"
            :key="group.modelId"
            class="schedule-create-unknown-model"
          >
            <strong>ID: {{ group.modelId }}</strong>
            <span>{{ formatDateRanges(group.dates) }}</span>
          </div>

          <div class="schedule-create-result-help">
            Model mógł zostać usunięty. Przed generowaniem przypisz tym
            dniom istniejący model zapotrzebowania.
          </div>
        </div>

        <div
          v-if="analysisResult.modelGroups.length > 0"
          class="schedule-create-models-card"
        >
          <div class="schedule-create-result-title">
            Modele używane w wybranym zakresie
          </div>

          <div class="schedule-create-model-list">
            <div
              v-for="group in analysisResult.modelGroups"
              :key="group.modelId"
              class="schedule-create-model-row"
            >
              <div class="schedule-create-model-name">
                {{ group.modelName }}
              </div>

              <div class="schedule-create-model-dates">
                {{ formatDateRanges(group.dates) }}
              </div>
            </div>
          </div>
        </div>

        <div
          v-if="analysisResult.ready"
          class="schedule-create-next-step"
        >
          <strong>Kontrola modeli zakończona.</strong>
          <span>
            Teraz można pobrać dyspozycje, kompetencje i wymagane
            wakaty dla wybranego zakresu.
          </span>

          <button
            class="schedule-create-input-button"
            type="button"
            :disabled="isPreparingInput"
            @click="prepareGeneratorInput"
          >
            {{
              isPreparingInput
                ? 'Przygotowywanie...'
                : 'Przygotuj dane generatora'
            }}
          </button>

          <div
            v-if="generatorInputError"
            class="schedule-create-error"
          >
            {{ generatorInputError }}
          </div>
        </div>
      </section>

      <section
        v-if="generatorInputResult"
        class="schedule-generator-input"
      >
        <div class="schedule-create-step">
          KROK 2
        </div>

        <h3 class="schedule-create-heading">
          Dane wejściowe generatora
        </h3>

        <p class="schedule-create-description">
          To jest kontrola możliwości obsady poszczególnych dni. Na tym
          etapie żaden pracownik nie jest jeszcze przypisywany i grafik nie
          jest zapisywany. Pełny grafik może nadal zawierać braki po
          uwzględnieniu limitów godzin, odpoczynków i pozostałych zasad.
        </p>

        <div class="schedule-generator-summary-grid">
          <div class="schedule-generator-summary-item">
            <strong>{{ generatorInputResult.daysCount }}</strong>
            <span>Dni</span>
          </div>

          <div class="schedule-generator-summary-item">
            <strong>{{ generatorInputResult.totalSlots }}</strong>
            <span>Wymagane zmiany</span>
          </div>

          <div class="schedule-generator-summary-item">
            <strong>{{ generatorInputResult.activeEmployeesCount }}</strong>
            <span>Aktywni pracownicy</span>
          </div>

          <div class="schedule-generator-summary-item">
            <strong>{{ generatorInputResult.availabilityEntriesCount }}</strong>
            <span>Zapisane dyspozycje</span>
          </div>
        </div>

        <div
          v-if="generatorInputResult.shortageCount > 0"
          class="schedule-generator-alert shortage"
        >
          <strong>
            Możliwy brak obsady: {{ generatorInputResult.shortageCount }}
            {{ formatShiftWord(generatorInputResult.shortageCount) }}.
          </strong>

          <span>
            Generator pozostawi te wakaty jako nieobsadzone i pokaże je
            managerowi do ręcznego rozstrzygnięcia.
          </span>
        </div>

        <div
          v-else-if="generatorInputResult.preferredOffNeededCount > 0"
          class="schedule-generator-alert preferred"
        >
          <strong>
            Pełna obsada wymaga użycia
            {{ generatorInputResult.preferredOffNeededCount }}
            {{ formatPreferredRequestWord(generatorInputResult.preferredOffNeededCount) }}.
          </strong>

          <span>
            Są to pracownicy z prośbą o wolne. Generator będzie traktował
            ich jako rozwiązanie awaryjne i wyraźnie oznaczy ostrzeżenie.
          </span>
        </div>

        <div
          v-else
          class="schedule-generator-alert complete"
        >
          <strong>Dane pozwalają na pełną obsadę zakresu.</strong>
          <span>
            Nie znaleziono braków wymagających użycia próśb o wolne.
          </span>
        </div>

        <div
          v-if="generatorInputResult.managerOverridesCount > 0"
          class="schedule-generator-manager-info"
        >
          W analizie uwzględniono
          {{ generatorInputResult.managerOverridesCount }}
          {{ formatManagerCorrectionWord(generatorInputResult.managerOverridesCount) }}
          managera jako wersje nadrzędne.
        </div>

        <button
          class="schedule-generator-days-toggle"
          type="button"
          :aria-expanded="showDayControlList"
          @click="toggleDayControlList"
        >
          <span>Kontrola poszczególnych dni</span>
          <span
            class="schedule-generator-toggle-arrow"
            :class="{ expanded: showDayControlList }"
            aria-hidden="true"
          >
            ›
          </span>
        </button>

        <div
          v-if="showDayControlList"
          class="schedule-generator-days-list"
        >
          <article
            v-for="day in generatorInputResult.daySummaries"
            :key="day.date"
            class="schedule-generator-day"
            :class="day.status"
          >
            <button
              class="schedule-generator-day-toggle"
              type="button"
              :aria-expanded="isDayDetailsExpanded(day.date)"
              @click="toggleDayDetails(day.date)"
            >
              <div class="schedule-generator-day-heading">
                <div>
                  <div class="schedule-generator-day-date">
                    {{ formatDateWithWeekday(day.date) }}
                  </div>

                  <div class="schedule-generator-day-model">
                    {{ day.modelName }}
                  </div>
                </div>

                <div
                  class="schedule-generator-day-status"
                  :class="day.status"
                >
                  {{ getDayInputStatusLabel(day) }}
                </div>
              </div>

              <span
                class="schedule-generator-toggle-arrow"
                :class="{ expanded: isDayDetailsExpanded(day.date) }"
                aria-hidden="true"
              >
                ›
              </span>
            </button>

            <div
              v-if="isDayDetailsExpanded(day.date)"
              class="schedule-generator-day-details"
            >
              <div class="schedule-generator-required-row">
                Wymagane wakaty: {{ day.slotsCount }}
              </div>

              <div class="schedule-generator-availability-row">
                <span>
                  Pełna dyspozycja: {{ day.hardMatchedCount }}
                </span>
                <span>
                  Prośba o wolne: {{ day.preferredOffNeededCount }}
                </span>
              </div>

              <div
                v-if="day.shiftGroups.length > 0"
                class="schedule-generator-shift-list"
              >
                <div
                  v-for="shift in day.shiftGroups"
                  :key="shift.id"
                  class="schedule-generator-shift-row"
                  :class="{ shortage: shift.shortageCount > 0 }"
                >
                  <div class="schedule-generator-shift-main">
                    <strong>{{ shift.positionName }}</strong>
                    <span>{{ shift.from }}–{{ shift.to }}</span>
                  </div>

                  <div class="schedule-generator-shift-result">
                    <span>Wakaty: {{ shift.slotsCount }}</span>
                    <strong v-if="shift.shortageCount > 0">
                      Brak obsady: {{ shift.shortageCount }}
                    </strong>
                    <strong v-else>Obsada możliwa</strong>
                  </div>
                </div>
              </div>

              <div
                v-else
                class="schedule-generator-empty-day"
              >
                Model nie przewiduje zapotrzebowania na ten dzień.
              </div>
            </div>
          </article>
        </div>

        <div class="schedule-draft-create-card">
          <div class="schedule-create-step">
            KROK 3
          </div>

          <h3 class="schedule-create-heading">
            Utwórz grafik
          </h3>

          <p class="schedule-create-description">
            Wszystkie wakaty pozostaną na razie nieobsadzone.
          </p>

          <div class="supplier-form-group">
            <label class="supplier-form-label" for="schedule-draft-name">
              Nazwa grafiku
            </label>

            <input
              id="schedule-draft-name"
              v-model.trim="draftName"
              class="supplier-form-input"
              type="text"
              maxlength="80"
              :disabled="scheduleDraftsStore.isCreating"
            >
          </div>

          <div
            v-if="draftCreateError"
            class="schedule-create-error schedule-draft-create-error"
          >
            {{ draftCreateError }}
          </div>

          <div class="floating-form-actions">
            <button
              class="schedule-create-primary-button schedule-draft-create-button floating-form-action save"
              type="button"
              aria-label="Utwórz grafik"
              title="Utwórz grafik"
              :disabled="
                scheduleDraftsStore.isCreating ||
                isValidatingCreation ||
                !draftName
              "
              @click="createSchedule"
            >
              {{
                scheduleDraftsStore.isCreating || isValidatingCreation
                  ? '…'
                  : '✓'
              }}
            </button>
          </div>
        </div>
      </section>
    </div>

    <div
      v-if="showDatePickerModal"
      class="app-dialog-overlay availability-period-calendar-overlay"
      @click.self="closeDatePicker"
    >
      <div class="app-dialog-card availability-period-calendar-dialog">
        <div class="availability-period-calendar-title">
          {{ datePickerTitle }}
        </div>

        <div class="availability-period-calendar-subtitle">
          Kliknij wybrany dzień
        </div>

        <div class="availability-period-calendar-header">
          <button
            class="availability-period-calendar-arrow"
            type="button"
            title="Poprzedni miesiąc"
            @click="changeCalendarMonth(-1)"
          >
            ‹
          </button>

          <div class="availability-period-calendar-month">
            {{ calendarMonthLabel }}
          </div>

          <button
            class="availability-period-calendar-arrow"
            type="button"
            title="Następny miesiąc"
            @click="changeCalendarMonth(1)"
          >
            ›
          </button>
        </div>

        <div class="availability-period-calendar-weekdays">
          <div
            v-for="weekDay in calendarWeekDays"
            :key="weekDay"
            class="availability-period-calendar-weekday"
          >
            {{ weekDay }}
          </div>
        </div>

        <div class="availability-period-calendar-grid">
          <button
            v-for="(day, index) in calendarDays"
            :key="day ? formatDateKey(day) : `empty-${index}`"
            class="availability-period-calendar-day"
            :class="{
              empty: !day,
              weekend: day && isWeekend(day),
              today: day && isToday(day),
              selected: day && isSelectedCalendarDay(day)
            }"
            type="button"
            @click="selectCalendarDate(day)"
          >
            {{ day ? day.getDate() : '' }}
          </button>
        </div>

        <div
          v-if="datePickerError"
          class="schedule-create-error schedule-create-calendar-error"
        >
          {{ datePickerError }}
        </div>

        <div class="app-dialog-actions availability-period-calendar-actions">
          <button
            class="app-dialog-button schedule-date-clear-button"
            type="button"
            :disabled="
              datePickerTarget === 'from'
                ? !dateFrom
                : !dateTo
            "
            @click="clearSelectedDate"
          >
            Wyczyść datę
          </button>

          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            @click="closeDatePicker"
          >
            Anuluj
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="showClosedDatesModal"
      class="app-dialog-overlay availability-period-calendar-overlay"
      @click.self="closeClosedDatesPicker"
    >
      <div class="app-dialog-card availability-period-calendar-dialog">
        <div class="availability-period-calendar-title">
          Lokal nieczynny
        </div>

        <div class="availability-period-calendar-subtitle">
          Zaznacz dni zamknięcia w zakresie grafiku
        </div>

        <div class="availability-period-calendar-header">
          <button
            class="availability-period-calendar-arrow"
            type="button"
            title="Poprzedni miesiąc"
            @click="changeCalendarMonth(-1)"
          >
            ‹
          </button>

          <div class="availability-period-calendar-month">
            {{ calendarMonthLabel }}
          </div>

          <button
            class="availability-period-calendar-arrow"
            type="button"
            title="Następny miesiąc"
            @click="changeCalendarMonth(1)"
          >
            ›
          </button>
        </div>

        <div class="availability-period-calendar-weekdays">
          <div
            v-for="weekDay in calendarWeekDays"
            :key="weekDay"
            class="availability-period-calendar-weekday"
          >
            {{ weekDay }}
          </div>
        </div>

        <div class="availability-period-calendar-grid">
          <button
            v-for="(day, index) in calendarDays"
            :key="day ? `closed-${formatDateKey(day)}` : `closed-empty-${index}`"
            class="availability-period-calendar-day schedule-closed-calendar-day"
            :class="{
              empty: !day,
              weekend: day && isWeekend(day),
              today: day && isToday(day),
              'closed-date-outside-range': day && !isDayInsideScheduleRange(day),
              'closed-date-selected': day && isClosedDateDraftSelected(day)
            }"
            type="button"
            :disabled="!day || !isDayInsideScheduleRange(day)"
            :aria-pressed="day ? isClosedDateDraftSelected(day) : undefined"
            @click="toggleClosedDateDraft(day)"
          >
            {{ day ? day.getDate() : '' }}
          </button>
        </div>

        <div class="schedule-closed-calendar-actions-secondary">
          <button
            type="button"
            :disabled="!closedDateKeysDraft.length"
            @click="clearClosedDateDraft"
          >
            Wyczyść wybór
          </button>
        </div>

        <div class="app-dialog-actions availability-period-calendar-actions">
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            @click="closeClosedDatesPicker"
          >
            Anuluj
          </button>

          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            @click="confirmClosedDates"
          >
            Zapisz
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="rangeProblemsDialog.visible"
      class="app-dialog-overlay"
      @click.self="closeRangeProblemsDialog"
    >
      <div class="app-dialog-card schedule-creation-validation-dialog schedule-range-problems-dialog">
        <div class="schedule-range-problems-header">
          <div class="app-dialog-icon schedule-creation-block-icon">!</div>

          <div class="app-dialog-title">
            Nie można użyć wybranego zakresu
          </div>

          <div class="app-dialog-message">
            Popraw poniższe problemy i sprawdź zakres ponownie.
          </div>
        </div>

        <div class="schedule-range-problem-sections">
          <section
            v-for="section in rangeProblemsDialog.sections"
            :key="section.key"
            class="schedule-range-problem-section"
          >
            <strong>{{ section.title }}</strong>

            <p
              v-if="section.description"
              class="schedule-range-problem-description"
            >
              {{ section.description }}
            </p>

            <ul>
              <li
                v-for="item in section.items"
                :key="item"
              >
                {{ item }}
              </li>
            </ul>

            <button
              v-if="section.action === 'availability-periods'"
              class="schedule-range-problem-link"
              type="button"
              @click="openAvailabilityPeriods"
            >
              {{ section.actionLabel }}
            </button>
          </section>
        </div>

        <div class="app-dialog-actions schedule-range-problems-actions">
          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            @click="closeRangeProblemsDialog"
          >
            OK
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="atomicConflictDialog.visible"
      class="app-dialog-overlay"
    >
      <div class="app-dialog-card schedule-creation-validation-dialog">
        <div class="app-dialog-icon schedule-creation-block-icon">!</div>

        <div class="app-dialog-title">
          Nie można utworzyć grafiku
        </div>

        <div class="app-dialog-message">
          W czasie tworzenia wybrany zakres został zajęty przez inny grafik.
          Sprawdź zakres ponownie.
        </div>

        <div
          v-if="atomicConflictDialog.dateKeys.length"
          class="schedule-atomic-conflict-dates"
        >
          <strong>Konfliktujące daty:</strong>
          <ul>
            <li
              v-for="dateKey in atomicConflictDialog.dateKeys"
              :key="dateKey"
            >
              {{ formatDate(dateKey) }}
            </li>
          </ul>
        </div>

        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            @click="closeAtomicConflictDialog"
          >
            OK
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="showContinuityWarningModal"
      class="app-dialog-overlay"
    >
      <div class="app-dialog-card schedule-creation-validation-dialog">
        <div class="app-dialog-icon schedule-continuity-warning-icon">!</div>

        <div class="app-dialog-title">Brak ciągłości danych</div>

        <div class="app-dialog-message">
          Nie znalazłem opublikowanych dni grafiku bezpośrednio przed datą
          początkową. Generator nie będzie mógł wiarygodnie uwzględnić
          wcześniejszych godzin, odpoczynku, kolejnych dni pracy ani rotacji
          weekendów. Nowy grafik zostanie obliczony jako początek nowej
          ciągłości danych.
        </div>

        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="scheduleDraftsStore.isCreating"
            @click="cancelContinuityWarning"
          >
            Anuluj
          </button>

          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            :disabled="scheduleDraftsStore.isCreating"
            @click="confirmContinuityWarning"
          >
            {{
              scheduleDraftsStore.isCreating
                ? 'Tworzenie...'
                : 'Utwórz mimo to'
            }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="showDraftCreatedModal"
      class="app-dialog-overlay"
    >
      <div class="app-dialog-card schedule-draft-created-dialog">
        <div class="app-dialog-icon">✓</div>

        <div class="app-dialog-title">
          Grafik został utworzony
        </div>

        <div class="app-dialog-message">
          Grafik zapamiętał aktualne ustawienia.
          Ich późniejsze zmiany w ustawieniach aplikacji nie wpłyną na zasady
          tego grafiku.
        </div>

        <div class="app-dialog-message">
          Grafik nie jest jeszcze dostępny dla pracowników.
        </div>

        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            @click="openCreatedDraft"
          >
            OK
          </button>
        </div>
      </div>
    </div>
  </main>
</template>

<script setup>
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  collection,
  getDocs,
  query,
  where
} from 'firebase/firestore'
import { db } from '../../firebase.js'
import { useAuthorizationStore } from '../../stores/authorizationStore.js'
import { useScheduleEmployeesStore as useEmployeesStore } from '../../stores/scheduleEmployeesStore.js'
import { useSchedulePositionsStore } from '../../stores/schedulePositionsStore.js'
import {
  SCHEDULE_CREATION_ERROR_CODES,
  useScheduleDraftsStore
} from '../../stores/scheduleDraftsStore.js'
import { getCompetencyStars } from '../../utils/employeeAssignments.js'
import {
  buildScheduleRangeProblems,
  isValidDateRange
} from '../../utils/scheduleCreationValidation.js'
import {
  getDemandModelFromDaySnapshot
} from '../../utils/schedulePeriodDemandLifecycle.js'
import {
  doesScheduleShiftOverlapClosedDate,
  formatScheduleClosedDatesSummary,
  normalizeScheduleClosedDateKeys
} from '../../utils/scheduleClosedDays.js'

const router = useRouter()
const authorizationStore = useAuthorizationStore()
const employeesStore = useEmployeesStore()
const positionsStore = useSchedulePositionsStore()
const scheduleDraftsStore = useScheduleDraftsStore()

const dateFrom = ref('')
const dateTo = ref('')
const closedDateKeys = ref([])
const closedDateKeysDraft = ref([])
const showClosedDatesModal = ref(false)
const isAnalyzing = ref(false)
const analysisError = ref('')
const analysisResult = ref(null)
const isPreparingInput = ref(false)
const generatorInputError = ref('')
const generatorInputResult = ref(null)
const showDayControlList = ref(false)
const expandedDayKeys = ref([])
const draftName = ref('')
const draftCreateError = ref('')
const createdDraftId = ref(null)
const showDraftCreatedModal = ref(false)
const isValidatingCreation = ref(false)
const showContinuityWarningModal = ref(false)
const rangeProblemsDialog = ref({
  visible: false,
  sections: []
})
const atomicConflictDialog = ref({
  visible: false,
  dateKeys: []
})

let analyzedDayDocumentsByDate = new Map()

const showDatePickerModal = ref(false)
const datePickerTarget = ref(null)
const datePickerError = ref('')

const calendarDisplayedMonth = ref(
  new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    1
  )
)

const calendarWeekDays = [
  'Pn',
  'Wt',
  'Śr',
  'Cz',
  'Pt',
  'Sb',
  'Nd'
]

const calendarMonthLabel = computed(() => {
  return new Intl.DateTimeFormat('pl-PL', {
    month: 'long',
    year: 'numeric'
  }).format(calendarDisplayedMonth.value)
})

const scheduleDateKeys = computed(() => (
  isValidDateRange(dateFrom.value, dateTo.value)
    ? getDateKeysInRange(dateFrom.value, dateTo.value)
    : []
))

const hasValidScheduleRange = computed(() => (
  isValidDateRange(dateFrom.value, dateTo.value)
))

const closedDatesSummary = computed(() => (
  hasValidScheduleRange.value
    ? formatScheduleClosedDatesSummary(closedDateKeys.value)
    : 'Najpierw wybierz zakres grafiku'
))

const isDayInsideScheduleRange = day => {
  if (!day || !scheduleDateKeys.value.length) return false
  const dateKey = formatDateKey(day)
  return dateKey >= dateFrom.value && dateKey <= dateTo.value
}

const isClosedDateDraftSelected = day => (
  Boolean(day) && closedDateKeysDraft.value.includes(formatDateKey(day))
)

const openClosedDatesPicker = () => {
  if (!hasValidScheduleRange.value) return
  closedDateKeysDraft.value = [...closedDateKeys.value]
  const firstSelectedDate = getDateFromKey(dateFrom.value)
  calendarDisplayedMonth.value = new Date(
    firstSelectedDate.getFullYear(),
    firstSelectedDate.getMonth(),
    1
  )
  showClosedDatesModal.value = true
}

const closeClosedDatesPicker = () => {
  showClosedDatesModal.value = false
  closedDateKeysDraft.value = []
}

const toggleClosedDateDraft = day => {
  if (!isDayInsideScheduleRange(day)) return
  const dateKey = formatDateKey(day)
  if (closedDateKeysDraft.value.includes(dateKey)) {
    closedDateKeysDraft.value = closedDateKeysDraft.value.filter(
      selectedDateKey => selectedDateKey !== dateKey
    )
    return
  }
  closedDateKeysDraft.value = [...closedDateKeysDraft.value, dateKey].sort()
}

const clearClosedDateDraft = () => {
  closedDateKeysDraft.value = []
}

const confirmClosedDates = () => {
  const nextDateKeys = normalizeScheduleClosedDateKeys({
    dateFrom: dateFrom.value,
    dateTo: dateTo.value,
    dateKeys: closedDateKeysDraft.value
  })
  const selectionChanged = JSON.stringify(nextDateKeys) !==
    JSON.stringify(closedDateKeys.value)
  closedDateKeys.value = nextDateKeys
  closeClosedDatesPicker()
  if (selectionChanged) invalidateAnalysis()
}

const pruneClosedDatesToScheduleRange = () => {
  const allowedDateKeys = new Set(scheduleDateKeys.value)
  closedDateKeys.value = closedDateKeys.value.filter(dateKey => (
    allowedDateKeys.has(dateKey)
  ))
}

const calendarDays = computed(() => {
  const year = calendarDisplayedMonth.value.getFullYear()
  const month = calendarDisplayedMonth.value.getMonth()
  const firstDayOfMonth = new Date(year, month, 1)
  const lastDayOfMonth = new Date(year, month + 1, 0)
  const firstWeekDay = (firstDayOfMonth.getDay() + 6) % 7
  const days = []

  for (let index = 0; index < firstWeekDay; index += 1) {
    days.push(null)
  }

  for (
    let day = 1;
    day <= lastDayOfMonth.getDate();
    day += 1
  ) {
    days.push(new Date(year, month, day))
  }

  return days
})

const datePickerTitle = computed(() => {
  return datePickerTarget.value === 'from'
    ? 'Wybierz datę początkową'
    : 'Wybierz datę końcową'
})

const getRestaurantId = () => {
  return Promise.resolve(authorizationStore.requireRestaurantId())
}

const analyzeRange = async () => {
  if (
    isAnalyzing.value ||
    !hasValidScheduleRange.value
  ) {
    return
  }

  analysisError.value = ''
  analysisResult.value = null
  generatorInputError.value = ''
  generatorInputResult.value = null
  showDayControlList.value = false
  expandedDayKeys.value = []
  analyzedDayDocumentsByDate = new Map()
  closeRangeProblemsDialog()
  closeAtomicConflictDialog()

  if (!isValidDateRange(dateFrom.value, dateTo.value)) {
    openRangeProblemsDialog(buildScheduleRangeProblems({
      dateRangeError:
        dateFrom.value > dateTo.value
          ? 'Data końcowa nie może być wcześniejsza od daty początkowej.'
          : 'Wybierz prawidłową datę początkową i końcową.'
    }))
    return
  }

  isAnalyzing.value = true

  try {
    const restaurantId = await getRestaurantId()

    if (!restaurantId) {
      throw new Error('Nie udało się rozpoznać restauracji.')
    }

    const daysQuery = query(
      collection(
        db,
        'users',
        restaurantId,
        'dyspozycje_dni'
      ),
      where('date', '>=', dateFrom.value),
      where('date', '<=', dateTo.value)
    )

    const [daysSnapshot, creationSafety] = await Promise.all([
      getDocs(daysQuery),
      scheduleDraftsStore.getCreationSafety({
        dateFrom: dateFrom.value,
        dateTo: dateTo.value,
        closedDateKeys: closedDateKeys.value
      })
    ])

    const dayDocumentsByDate = new Map(
      daysSnapshot.docs.map(documentSnapshot => {
        const data = documentSnapshot.data()

        return [
          data.date || documentSnapshot.id,
          {
            id: documentSnapshot.id,
            ...data
          }
        ]
      })
    )

    analyzedDayDocumentsByDate = dayDocumentsByDate

    const allDates = getDateKeysInRange(
      dateFrom.value,
      dateTo.value
    )

    const missingDates = []
    const datesByModelId = new Map()

    const closedDates = new Set(closedDateKeys.value)
    allDates.forEach(dateKey => {
      if (closedDates.has(dateKey)) return

      const dayDocument = dayDocumentsByDate.get(dateKey)
      const demandModel = getDemandModelFromDaySnapshot(dayDocument)
      const modelId = demandModel?.id || null

      if (!modelId) {
        missingDates.push(dateKey)
        return
      }

      if (!datesByModelId.has(modelId)) {
        datesByModelId.set(modelId, [])
      }

      datesByModelId.get(modelId).push(dateKey)
    })

    const modelGroups = []
    const unknownModelGroups = []

    datesByModelId.forEach((dates, modelId) => {
      const representativeDay = dates
        .map(dateKey => dayDocumentsByDate.get(dateKey))
        .find(Boolean)
      const model = getDemandModelFromDaySnapshot(representativeDay)

      if (!model) {
        unknownModelGroups.push({
          modelId,
          dates
        })
        return
      }

      modelGroups.push({
        modelId,
        modelName: model.name || 'Model bez nazwy',
        dates
      })
    })

    modelGroups.sort((first, second) => {
      return first.dates[0].localeCompare(second.dates[0])
    })

    unknownModelGroups.sort((first, second) => {
      return first.dates[0].localeCompare(second.dates[0])
    })

    const rangeProblems = creationSafety.rangeProblems

    if (rangeProblems.hasProblems) {
      analyzedDayDocumentsByDate = new Map()
      openRangeProblemsDialog(rangeProblems)
      return
    }

    analysisResult.value = {
      daysCount: allDates.length,
      missingDates: [],
      modelGroups,
      unknownModelGroups: [],
      ready: true
    }
  } catch (error) {
    console.error('Błąd sprawdzania zakresu grafiku:', error)

    analysisError.value =
      error?.message ||
      'Nie udało się sprawdzić danych dla wybranego zakresu.'
  } finally {
    isAnalyzing.value = false
  }
}

const demandDayKeys = [
  'sunday',
  'monday',
  'tuesday',
  'wednesday',
  'thursday',
  'friday',
  'saturday'
]

const getDemandDayKey = dateKey => {
  const date = getDateFromKey(dateKey)

  return date
    ? demandDayKeys[date.getDay()] || null
    : null
}

const getRequiredPeople = vacancy => {
  const requiredPeople = Math.trunc(
    Number(vacancy?.requiredPeople)
  )

  return Number.isFinite(requiredPeople) && requiredPeople >= 1
    ? requiredPeople
    : 1
}

const getTimeMinutes = timeValue => {
  if (!timeValue) {
    return null
  }

  const [hours, minutes] = timeValue.split(':').map(Number)

  if (
    !Number.isInteger(hours) ||
    !Number.isInteger(minutes)
  ) {
    return null
  }

  return hours * 60 + minutes
}

const getTimeRange = (timeFrom, timeTo) => {
  const start = getTimeMinutes(timeFrom)
  let end = getTimeMinutes(timeTo)

  if (start === null || end === null || start === end) {
    return null
  }

  if (end < start) {
    end += 24 * 60
  }

  return { start, end }
}

const getEffectiveAvailability = availabilityRecord => {
  if (availabilityRecord?.managerEntry) {
    return availabilityRecord.managerEntry
  }

  if (availabilityRecord?.employeeEntry) {
    return availabilityRecord.employeeEntry
  }

  if (availabilityRecord?.type) {
    return availabilityRecord
  }

  return null
}

const doesAvailabilityCoverDemand = (
  availability,
  demandFrom,
  demandTo
) => {
  const availabilityType = availability?.type || 'full'

  if (availabilityType === 'unavailable') {
    return false
  }

  if (
    availabilityType === 'full' ||
    availabilityType === 'preferred_off'
  ) {
    return true
  }

  if (availabilityType !== 'partial') {
    return true
  }

  const demandRange = getTimeRange(demandFrom, demandTo)
  const availabilityRange = getTimeRange(
    availability.timeFrom,
    availability.timeTo
  )

  if (!demandRange || !availabilityRange) {
    return false
  }

  return (
    availabilityRange.start <= demandRange.start &&
    availabilityRange.end >= demandRange.end
  )
}

const getPositionName = positionId => {
  const position = positionsStore.positions.find(
    item => item.id === positionId
  )

  return position?.nazwa || 'Nieznane stanowisko'
}

const buildDayInputSummary = ({
  dateKey,
  demandModel,
  availabilityByEmployee,
  activeEmployees,
  closedDateKeys = []
}) => {
  const dayKey = getDemandDayKey(dateKey)
  const vacancies = Array.isArray(demandModel.days?.[dayKey])
    ? demandModel.days[dayKey]
    : []
  const slots = []

  vacancies.forEach((vacancy, vacancyIndex) => {
    if (
      !vacancy?.positionId ||
      !vacancy?.from ||
      !vacancy?.to ||
      vacancy.from === vacancy.to
    ) {
      return
    }

    if (doesScheduleShiftOverlapClosedDate({
      date: dateKey,
      from: vacancy.from,
      to: vacancy.to,
      closedDateKeys
    })) return

    const requiredPeople = getRequiredPeople(vacancy)
    const shiftGroupId =
      `${dateKey}-${vacancy.id || `vacancy-${vacancyIndex}`}`

    for (
      let slotIndex = 0;
      slotIndex < requiredPeople;
      slotIndex += 1
    ) {
      slots.push({
        id:
          `${shiftGroupId}-slot-${slotIndex + 1}`,
        shiftGroupId,
        positionId: vacancy.positionId,
        positionName: getPositionName(vacancy.positionId),
        from: vacancy.from,
        to: vacancy.to,
        candidateIds: [],
        hardCandidateIds: []
      })
    }
  })

  slots.forEach(slot => {
    const candidates = activeEmployees
      .filter(employee => {
        const competency = getCompetencyStars(employee, slot.positionId)

        if (!Number.isFinite(competency) || competency < 1) {
          return false
        }

        const availabilityRecord =
          availabilityByEmployee[employee.id] || null
        const effectiveAvailability =
          getEffectiveAvailability(availabilityRecord)

        return doesAvailabilityCoverDemand(
          effectiveAvailability,
          slot.from,
          slot.to
        )
      })
      .map(employee => {
        const availabilityRecord =
          availabilityByEmployee[employee.id] || null
        const effectiveAvailability =
          getEffectiveAvailability(availabilityRecord)

        return {
          employeeId: employee.id,
          isPreferredOff:
            effectiveAvailability?.type === 'preferred_off',
          competency: getCompetencyStars(employee, slot.positionId),
          sortName:
            `${employee.nazwisko || ''} ${employee.imie || ''}`.trim()
        }
      })
      .sort((first, second) => {
        if (first.isPreferredOff !== second.isPreferredOff) {
          return first.isPreferredOff ? 1 : -1
        }

        if (first.competency !== second.competency) {
          return second.competency - first.competency
        }

        return first.sortName.localeCompare(second.sortName, 'pl')
      })

    slot.candidateIds = candidates.map(
      candidate => candidate.employeeId
    )
    slot.hardCandidateIds = candidates
      .filter(candidate => !candidate.isPreferredOff)
      .map(candidate => candidate.employeeId)
  })

  const orderedSlots = [...slots].sort((first, second) => {
    if (
      first.hardCandidateIds.length !==
      second.hardCandidateIds.length
    ) {
      return (
        first.hardCandidateIds.length -
        second.hardCandidateIds.length
      )
    }

    return first.candidateIds.length - second.candidateIds.length
  })

  const slotsById = new Map(
    slots.map(slot => [slot.id, slot])
  )
  const employeeToSlot = new Map()

  const tryAssignSlot = (
    slotId,
    allowPreferredOff,
    visitedEmployeeIds
  ) => {
    const slot = slotsById.get(slotId)

    if (!slot) {
      return false
    }

    const candidateIds = allowPreferredOff
      ? slot.candidateIds
      : slot.hardCandidateIds

    for (const employeeId of candidateIds) {
      if (visitedEmployeeIds.has(employeeId)) {
        continue
      }

      visitedEmployeeIds.add(employeeId)

      const previousSlotId = employeeToSlot.get(employeeId)

      if (
        !previousSlotId ||
        tryAssignSlot(
          previousSlotId,
          allowPreferredOff,
          visitedEmployeeIds
        )
      ) {
        employeeToSlot.set(employeeId, slotId)
        return true
      }
    }

    return false
  }

  orderedSlots.forEach(slot => {
    tryAssignSlot(slot.id, false, new Set())
  })

  const hardMatchedCount = new Set(
    employeeToSlot.values()
  ).size
  let assignedSlotIds = new Set(employeeToSlot.values())

  orderedSlots.forEach(slot => {
    if (assignedSlotIds.has(slot.id)) {
      return
    }

    tryAssignSlot(slot.id, true, new Set())
    assignedSlotIds = new Set(employeeToSlot.values())
  })

  const matchedCount = assignedSlotIds.size
  const shortageSlotIds = new Set(
    slots
      .filter(slot => !assignedSlotIds.has(slot.id))
      .map(slot => slot.id)
  )
  const shiftGroupsById = new Map()

  slots.forEach(slot => {
    if (!shiftGroupsById.has(slot.shiftGroupId)) {
      shiftGroupsById.set(slot.shiftGroupId, {
        id: slot.shiftGroupId,
        positionId: slot.positionId,
        positionName: slot.positionName,
        from: slot.from,
        to: slot.to,
        slotsCount: 0,
        shortageCount: 0
      })
    }

    const group = shiftGroupsById.get(slot.shiftGroupId)
    group.slotsCount += 1

    if (shortageSlotIds.has(slot.id)) {
      group.shortageCount += 1
    }
  })

  const shiftGroups = [...shiftGroupsById.values()]
    .sort((first, second) => {
      return (
        first.from.localeCompare(second.from) ||
        first.to.localeCompare(second.to) ||
        first.positionName.localeCompare(second.positionName, 'pl')
      )
    })
  const shortageCount = slots.length - matchedCount
  const preferredOffNeededCount =
    matchedCount - hardMatchedCount
  const status = slots.length === 0
    ? 'empty'
    : shortageCount > 0
      ? 'shortage'
      : preferredOffNeededCount > 0
        ? 'preferred'
        : 'complete'

  return {
    date: dateKey,
    modelId: demandModel.id,
    modelName: demandModel.name || 'Model bez nazwy',
    slotsCount: slots.length,
    matchedCount,
    hardMatchedCount,
    shortageCount,
    preferredOffNeededCount,
    shiftGroups,
    status
  }
}

const prepareGeneratorInput = async () => {
  if (
    isPreparingInput.value ||
    !analysisResult.value?.ready
  ) {
    return
  }

  generatorInputError.value = ''
  generatorInputResult.value = null
  showDayControlList.value = false
  expandedDayKeys.value = []
  isPreparingInput.value = true

  try {
    const restaurantId = await getRestaurantId()

    if (!restaurantId) {
      throw new Error('Nie udało się rozpoznać restauracji.')
    }

    const availabilityQuery = query(
      collection(
        db,
        'users',
        restaurantId,
        'grafik_dyspozycyjnosc'
      ),
      where('date', '>=', dateFrom.value),
      where('date', '<=', dateTo.value)
    )

    const [availabilitySnapshot] = await Promise.all([
      getDocs(availabilityQuery),
      employeesStore.fetchEmployees(),
      positionsStore.fetchPositions()
    ])

    const activeEmployees = [...(employeesStore.employees || [])]
      .filter(employee => employee.aktywny !== false)
    const activeEmployeeIds = new Set(
      activeEmployees.map(employee => employee.id)
    )
    const availabilityByDate = {}
    let availabilityEntriesCount = 0
    let managerOverridesCount = 0

    availabilitySnapshot.docs.forEach(documentSnapshot => {
      const data = documentSnapshot.data()

      if (
        !data.date ||
        !data.employeeId ||
        !activeEmployeeIds.has(data.employeeId)
      ) {
        return
      }

      if (!availabilityByDate[data.date]) {
        availabilityByDate[data.date] = {}
      }

      availabilityByDate[data.date][data.employeeId] = {
        id: documentSnapshot.id,
        ...data
      }
      availabilityEntriesCount += 1

      if (data.managerEntry) {
        managerOverridesCount += 1
      }
    })

    const allDates = getDateKeysInRange(
      dateFrom.value,
      dateTo.value
    )
    const daySummaries = allDates.map(dateKey => {
      if (closedDateKeys.value.includes(dateKey)) {
        return {
          date: dateKey,
          isClosed: true,
          modelId: null,
          modelName: 'Lokal nieczynny',
          slotsCount: 0,
          matchedCount: 0,
          hardMatchedCount: 0,
          shortageCount: 0,
          preferredOffNeededCount: 0,
          shiftGroups: [],
          status: 'closed'
        }
      }

      const dayDocument =
        analyzedDayDocumentsByDate.get(dateKey)
      const demandModel = getDemandModelFromDaySnapshot(dayDocument)

      if (!demandModel) {
        throw new Error(
          `Nie znaleziono modelu dla dnia ${formatDate(dateKey)}.`
        )
      }

      return buildDayInputSummary({
        dateKey,
        demandModel,
        availabilityByEmployee:
          availabilityByDate[dateKey] || {},
        activeEmployees,
        closedDateKeys: closedDateKeys.value
      })
    })

    generatorInputResult.value = {
      daysCount: daySummaries.length,
      totalSlots: daySummaries.reduce(
        (sum, day) => sum + day.slotsCount,
        0
      ),
      shortageCount: daySummaries.reduce(
        (sum, day) => sum + day.shortageCount,
        0
      ),
      preferredOffNeededCount: daySummaries.reduce(
        (sum, day) => sum + day.preferredOffNeededCount,
        0
      ),
      activeEmployeesCount: activeEmployees.length,
      availabilityEntriesCount,
      managerOverridesCount,
      daySummaries
    }

    draftName.value = getDefaultDraftName()
    draftCreateError.value = ''
    createdDraftId.value = null
  } catch (error) {
    console.error(
      'Błąd przygotowania danych generatora:',
      error
    )

    generatorInputError.value =
      error?.message ||
      'Nie udało się przygotować danych generatora.'
  } finally {
    isPreparingInput.value = false
  }
}

const openDatePicker = target => {
  datePickerTarget.value = target
  datePickerError.value = ''

  const selectedDateKey =
    target === 'from'
      ? dateFrom.value
      : dateTo.value || dateFrom.value

  const selectedDate = getDateFromKey(selectedDateKey) || new Date()

  calendarDisplayedMonth.value = new Date(
    selectedDate.getFullYear(),
    selectedDate.getMonth(),
    1
  )

  showDatePickerModal.value = true
}

const closeDatePicker = () => {
  showDatePickerModal.value = false
  datePickerTarget.value = null
  datePickerError.value = ''
}

const clearSelectedDate = () => {
  if (datePickerTarget.value === 'from') {
    dateFrom.value = ''
  } else if (datePickerTarget.value === 'to') {
    dateTo.value = ''
  } else {
    return
  }

  closedDateKeys.value = []
  closedDateKeysDraft.value = []
  invalidateAnalysis()
  closeDatePicker()
}

const changeCalendarMonth = offset => {
  calendarDisplayedMonth.value = new Date(
    calendarDisplayedMonth.value.getFullYear(),
    calendarDisplayedMonth.value.getMonth() + offset,
    1
  )
}

const selectCalendarDate = day => {
  if (!day || !datePickerTarget.value) {
    return
  }

  const selectedDateKey = formatDateKey(day)

  if (datePickerTarget.value === 'from') {
    dateFrom.value = selectedDateKey

    if (dateTo.value && dateTo.value < selectedDateKey) {
      dateTo.value = ''
    }

    pruneClosedDatesToScheduleRange()
    invalidateAnalysis()
    closeDatePicker()
    return
  }

  if (dateFrom.value && selectedDateKey < dateFrom.value) {
    datePickerError.value =
      'Data końcowa nie może być wcześniejsza od daty początkowej.'
    return
  }

  dateTo.value = selectedDateKey
  pruneClosedDatesToScheduleRange()
  invalidateAnalysis()
  closeDatePicker()
}

const invalidateAnalysis = () => {
  analysisResult.value = null
  analysisError.value = ''
  generatorInputResult.value = null
  generatorInputError.value = ''
  showDayControlList.value = false
  expandedDayKeys.value = []
  draftName.value = ''
  draftCreateError.value = ''
  createdDraftId.value = null
  showContinuityWarningModal.value = false
  closeRangeProblemsDialog()
  closeAtomicConflictDialog()
  analyzedDayDocumentsByDate = new Map()
}

const getDefaultDraftName = () => {
  if (!dateFrom.value || !dateTo.value) {
    return 'Grafik'
  }

  return `Grafik ${formatShortDate(dateFrom.value)} – ${formatShortDate(dateTo.value)}`
}

const closeRangeProblemsDialog = () => {
  rangeProblemsDialog.value = {
    visible: false,
    sections: []
  }
}

const openRangeProblemsDialog = problems => {
  if (!problems?.hasProblems) return

  rangeProblemsDialog.value = {
    visible: true,
    sections: problems.sections
  }
}

const openAvailabilityPeriods = () => {
  closeRangeProblemsDialog()
  router.push({ name: 'GrafikOkresyDyspozycji' })
}

const closeAtomicConflictDialog = () => {
  atomicConflictDialog.value = {
    visible: false,
    dateKeys: []
  }
}

const openAtomicConflictDialog = dateKeys => {
  atomicConflictDialog.value = {
    visible: true,
    dateKeys: Array.isArray(dateKeys) ? dateKeys : []
  }
}

const handleScheduleCreationError = error => {
  if (error?.code === SCHEDULE_CREATION_ERROR_CODES.ATOMIC_DATE_CONFLICT) {
    showContinuityWarningModal.value = false
    analysisResult.value = null
    generatorInputResult.value = null
    generatorInputError.value = ''
    showDayControlList.value = false
    expandedDayKeys.value = []
    draftName.value = ''
    analyzedDayDocumentsByDate = new Map()
    openAtomicConflictDialog(error?.details?.dateKeys)
    return true
  }

  if (error?.code === SCHEDULE_CREATION_ERROR_CODES.RANGE_PROBLEMS) {
    showContinuityWarningModal.value = false
    analysisResult.value = null
    generatorInputResult.value = null
    generatorInputError.value = ''
    showDayControlList.value = false
    expandedDayKeys.value = []
    analyzedDayDocumentsByDate = new Map()
    openRangeProblemsDialog(error.details)
    return true
  }

  if (error?.code === SCHEDULE_CREATION_ERROR_CODES.CONTINUITY_WARNING) {
    showContinuityWarningModal.value = true
    return true
  }

  return false
}

const persistSchedule = async continuityWarningAcknowledged => {
  isValidatingCreation.value = true

  try {
    createdDraftId.value = await scheduleDraftsStore.createSchedule({
      name: draftName.value,
      dateFrom: dateFrom.value,
      dateTo: dateTo.value,
      daySummaries: generatorInputResult.value.daySummaries,
      closedDateKeys: closedDateKeys.value,
      continuityWarningAcknowledged
    })

    if (!createdDraftId.value) {
      throw new Error('Nie udało się utworzyć grafiku.')
    }

    showContinuityWarningModal.value = false
    showDraftCreatedModal.value = true
  } catch (error) {
    console.error('Błąd tworzenia grafiku:', error)

    if (!handleScheduleCreationError(error)) {
      draftCreateError.value =
        error?.message ||
        'Nie udało się zapisać grafiku.'
    }
  } finally {
    isValidatingCreation.value = false
  }
}

const createSchedule = async () => {
  if (
    scheduleDraftsStore.isCreating ||
    isValidatingCreation.value ||
    !hasValidScheduleRange.value ||
    !generatorInputResult.value ||
    !draftName.value
  ) {
    return
  }

  draftCreateError.value = ''
  closeRangeProblemsDialog()
  await persistSchedule(false)
}

const cancelContinuityWarning = () => {
  if (scheduleDraftsStore.isCreating) return
  showContinuityWarningModal.value = false
}

const confirmContinuityWarning = async () => {
  if (scheduleDraftsStore.isCreating) return
  draftCreateError.value = ''
  await persistSchedule(true)
}

const openCreatedDraft = () => {
  if (!createdDraftId.value) {
    return
  }

  showDraftCreatedModal.value = false
  router.push(`/grafik/grafiki/${createdDraftId.value}`)
}

const toggleDayControlList = () => {
  showDayControlList.value = !showDayControlList.value
}

const toggleDayDetails = dateKey => {
  if (expandedDayKeys.value.includes(dateKey)) {
    expandedDayKeys.value = expandedDayKeys.value.filter(
      key => key !== dateKey
    )
    return
  }

  expandedDayKeys.value = [
    ...expandedDayKeys.value,
    dateKey
  ]
}

const isDayDetailsExpanded = dateKey => {
  return expandedDayKeys.value.includes(dateKey)
}

const formatDateKey = date => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

const getDateFromKey = dateKey => {
  if (!dateKey) {
    return null
  }

  const [year, month, day] = dateKey.split('-').map(Number)

  return new Date(year, month - 1, day)
}

const addDaysToDateKey = (dateKey, daysToAdd) => {
  const date = getDateFromKey(dateKey)
  date.setDate(date.getDate() + daysToAdd)

  return formatDateKey(date)
}

const getDateKeysInRange = (rangeFrom, rangeTo) => {
  const dates = []
  let currentDateKey = rangeFrom

  while (currentDateKey <= rangeTo) {
    dates.push(currentDateKey)
    currentDateKey = addDaysToDateKey(currentDateKey, 1)
  }

  return dates
}

const formatDate = (dateKey, emptyLabel = 'Wybierz datę') => {
  const date = getDateFromKey(dateKey)

  if (!date) {
    return emptyLabel
  }

  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date)
}

const formatShortDate = dateKey => {
  const date = getDateFromKey(dateKey)

  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date)
}

const formatDateRanges = dateKeys => {
  if (!dateKeys || dateKeys.length === 0) {
    return 'Brak'
  }

  const sortedDates = [...dateKeys].sort()
  const ranges = []
  let rangeStart = sortedDates[0]
  let rangeEnd = sortedDates[0]

  for (let index = 1; index < sortedDates.length; index += 1) {
    const dateKey = sortedDates[index]

    if (dateKey === addDaysToDateKey(rangeEnd, 1)) {
      rangeEnd = dateKey
      continue
    }

    ranges.push({ from: rangeStart, to: rangeEnd })
    rangeStart = dateKey
    rangeEnd = dateKey
  }

  ranges.push({ from: rangeStart, to: rangeEnd })

  return ranges
    .map(range => {
      if (range.from === range.to) {
        return formatShortDate(range.from)
      }

      return (
        `${formatShortDate(range.from)} – ` +
        `${formatShortDate(range.to)}`
      )
    })
    .join(', ')
}

const formatDaysCount = count => {
  if (count === 1) {
    return '1 dzień'
  }

  const lastTwoDigits = count % 100
  const lastDigit = count % 10

  if (
    lastDigit >= 2 &&
    lastDigit <= 4 &&
    !(lastTwoDigits >= 12 && lastTwoDigits <= 14)
  ) {
    return `${count} dni`
  }

  return `${count} dni`
}

const formatDateWithWeekday = dateKey => {
  const date = getDateFromKey(dateKey)

  if (!date) {
    return dateKey
  }

  const formatted = new Intl.DateTimeFormat('pl-PL', {
    weekday: 'long',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date)

  return formatted.charAt(0).toUpperCase() + formatted.slice(1)
}

const formatShiftWord = count => {
  if (count === 1) {
    return 'zmiana'
  }

  const lastTwoDigits = count % 100
  const lastDigit = count % 10

  if (
    lastDigit >= 2 &&
    lastDigit <= 4 &&
    !(lastTwoDigits >= 12 && lastTwoDigits <= 14)
  ) {
    return 'zmiany'
  }

  return 'zmian'
}

const formatPreferredRequestWord = count => {
  return count === 1
    ? 'prośby o wolne'
    : 'próśb o wolne'
}

const formatManagerCorrectionWord = count => {
  if (count === 1) {
    return 'poprawkę'
  }

  const lastTwoDigits = count % 100
  const lastDigit = count % 10

  if (
    lastDigit >= 2 &&
    lastDigit <= 4 &&
    !(lastTwoDigits >= 12 && lastTwoDigits <= 14)
  ) {
    return 'poprawki'
  }

  return 'poprawek'
}

const getDayInputStatusLabel = day => {
  if (day.status === 'closed') {
    return 'Lokal nieczynny'
  }

  if (day.status === 'empty') {
    return 'Brak zapotrzebowania'
  }

  if (day.status === 'shortage') {
    return `Brak obsady: ${day.shortageCount}`
  }

  if (day.status === 'preferred') {
    return 'Potrzebne prośby o wolne'
  }

  return 'Obsada możliwa'
}

const isWeekend = day => {
  return day.getDay() === 0 || day.getDay() === 6
}

const isToday = day => {
  return formatDateKey(day) === formatDateKey(new Date())
}

const isSelectedCalendarDay = day => {
  const selectedDateKey =
    datePickerTarget.value === 'from'
      ? dateFrom.value
      : dateTo.value

  return formatDateKey(day) === selectedDateKey
}
</script>

<style scoped>
.schedule-create-scroll {
  padding-top: 4px;
}

.schedule-create-card,
.schedule-create-results,
.schedule-generator-input {
  width: 100%;
  max-width: 760px;
  margin: 0 auto;
  box-sizing: border-box;
}

.schedule-create-card {
  padding: 20px;
  border: 1px solid #e2e8f0;
  border-radius: 22px;
  background: #ffffff;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.07);
}

.schedule-create-step {
  margin-bottom: 7px;
  color: #f97316;
  font-size: 12px;
  font-weight: 900;
  letter-spacing: 0.08em;
}

.schedule-create-heading {
  margin: 0 0 8px;
  color: #111827;
  font-size: 22px;
  line-height: 1.2;
}

.schedule-create-description {
  margin: 0 0 18px;
  color: #64748b;
  font-size: 14px;
  line-height: 1.5;
}

.schedule-create-date-grid {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.schedule-date-placeholder {
  color: #64748b;
  font-weight: 650;
}

.schedule-date-clear-button {
  border: 1px solid #cbd5e1;
  color: #475569;
  background: #f8fafc;
}

.schedule-date-clear-button:disabled {
  opacity: 0.45;
  cursor: default;
}

.schedule-closed-days-field {
  display: grid;
  grid-template-columns: minmax(0, auto) minmax(0, 1fr);
  align-items: center;
  gap: 10px 14px;
  margin-top: 16px;
}

.schedule-closed-days-button {
  display: inline-flex;
  min-height: 46px;
  align-items: center;
  justify-content: center;
  gap: 9px;
  padding: 9px 14px;
  border: 1px solid #fecaca;
  border-radius: 13px;
  color: #991b1b;
  background: #fff7f7;
  font: inherit;
  font-weight: 800;
  cursor: pointer;
}

.schedule-closed-days-button svg {
  width: 21px;
  height: 21px;
  flex: 0 0 auto;
}

.schedule-closed-days-button:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}

.schedule-closed-days-summary {
  min-width: 0;
  margin: 0;
  color: #475569;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.35;
}

.availability-period-calendar-day.schedule-closed-calendar-day.closed-date-selected {
  border-color: #f87171;
  color: #991b1b;
  background: #fee2e2;
  box-shadow: inset 0 0 0 1px #fecaca;
}

.availability-period-calendar-day.schedule-closed-calendar-day.closed-date-outside-range {
  color: #cbd5e1;
  background: #f8fafc;
  box-shadow: none;
}

.schedule-closed-calendar-actions-secondary {
  display: flex;
  justify-content: flex-end;
  margin-top: 12px;
}

.schedule-closed-calendar-actions-secondary button {
  min-height: 40px;
  padding: 8px 12px;
  border: 1px solid #fecaca;
  border-radius: 11px;
  color: #991b1b;
  background: #fff7f7;
  font: inherit;
  font-size: 13px;
  font-weight: 800;
}

.schedule-closed-calendar-actions-secondary button:disabled {
  opacity: 0.45;
}

@media (max-width: 520px) {
  .schedule-closed-days-field {
    grid-template-columns: 1fr;
  }

  .schedule-closed-days-button {
    width: 100%;
  }
}

.schedule-create-primary-button {
  width: 100%;
  min-height: 50px;
  margin-top: 16px;
  border: none;
  border-radius: 16px;
  background: #007aff;
  color: #ffffff;
  font-size: 16px;
  font-weight: 800;
  cursor: pointer;
}

.schedule-create-primary-button:active {
  transform: scale(0.985);
}

.schedule-create-primary-button:disabled {
  opacity: 0.55;
  cursor: default;
  transform: none;
}

.schedule-create-error {
  margin-top: 14px;
  padding: 12px 14px;
  border: 1px solid #fecaca;
  border-radius: 14px;
  background: #fef2f2;
  color: #991b1b;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;
}

.schedule-create-calendar-error {
  margin-top: 12px;
}

.schedule-create-results {
  margin-top: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.schedule-create-status,
.schedule-create-notice,
.schedule-create-problem-card,
.schedule-create-models-card,
.schedule-create-next-step {
  padding: 16px;
  border-radius: 18px;
  box-sizing: border-box;
}

.schedule-create-status {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  border: 1px solid;
}

.schedule-create-status.ready {
  border-color: #86efac;
  background: #f0fdf4;
  color: #166534;
}

.schedule-create-status.blocked {
  border-color: #fca5a5;
  background: #fef2f2;
  color: #991b1b;
}

.schedule-create-status-icon {
  width: 34px;
  height: 34px;
  flex: 0 0 34px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.78);
  font-size: 19px;
  font-weight: 900;
}

.schedule-create-status strong,
.schedule-create-status span,
.schedule-create-notice strong,
.schedule-create-notice span,
.schedule-create-next-step strong,
.schedule-create-next-step span {
  display: block;
}

.schedule-create-status strong,
.schedule-create-notice strong,
.schedule-create-next-step strong {
  margin-bottom: 4px;
  font-size: 15px;
}

.schedule-create-status span,
.schedule-create-notice span,
.schedule-create-next-step span {
  font-size: 13px;
  line-height: 1.45;
}

.schedule-create-notice {
  border: 1px solid #bfdbfe;
  background: #eff6ff;
  color: #1e40af;
}

.schedule-create-problem-card {
  border: 1px solid #fecaca;
  background: #ffffff;
}

.schedule-create-models-card {
  border: 1px solid #e2e8f0;
  background: #ffffff;
}

.schedule-create-result-title {
  margin-bottom: 9px;
  color: #111827;
  font-size: 15px;
  font-weight: 850;
}

.schedule-create-result-dates,
.schedule-create-model-dates,
.schedule-create-unknown-model span {
  color: #475569;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.45;
}

.schedule-create-result-help {
  margin-top: 10px;
  color: #991b1b;
  font-size: 12px;
  font-weight: 650;
  line-height: 1.45;
}

.schedule-create-unknown-model {
  margin-top: 8px;
  padding: 10px 12px;
  border-radius: 12px;
  background: #fef2f2;
}

.schedule-create-unknown-model strong,
.schedule-create-unknown-model span {
  display: block;
}

.schedule-create-unknown-model strong {
  margin-bottom: 3px;
  color: #991b1b;
  font-size: 12px;
}

.schedule-create-model-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.schedule-create-model-row {
  padding: 12px 13px;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  background: #f8fafc;
}

.schedule-create-model-name {
  margin-bottom: 4px;
  color: #1e293b;
  font-size: 14px;
  font-weight: 850;
}

.schedule-create-next-step {
  border: 1px solid #bbf7d0;
  background: #ecfdf5;
  color: #166534;
}

.schedule-create-input-button {
  width: 100%;
  min-height: 46px;
  margin-top: 14px;
  border: none;
  border-radius: 14px;
  background: #16a34a;
  color: #ffffff;
  font-size: 15px;
  font-weight: 800;
  cursor: pointer;
}

.schedule-create-input-button:active {
  transform: scale(0.985);
}

.schedule-create-input-button:disabled {
  opacity: 0.55;
  cursor: default;
  transform: none;
}

.schedule-generator-input {
  margin-top: 18px;
  padding: 20px;
  border: 1px solid #dbeafe;
  border-radius: 22px;
  background: #ffffff;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.07);
}

.schedule-generator-summary-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 9px;
  margin-bottom: 14px;
}

.schedule-generator-summary-item {
  min-width: 0;
  padding: 13px 8px;
  border: 1px solid #e2e8f0;
  border-radius: 14px;
  background: #f8fafc;
  text-align: center;
}

.schedule-generator-summary-item strong,
.schedule-generator-summary-item span {
  display: block;
}

.schedule-generator-summary-item strong {
  margin-bottom: 3px;
  color: #0f172a;
  font-size: 21px;
  font-weight: 900;
}

.schedule-generator-summary-item span {
  color: #64748b;
  font-size: 11px;
  font-weight: 750;
  line-height: 1.25;
}

.schedule-generator-alert {
  padding: 14px 15px;
  border: 1px solid;
  border-radius: 16px;
}

.schedule-generator-alert strong,
.schedule-generator-alert span {
  display: block;
}

.schedule-generator-alert strong {
  margin-bottom: 4px;
  font-size: 14px;
}

.schedule-generator-alert span {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.45;
}

.schedule-generator-alert.shortage {
  border-color: #fca5a5;
  background: #fef2f2;
  color: #991b1b;
}

.schedule-generator-alert.preferred {
  border-color: #fcd34d;
  background: #fffbeb;
  color: #92400e;
}

.schedule-generator-alert.complete {
  border-color: #86efac;
  background: #f0fdf4;
  color: #166534;
}

.schedule-generator-manager-info {
  margin-top: 10px;
  padding: 11px 13px;
  border: 1px solid #bfdbfe;
  border-radius: 14px;
  background: #eff6ff;
  color: #1e40af;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.4;
}

.schedule-generator-days-toggle {
  width: 100%;
  min-height: 50px;
  margin: 18px 0 9px;
  padding: 0 15px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border: 1px solid #dbe4ef;
  border-radius: 15px;
  background: #f8fafc;
  color: #111827;
  font-size: 16px;
  font-weight: 850;
  text-align: left;
  cursor: pointer;
}

.schedule-generator-days-toggle:active,
.schedule-generator-day-toggle:active {
  transform: scale(0.99);
}

.schedule-generator-toggle-arrow {
  flex-shrink: 0;
  color: #64748b;
  font-size: 24px;
  font-weight: 500;
  line-height: 1;
  transform: rotate(0deg);
  transition: transform 0.18s ease;
}

.schedule-generator-toggle-arrow.expanded {
  transform: rotate(90deg);
}

.schedule-generator-days-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.schedule-generator-day {
  border: 1px solid #e2e8f0;
  border-left-width: 5px;
  border-radius: 16px;
  background: #ffffff;
}

.schedule-generator-day.complete {
  border-left-color: #22c55e;
}

.schedule-generator-day.preferred {
  border-left-color: #f59e0b;
  background: #fffdf7;
}

.schedule-generator-day.shortage {
  border-color: #fecaca;
  border-left-color: #ef4444;
  background: #fffafa;
}

.schedule-generator-day.empty {
  border-left-color: #94a3b8;
  background: #f8fafc;
}

.schedule-generator-day-toggle {
  width: 100%;
  padding: 14px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.schedule-generator-day-heading {
  min-width: 0;
  flex: 1;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.schedule-generator-day-date {
  color: #111827;
  font-size: 14px;
  font-weight: 850;
}

.schedule-generator-day-model {
  margin-top: 3px;
  color: #64748b;
  font-size: 12px;
  font-weight: 650;
}

.schedule-generator-day-status {
  flex-shrink: 0;
  padding: 6px 9px;
  border-radius: 999px;
  font-size: 10px;
  font-weight: 850;
  text-align: center;
}

.schedule-generator-day-status.complete {
  background: #dcfce7;
  color: #166534;
}

.schedule-generator-day-status.preferred {
  background: #fef3c7;
  color: #92400e;
}

.schedule-generator-day-status.shortage {
  background: #fee2e2;
  color: #991b1b;
}

.schedule-generator-day-status.empty {
  background: #e2e8f0;
  color: #475569;
}

.schedule-generator-day-details {
  padding: 0 14px 14px;
  border-top: 1px solid rgba(148, 163, 184, 0.22);
}

.schedule-generator-required-row {
  padding-top: 12px;
  color: #334155;
  font-size: 13px;
  font-weight: 850;
}

.schedule-generator-availability-row {
  margin-top: 8px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.schedule-generator-availability-row span {
  padding: 5px 8px;
  border-radius: 9px;
  background: #f1f5f9;
  color: #475569;
  font-size: 11px;
  font-weight: 750;
}

.schedule-generator-shift-list {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.schedule-generator-shift-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 10px;
  border-radius: 10px;
  background: #f8fafc;
  color: #334155;
  font-size: 12px;
}

.schedule-generator-shift-row.shortage {
  background: #fef2f2;
  color: #991b1b;
}

.schedule-generator-shift-main {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.schedule-generator-shift-main strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.schedule-generator-shift-main span {
  color: #64748b;
  font-weight: 650;
}

.schedule-generator-shift-row.shortage .schedule-generator-shift-main span {
  color: #b91c1c;
}

.schedule-generator-shift-result {
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 2px;
  text-align: right;
}

.schedule-generator-shift-result span {
  font-weight: 700;
}

.schedule-generator-shift-result strong {
  color: #15803d;
  font-size: 11px;
}

.schedule-generator-shift-row.shortage .schedule-generator-shift-result strong {
  color: #b91c1c;
}

.schedule-generator-empty-day {
  margin-top: 10px;
  color: #64748b;
  font-size: 12px;
  font-weight: 650;
}

@media (max-width: 520px) {
  .schedule-create-date-grid {
    grid-template-columns: 1fr;
  }

  .schedule-create-card {
    padding: 17px;
  }

  .schedule-generator-input {
    padding: 17px;
  }

  .schedule-generator-summary-grid {
    grid-template-columns: 1fr 1fr;
  }

  .schedule-generator-day-heading {
    flex-direction: column;
    gap: 8px;
  }

  .schedule-generator-day-status {
    align-self: flex-start;
  }

  .schedule-generator-shift-row {
    align-items: flex-start;
  }
}
.schedule-draft-create-card {
  margin-top: 22px;
  padding: 20px;
  border: 1px solid #dbeafe;
  border-radius: 20px;
  background: #f8fbff;
}

.schedule-draft-create-error {
  margin-top: 12px;
}

.schedule-draft-create-button {
  width: 100%;
  margin-top: 16px;
}

.schedule-creation-validation-dialog {
  width: min(92vw, 520px);
}

.schedule-range-problems-dialog {
  display: flex;
  max-height: calc(100dvh - 48px);
  flex-direction: column;
  overflow: hidden;
}

.schedule-range-problems-header,
.schedule-range-problems-actions {
  flex: 0 0 auto;
}

.schedule-range-problems-header .app-dialog-message {
  margin-bottom: 0;
}

.schedule-creation-block-icon {
  color: #ffffff;
  background: #dc2626;
}

.schedule-continuity-warning-icon {
  color: #ffffff;
  background: #d97706;
}

.schedule-range-problem-sections {
  display: flex;
  min-height: 0;
  flex-direction: column;
  flex: 1 1 auto;
  gap: 12px;
  width: 100%;
  margin-top: 14px;
  padding-right: 4px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
  -webkit-overflow-scrolling: touch;
}

.schedule-range-problems-actions {
  margin-top: 14px;
  padding-top: 12px;
  border-top: 1px solid #e5e7eb;
  background: rgba(255, 255, 255, 0.98);
}

.schedule-range-problem-section {
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid #fecaca;
  color: #475569;
  background: #fff7f7;
  font-size: 13px;
  line-height: 1.45;
  text-align: left;
}

.schedule-range-problem-section strong {
  color: #991b1b;
}

.schedule-range-problem-description {
  margin: 8px 0 0;
}

.schedule-range-problem-section ul {
  margin: 8px 0 0;
  padding-left: 20px;
}

.schedule-range-problem-section li + li {
  margin-top: 4px;
}

.schedule-range-problem-link {
  width: 100%;
  min-height: 44px;
  margin-top: 12px;
  padding: 10px 14px;
  border: 1px solid #2563eb;
  border-radius: 12px;
  color: #1d4ed8;
  background: #eff6ff;
  font: inherit;
  font-weight: 800;
  cursor: pointer;
}

.schedule-range-problem-link:active {
  transform: scale(0.985);
}

.schedule-atomic-conflict-dates {
  width: 100%;
  box-sizing: border-box;
  margin-top: 14px;
  padding: 12px 14px;
  border: 1px solid #fecaca;
  border-radius: 12px;
  color: #7f1d1d;
  background: #fff7f7;
  font-size: 13px;
  text-align: left;
}

.schedule-atomic-conflict-dates ul {
  margin: 8px 0 0;
  padding-left: 20px;
}

.schedule-draft-created-dialog .app-dialog-icon {
  color: #ffffff;
  background: #34c759;
}

.schedule-draft-created-dialog .app-dialog-title,
.schedule-draft-created-dialog .app-dialog-message {
  text-align: center;
}
</style>
