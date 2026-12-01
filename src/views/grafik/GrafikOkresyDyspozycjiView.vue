<template>
  <main class="screen-with-topbar">
    <div class="zamawiarka-menu-topbar">
      <button
        class="zamawiarka-menu-back"
        type="button"
        title="Wróć"
        @click="router.push('/grafik/dyspozycyjnosc')"
      >
        ←
      </button>

      <h2 class="zamawiarka-menu-title">
        OKRESY DYSPOZYCJI
      </h2>
    </div>

    <div class="scroll-area">
      <div
        v-if="periodsStore.isLoading"
        class="schedule-loading"
      >
        Pobieranie okresów dyspozycji...
      </div>

      <div
        v-else-if="loadError"
        class="empty-state"
      >
        <div class="empty-title">
          Nie udało się pobrać okresów
        </div>

        <div class="empty-subtitle">
          {{ loadError }}
        </div>
      </div>

      <div
        v-else-if="periods.length === 0"
        class="empty-state"
      >
        <div class="empty-title">
          Brak okresów dyspozycji
        </div>

        <div class="empty-subtitle">
          Kliknij +, aby utworzyć pierwszy okres
        </div>
      </div>

      <div
        v-else
        style="display: flex; flex-direction: column; gap: 12px;"
      >
        <div
          v-for="period in periods"
          :key="period.id"
          class="app-list-row app-list-row-with-action"
          :class="{
            'availability-period-row-open':
              isPeriodEffectivelyOpen(period)
          }"
        >
          <button
            class="app-list-row-open"
            type="button"
            @click="openEditModal(period)"
          >
            <div class="app-list-row-main">
              <div class="app-list-row-title">
                {{ period.name }}
              </div>

                            <div class="app-list-row-subtitle">
                {{ formatDateRange(period) }}
              </div>

              <div class="app-list-row-subtitle">
                Model:
                {{ getDemandModelName(period) }}
              </div>

              <div
                class="app-list-row-subtitle"
                :class="{
                  'availability-period-status-closed':
                    !isPeriodEffectivelyOpen(period) &&
                    period.status !== 'draft'
                }"
              >
                Status:
                {{ getPeriodStatusLabel(period) }}
              </div>

              <div class="app-list-row-subtitle">
                Wprowadzanie zmian do:
                {{ formatTimestampDate(period.closesAt) }}
              </div>
            </div>

            <div class="app-list-row-arrow">
              ›
            </div>
          </button>

          <button
            v-if="!isPeriodEffectivelyOpen(period)"
            class="app-list-row-delete"
            type="button"
            :disabled="periodDeletionOpening || periodsStore.isSaving"
            title="Usuń okres"
            aria-label="Usuń okres"
            @click.stop="openDeleteModal(period)"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6l-1 14H6L5 6" />
              <path d="M10 11v6" />
              <path d="M14 11v6" />
              <path d="M9 6V4h6v2" />
            </svg>
          </button>
        </div>
      </div>

    </div>

    <button
      class="fab-add-button"
      type="button"
      aria-label="Dodaj okres dyspozycji"
      @click="openCreateModal"
    >
      +
    </button>

    <div
      v-if="showCreateModal"
      class="app-dialog-overlay"
      @click.self="requestCloseCreateModal"
    >
      <div
        class="app-dialog-card availability-period-form-dialog floating-actions-content"
      >
        <div class="app-dialog-icon">
          📅
        </div>

                <div class="app-dialog-title">
          {{
            editingPeriodId
              ? editingPeriodStatus === 'draft'
                ? 'Edytuj okres dyspozycji'
                : 'Okres dyspozycji'
              : 'Nowy okres dyspozycji'
          }}
        </div>

        <div class="app-dialog-message">
          {{
            isEditingPeriodEffectivelyOpen
              ? 'Nazwa, model i zakres dat są zablokowane. Możesz zmienić termin oraz dni wyłączone albo wstrzymać okres.'
              : editingPeriodStatus === 'open'
                ? 'Nazwa, model i zakres dat są zablokowane. Możesz zmienić termin oraz dni wyłączone albo otworzyć okres ponownie.'
              : editingPeriodStatus === 'closed'
                ? 'Nazwa, model i zakres dat są zablokowane. Możesz zmienić termin oraz dni wyłączone albo otworzyć okres ponownie.'
              : editingPeriodId
                ? 'Zmień ustawienia zapisanego szkicu.'
                : 'Podaj nazwę oraz zakres dat. Nowy okres zostanie zapisany jako szkic.'
          }}
        </div>

        <div class="supplier-form-group">
          <label class="supplier-form-label">
            Nazwa okresu
          </label>

          <input
            v-model="newPeriodName"
            type="text"
            class="supplier-form-input"
            placeholder="Np. Sierpień (Rok)"
            maxlength="80"
            :disabled="
              editingPeriodId &&
              editingPeriodStatus !== 'draft'
            "
            autofocus
          >
        </div>


                <div class="supplier-form-group">
          <label class="supplier-form-label">
            Model zapotrzebowania
          </label>

          <select
            v-model="newPeriodDemandModelId"
            class="supplier-form-input notranslate"
            translate="no"
            :disabled="
              editingPeriodId &&
              editingPeriodStatus !== 'draft'
            "
          >
            <option value="">
              Wybierz
            </option>

            <option
              v-for="model in demandModels"
              :key="model.id"
              :value="model.id"
            >
              {{ model.name }}
            </option>
          </select>
        </div>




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
            :disabled="
              editingPeriodId &&
              editingPeriodStatus !== 'draft'
            "
            @click="openDatePicker('from')"
          >
            <span>
              {{ formatDate(newPeriodDateFrom) }}
            </span>

            <span class="availability-period-date-button-icon">
              📅
            </span>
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
            :disabled="
              editingPeriodId &&
              editingPeriodStatus !== 'draft'
            "
            @click="openDatePicker('to')"
          >
            <span>
              {{ formatDate(newPeriodDateTo) }}
            </span>

            <span class="availability-period-date-button-icon">
              📅
            </span>
          </button>
        </div>


                <div class="supplier-form-group">
          <label class="supplier-form-label">
            Termin wprowadzania zmian dyspozycji
          </label>

          <button
            class="availability-period-date-button"
            type="button"
            :disabled="!canChangeEditingDeadline"
            @click="openDatePicker('closes')"
          >
            <span>
              {{ formatDate(newPeriodClosesOn) }}
            </span>

            <span class="availability-period-date-button-icon">
              📅
            </span>
          </button>
        </div>


        <div class="supplier-form-group">
          <label class="supplier-form-label">
            Dni wyłączone z dyspozycji
          </label>

          <button
            class="availability-period-date-button"
            type="button"
            :disabled="
              !newPeriodDateFrom ||
              !newPeriodDateTo
            "
            @click="openBlockedDatesPicker"
          >
            <span>
              {{ formatBlockedDatesCount() }}
            </span>

            <span class="availability-period-date-button-icon">
              📅
            </span>
          </button>
        </div>




        <div
          v-if="createError"
          class="schedule-employee-newer-entry-warning"
        >
          {{ createError }}
        </div>

        <div
          v-if="
            !editingPeriodId ||
            editingPeriodStatus === 'draft'
          "
          class="app-dialog-actions floating-form-actions"
        >
          <button
            class="app-dialog-button app-dialog-cancel floating-form-action cancel"
            type="button"
            aria-label="Anuluj"
            title="Anuluj"
            :disabled="periodsStore.isSaving"
            @click="requestCloseCreateModal"
          >
            ×
          </button>

          <button
            class="app-dialog-button app-dialog-ok floating-form-action save"
            type="button"
            aria-label="Zapisz okres"
            title="Zapisz okres"
            :disabled="!canSavePeriod || periodsStore.isSaving"
            @click="savePeriod"
          >
            {{ periodsStore.isSaving ? '…' : '✓' }}
          </button>
        </div>

        <div
          v-else
          class="app-dialog-actions availability-period-edit-actions"
        >
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="periodsStore.isSaving"
            @click="requestCloseCreateModal"
          >
            Wyjdź
          </button>

          <button
            v-if="hasUnsavedPeriodChanges"
            class="app-dialog-button app-dialog-ok"
            type="button"
            :disabled="periodsStore.isSaving"
            @click="saveExistingPeriodChanges"
          >
            {{
              periodsStore.isSaving
                ? 'Zapisywanie...'
                : 'Zapisz zmiany'
            }}
          </button>
        </div>



        <button
          v-if="
            editingPeriodId &&
            editingPeriodStatus === 'draft'
          "
          class="availability-period-open-button"
          type="button"
          :disabled="periodsStore.isSaving"
          @click="openCurrentPeriod"
        >
          {{
            periodsStore.isSaving
              ? 'Otwieranie...'
              : 'Otwórz dyspozycje'
          }}
        </button>

        <p
          v-if="editingPeriodId && editingPeriodStatus === 'draft'"
          class="availability-period-open-hint"
        >
          Otwarcie okresu umożliwi pracownikom wprowadzanie dyspozycji.
          Każdemu dniowi zostanie przypisana aktualna wersja wybranego
          modelu zapotrzebowania.
        </p>

        <div
  v-if="isEditingPeriodEffectivelyOpen"
  class="app-dialog-actions availability-period-state-actions"
>
  <button
    class="app-dialog-button app-dialog-delete"
    type="button"
    :disabled="periodsStore.isSaving"
    :title="hasUnsavedPeriodChanges ? 'Zapisz i wstrzymaj okres' : 'Wstrzymaj okres'"
    @click="
      hasUnsavedPeriodChanges
        ? saveAndCloseCurrentPeriod()
        : closeCurrentPeriod()
    "
  >
    {{
      periodsStore.isSaving
        ? 'Zapisywanie...'
        : hasUnsavedPeriodChanges
          ? 'Zapisz i wstrzymaj'
          : 'Wstrzymaj'
    }}
  </button>
</div>

        <button
          v-if="canReopenEditingPeriod"
          class="availability-period-open-button"
          type="button"
          :disabled="periodsStore.isSaving"
          @click="reopenCurrentPeriod"
        >
          {{
            hasUnsavedPeriodChanges
              ? 'Zapisz i otwórz ponownie'
              : 'Otwórz ponownie'
          }}
        </button>





      </div>
    </div>

    <div
      v-if="showDatePickerModal"
      class="app-dialog-overlay availability-period-calendar-overlay"
      @click.self="closeDatePicker"
    >
      <div
        class="app-dialog-card availability-period-calendar-dialog"
      >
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
            :key="
              day
                ? formatDateKey(day)
                : `empty-${index}`
            "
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
          class="schedule-employee-newer-entry-warning"
        >
          {{ datePickerError }}
        </div>




        <div
          class="app-dialog-actions availability-period-calendar-actions"
        >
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
      v-if="showBlockedDatesModal"
      class="app-dialog-overlay availability-period-calendar-overlay"
      @click.self="closeBlockedDatesPicker"
    >
      <div
        class="app-dialog-card availability-period-calendar-dialog"
      >
        <div class="availability-period-calendar-title">
          Dni wyłączone z dyspozycji
        </div>

        <div class="availability-period-calendar-subtitle">
          {{
            canEditBlockedDates
              ? 'Zaznacz wszystkie dni, które chcesz wyłączyć'
              : 'Podgląd dni wyłączonych w tym okresie'
          }}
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
            :key="
              day
                ? `blocked-${formatDateKey(day)}`
                : `blocked-empty-${index}`
            "
            class="availability-period-calendar-day"
            :class="[
              {
                empty: !day,
                weekend: day && isWeekend(day),
                today: day && isToday(day)
              },
              getBlockedDateCalendarClasses(day, index)
            ]"
            type="button"
            :disabled="
              !day ||
              !isDayInsideCurrentPeriod(day) ||
              !canEditBlockedDates
            "
            @click="toggleBlockedDate(day)"
          >
            {{ day ? day.getDate() : '' }}
          </button>
        </div>

        <div
          v-if="blockedDatesError"
          class="schedule-employee-newer-entry-warning"
        >
          {{ blockedDatesError }}
        </div>

        <div
          class="app-dialog-actions availability-period-calendar-actions"
        >
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="periodsStore.isSaving"
            @click="closeBlockedDatesPicker"
          >
            {{ canEditBlockedDates ? 'Anuluj' : 'Zamknij' }}
          </button>

          <button
            v-if="canEditBlockedDates"
            class="app-dialog-button app-dialog-ok"
            type="button"
            :disabled="periodsStore.isSaving"
            @click="confirmBlockedDates"
          >
            {{
              periodsStore.isSaving
                ? 'Zapisywanie...'
                : 'Zapisz'
            }}
          </button>
        </div>
      </div>
    </div>


    <div
      v-if="scheduleConflictModal.visible"
      class="app-dialog-overlay"
      @click.self="closeScheduleConflictModal"
    >
      <div class="app-dialog-card">
        <div class="app-dialog-icon">
          ⚠️
        </div>

        <div class="app-dialog-title">
          Nie można otworzyć dyspozycji
        </div>

        <div class="app-dialog-message">
          <p>
            Wybrany okres obejmuje dni należące już do utworzonego grafiku.
          </p>

          <p v-if="scheduleConflictModal.conflicts.length">
            <strong>
              {{ scheduleConflictModal.conflicts[0].name }}
            </strong>
            ({{ formatDate(scheduleConflictModal.conflicts[0].dateFrom) }}–{{ formatDate(scheduleConflictModal.conflicts[0].dateTo) }})
            <template v-if="scheduleConflictModal.conflicts.length > 1">
              oraz {{ scheduleConflictModal.conflicts.length - 1 }}
              {{ scheduleConflictModal.conflicts.length === 2 ? 'inny grafik' : 'inne grafiki' }}.
            </template>
          </p>

          <p>
            Osoba z uprawnieniem do zarządzania grafikiem nadal może
            wprowadzać dyspozycje dla wszystkich pracowników, także gdy
            okres dyspozycji pozostaje zamknięty.
          </p>
        </div>

        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            @click="closeScheduleConflictModal"
          >
            Rozumiem
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="periodCoverageWarningModal.visible"
      class="app-dialog-overlay"
      @click.self="closePeriodCoverageWarning"
    >
      <div class="app-dialog-card availability-coverage-warning-dialog">
        <div class="app-dialog-icon" aria-hidden="true">
          ⚠️
        </div>

        <div class="app-dialog-title">
          Nieobsadzone po otwarciu okresu
        </div>

        <div class="app-dialog-message">
          <p>
            Przy wybranym modelu i zapisanych dyspozycjach nie można
            zapewnić pełnej obsady.
          </p>

          <ul class="availability-coverage-warning-list">
            <li
              v-for="shortage in periodCoverageWarningModal.shortages"
              :key="`${shortage.date}-${shortage.positionId}-${shortage.from}-${shortage.to}`"
            >
              <strong>{{ formatDate(shortage.date) }}</strong>
              — {{ shortage.positionName }},
              {{ shortage.from }}–{{ shortage.to }}.
              Nieobsadzone: {{ shortage.missingCount }}.
            </li>
          </ul>

          <p>
            Możesz wrócić i zmienić model albo otworzyć okres mimo tego
            ostrzeżenia. Zapisane dyspozycje nie zostaną zmienione.
          </p>
        </div>

        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="periodsStore.isSaving"
            @click="closePeriodCoverageWarning"
          >
            Wróć
          </button>

          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            :disabled="periodsStore.isSaving"
            @click="confirmOpenPeriodWithShortage"
          >
            {{ periodsStore.isSaving ? 'Otwieranie...' : 'Otwórz mimo nieobsadzonych' }}
          </button>
        </div>
      </div>
    </div>


    <div
      v-if="showDeleteModal"
      class="app-dialog-overlay"
      @click.self="closeDeleteModal"
    >
      <div class="app-dialog-card">
        <div class="app-dialog-icon schedule-delete-dialog-icon">
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width="28"
            height="28"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6l-1 14H6L5 6" />
            <path d="M10 11v6" />
            <path d="M14 11v6" />
            <path d="M9 6V4h6v2" />
          </svg>
        </div>

        <div class="app-dialog-title">
          Usunąć okres dyspozycji?
        </div>

        <div class="app-dialog-message">
          <template v-if="periodDeletionMode === 'draft'">
            Okres i jego ustawienia zostaną usunięte.
            Ten szkic nie był jeszcze otwarty, dlatego nie zawiera
            dyspozycji ani przypisania modelu do dni.
          </template>

          <template v-else-if="periodDeletionPreview">
            Wybierz dane, które mają zostać usunięte dla okresu
            {{ formatDate(periodDeletionPreview.dateFrom) }}–{{ formatDate(periodDeletionPreview.dateTo) }}.
            Utworzone grafiki nie zostaną zmienione.

            <div class="period-deletion-options">
              <label>
                <input type="checkbox" checked disabled>
                Okres (1)
              </label>
              <label>
                <input type="checkbox" checked disabled>
                <span>
                  <strong>Przypisanie modelu zapotrzeb. ({{ periodDeletionPreview.counts.daySnapshots }})</strong>
                  <small>
                    Usunięte zostanie przypisanie modelu do dni tego okresu.
                    Sam model zapotrzebowania nie zostanie usunięty.
                  </small>
                </span>
              </label>
              <label>
                <input v-model="periodDeletionOptions.employeeEntries" type="checkbox">
                Dyspozycje pracowników ({{ periodDeletionPreview.counts.employeeEntries }})
              </label>
              <label>
                <input v-model="periodDeletionOptions.managerEntries" type="checkbox">
                Dyspozycje managera ({{ periodDeletionPreview.counts.managerEntries }})
              </label>
              <label>
                <input v-model="periodDeletionOptions.managerCorrections" type="checkbox">
                Poprawki managera ({{ periodDeletionPreview.counts.managerCorrections }})
              </label>
              <button
                class="period-deletion-select-all"
                type="button"
                @click="selectAllPeriodDeletionOptions"
              >
                Zaznacz wszystko
              </button>
            </div>
          </template>

        </div>

        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="periodsStore.isSaving"
            @click="closeDeleteModal"
          >
            Anuluj
          </button>

          <button
            class="app-dialog-button app-dialog-delete"
            type="button"
            :disabled="
              periodsStore.isSaving ||
              periodDeletionSubmitting ||
              (periodDeletionMode === 'data' && !periodDeletionPreview)
            "
            @click="confirmDeletePeriod"
          >
            {{
              periodsStore.isSaving
                ? 'Usuwanie...'
                : 'Usuń okres'
            }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="periodDeletionSummary"
      class="app-dialog-overlay"
      @click.self="periodDeletionSummary = null"
    >
      <div class="app-dialog-card">
        <div class="app-dialog-title">Okres został usunięty</div>
        <div class="app-dialog-message">
          <div>Usunięto okres: {{ periodDeletionSummary.period }}</div>
          <div>Przypisanie modelu zapotrzeb. ({{ periodDeletionSummary.daySnapshots }})</div>
          <div>Usunięto dyspozycje pracowników: {{ periodDeletionSummary.employeeEntries }}</div>
          <div>Usunięto dyspozycje managera: {{ periodDeletionSummary.managerEntries }}</div>
          <div>Usunięto poprawki managera: {{ periodDeletionSummary.managerCorrections }}</div>
        </div>
        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            @click="periodDeletionSummary = null"
          >
            OK
          </button>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <AppConfirmationDialog
        class="availability-period-discard-confirmation"
        :open="showDiscardChangesConfirmation"
        title="Odrzucić niezapisane zmiany?"
        message="Zmiany w formularzu okresu nie zostały zapisane. Możesz kontynuować edycję albo odrzucić zmiany."
        confirm-label="Odrzuć zmiany"
        cancel-label="Kontynuuj edycję"
        :danger="true"
        @cancel="showDiscardChangesConfirmation = false"
        @confirm="discardChangesAndClose"
      />
    </Teleport>


  </main>
</template>

<script setup>
import {
  computed,
  onMounted,
  onUnmounted,
  ref
} from 'vue'
import { storeToRefs } from 'pinia'
import { useRouter } from 'vue-router'
import {
  AVAILABILITY_PERIOD_ERROR_CODES,
  useScheduleAvailabilityPeriodsStore
} from '../../stores/scheduleAvailabilityPeriodsStore.js'
import { useScheduleDemandModelsStore } from '../../stores/scheduleDemandModelsStore.js'
import { useEmployeeAuthStore } from '../../stores/employeeAuthStore.js'
import { useAuthStore } from '../../stores/authStore.js'
import { useAccountSessionStore } from '../../stores/accountSessionStore.js'
import AppConfirmationDialog from '../../components/common/AppConfirmationDialog.vue'
import { isPeriodEffectivelyOpen } from '../../utils/scheduleCreationValidation.js'
import {
  getNextAvailabilityDeadline
} from '../../utils/scheduleAvailabilityPeriodDefaults.js'
import {
  getAllPeriodDeletionOptions,
  getDefaultPeriodDeletionOptions,
  hasAvailabilityPeriodBeenOpened
} from '../../utils/schedulePeriodDemandLifecycle.js'

const router = useRouter()

const periodsStore =
  useScheduleAvailabilityPeriodsStore()

const demandModelsStore =
  useScheduleDemandModelsStore()

const employeeAuthStore = useEmployeeAuthStore()
const authStore = useAuthStore()
const accountSessionStore = useAccountSessionStore()

const { periods } = storeToRefs(periodsStore)

const { models: demandModels } =
  storeToRefs(demandModelsStore)

const showCreateModal = ref(false)
const editingPeriodId = ref(null)
const editingPeriodStatus = ref(null)

const newPeriodName = ref('')
const newPeriodDemandModelId = ref('')
const newPeriodDateFrom = ref('')
const newPeriodDateTo = ref('')
const newPeriodClosesOn = ref('')
const isPeriodDeadlineManuallyChanged = ref(false)
const newPeriodBlockedDates = ref([])
const createError = ref('')
const loadError = ref('')
const initialPeriodFormState = ref(null)
const showDiscardChangesConfirmation = ref(false)

const showDeleteModal = ref(false)
const periodToDelete = ref(null)
const periodDeletionMode = ref(null)
const periodDeletionPreview = ref(null)
const periodDeletionOptions = ref(getDefaultPeriodDeletionOptions())
const periodDeletionSummary = ref(null)
const periodDeletionOpening = ref(false)
const periodDeletionSubmitting = ref(false)

const scheduleConflictModal = ref({
  visible: false,
  conflicts: []
})

const periodCoverageWarningModal = ref({
  visible: false,
  shortages: []
})

const showDatePickerModal = ref(false)
const datePickerTarget = ref(null)
const datePickerError = ref('')

const showBlockedDatesModal = ref(false)
const blockedDatesDraft = ref([])
const blockedDatesError = ref('')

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

const currentEditor = computed(() => {
  const employee = employeeAuthStore.currentEmployee

  if (employee) {
    return {
      id: employee.id,
      name:
        `${employee.imie || ''} ${employee.nazwisko || ''}`.trim() ||
        'Pracownik'
    }
  }

  return {
    id: accountSessionStore.authUser?.uid || null,
    name: 'Administrator'
  }
})

const canSavePeriod = computed(() => {
  return Boolean(
    newPeriodName.value.trim() &&
    newPeriodDateFrom.value &&
    newPeriodDateTo.value &&
    newPeriodClosesOn.value
  )
})

const getPeriodFormState = () => JSON.stringify({
  name: newPeriodName.value,
  demandModelId: newPeriodDemandModelId.value,
  dateFrom: newPeriodDateFrom.value,
  dateTo: newPeriodDateTo.value,
  closesOn: newPeriodClosesOn.value,
  blockedDates: [...newPeriodBlockedDates.value].sort()
})

const captureInitialPeriodFormState = () => {
  initialPeriodFormState.value = getPeriodFormState()
}

const hasUnsavedPeriodChanges = computed(() => (
  initialPeriodFormState.value !== null &&
  initialPeriodFormState.value !== getPeriodFormState()
))

const calendarMonthLabel = computed(() => {
  return new Intl.DateTimeFormat('pl-PL', {
    month: 'long',
    year: 'numeric'
  }).format(calendarDisplayedMonth.value)
})

const calendarDays = computed(() => {
  const year =
    calendarDisplayedMonth.value.getFullYear()

  const month =
    calendarDisplayedMonth.value.getMonth()

  const firstDayOfMonth =
    new Date(year, month, 1)

  const lastDayOfMonth =
    new Date(year, month + 1, 0)

  const firstWeekDay =
    (firstDayOfMonth.getDay() + 6) % 7

  const days = []

  for (
    let index = 0;
    index < firstWeekDay;
    index += 1
  ) {
    days.push(null)
  }

  for (
    let day = 1;
    day <= lastDayOfMonth.getDate();
    day += 1
  ) {
    days.push(
      new Date(year, month, day)
    )
  }

  return days
})

onMounted(async () => {
  try {
    await Promise.all([
      periodsStore.fetchPeriods(),
      demandModelsStore.fetchModels()
    ])
  } catch (error) {
    loadError.value =
      'Sprawdź połączenie z bazą danych i spróbuj ponownie.'
  }
})


onUnmounted(() => {
  periodsStore.stopPeriodsListener()
})



const formatDateKey = (date) => {
  const year = date.getFullYear()

  const month = String(
    date.getMonth() + 1
  ).padStart(2, '0')

  const day = String(
    date.getDate()
  ).padStart(2, '0')

  return `${year}-${month}-${day}`
}

const getDateFromKey = (dateKey) => {
  if (!dateKey) {
    return null
  }

  const [year, month, day] =
    dateKey.split('-').map(Number)

  return new Date(
    year,
    month - 1,
    day
  )
}


const getDateKeyFromTimestamp = (timestamp) => {
  if (!timestamp) {
    return ''
  }

  const date =
    typeof timestamp.toDate === 'function'
      ? timestamp.toDate()
      : new Date(timestamp)

  if (Number.isNaN(date.getTime())) {
    return ''
  }

  return formatDateKey(date)
}




const getLastDayOfMonthKey = (date) => {
  const lastDay = new Date(
    date.getFullYear(),
    date.getMonth() + 1,
    0
  )

  return formatDateKey(lastDay)
}

const setDefaultPeriodDates = () => {
  const now = new Date()

  const firstDay = new Date(
    now.getFullYear(),
    now.getMonth(),
    1
  )

  newPeriodDateFrom.value =
    formatDateKey(firstDay)

  newPeriodDateTo.value =
    getLastDayOfMonthKey(firstDay)

  newPeriodClosesOn.value = getNextAvailabilityDeadline({
    dateFrom: newPeriodDateFrom.value,
    isCreating: true,
    wasManuallyChanged: false
  })
}

const openCreateModal = () => {
  editingPeriodId.value = null
  editingPeriodStatus.value = null

  newPeriodName.value = ''
  newPeriodDemandModelId.value = ''
  newPeriodClosesOn.value = ''
  isPeriodDeadlineManuallyChanged.value = false
  newPeriodBlockedDates.value = []
  createError.value = ''

  setDefaultPeriodDates()
  captureInitialPeriodFormState()

  showCreateModal.value = true
}

const openEditModal = (period) => {
  if (!period) {
    return
  }

  editingPeriodId.value = period.id
    editingPeriodStatus.value =
    period.status || 'draft'

    newPeriodName.value = period.name || ''

  newPeriodDemandModelId.value =
    period.demandModelId || ''

  newPeriodDateFrom.value = period.dateFrom || ''
  newPeriodDateTo.value = period.dateTo || ''

  newPeriodClosesOn.value =
    getDateKeyFromTimestamp(
      period.closesAt
    )
  isPeriodDeadlineManuallyChanged.value = true

  newPeriodBlockedDates.value = [
    ...(period.blockedDates || [])
  ]

  createError.value = ''
  captureInitialPeriodFormState()
  showCreateModal.value = true
}

const closeCreateModal = () => {
  if (periodsStore.isSaving) {
    return
  }

  showCreateModal.value = false
  editingPeriodId.value = null
  editingPeriodStatus.value = null
  isPeriodDeadlineManuallyChanged.value = false
  newPeriodBlockedDates.value = []
  initialPeriodFormState.value = null
  showDiscardChangesConfirmation.value = false
  createError.value = ''
}

const requestCloseCreateModal = () => {
  if (periodsStore.isSaving) {
    return
  }

  if (hasUnsavedPeriodChanges.value) {
    showDiscardChangesConfirmation.value = true
    return
  }

  closeCreateModal()
}

const discardChangesAndClose = () => {
  showDiscardChangesConfirmation.value = false
  closeCreateModal()
}

const closeScheduleConflictModal = () => {
  scheduleConflictModal.value = {
    visible: false,
    conflicts: []
  }
}

const closePeriodCoverageWarning = () => {
  if (periodsStore.isSaving) return

  periodCoverageWarningModal.value = {
    visible: false,
    shortages: []
  }
}

const handlePeriodOpenError = error => {
  if (
    error?.code ===
    AVAILABILITY_PERIOD_ERROR_CODES.COVERAGE_WARNING
  ) {
    periodCoverageWarningModal.value = {
      visible: true,
      shortages: Array.isArray(error.shortages)
        ? error.shortages
        : []
    }

    return true
  }

  if (
    error?.code !==
    AVAILABILITY_PERIOD_ERROR_CODES.SCHEDULE_CONFLICT
  ) {
    return false
  }

  closeCreateModal()
  scheduleConflictModal.value = {
    visible: true,
    conflicts: Array.isArray(error.conflicts)
      ? error.conflicts
      : []
  }

  return true
}


const openDeleteModal = async (period) => {
  if (
    !period ||
    isPeriodEffectivelyOpen(period) ||
    periodDeletionOpening.value ||
    periodsStore.isSaving
  ) {
    return
  }

  periodToDelete.value = period
  periodDeletionMode.value = hasAvailabilityPeriodBeenOpened(period)
    ? 'data'
    : 'draft'
  periodDeletionPreview.value = null
  periodDeletionOptions.value = getDefaultPeriodDeletionOptions()

  if (periodDeletionMode.value === 'draft') {
    showDeleteModal.value = true
    return
  }

  periodDeletionOpening.value = true
  try {
    const preview = await periodsStore.getPeriodDeletionPreview(period.id)
    if (periodToDelete.value?.id !== period.id) return

    periodDeletionPreview.value = preview
    showDeleteModal.value = true
  } catch (error) {
    periodToDelete.value = null
    periodDeletionMode.value = null
    alert(error?.message || 'Nie udało się policzyć danych okresu.')
  } finally {
    periodDeletionOpening.value = false
  }
}

const resetDeleteModal = () => {
  showDeleteModal.value = false
  periodToDelete.value = null
  periodDeletionMode.value = null
  periodDeletionPreview.value = null
}

const closeDeleteModal = () => {
  if (periodsStore.isSaving || periodDeletionSubmitting.value) {
    return
  }

  resetDeleteModal()
}

const selectAllPeriodDeletionOptions = () => {
  periodDeletionOptions.value = getAllPeriodDeletionOptions()
}

const confirmDeletePeriod = async () => {
  if (
    !periodToDelete.value ||
    periodsStore.isSaving ||
    periodDeletionSubmitting.value
  ) {
    return
  }

  periodDeletionSubmitting.value = true
  try {
    if (periodDeletionMode.value === 'draft') {
      await periodsStore.deleteNeverOpenedDraft(
        periodToDelete.value.id
      )
      resetDeleteModal()
      return
    }

    const summary = await periodsStore.deletePeriod(
      periodToDelete.value.id,
      {
        removeEmployeeEntries:
          periodDeletionOptions.value.employeeEntries,
        removeManagerEntries:
          periodDeletionOptions.value.managerEntries,
        removeManagerCorrections:
          periodDeletionOptions.value.managerCorrections
      }
    )

    resetDeleteModal()
    periodDeletionSummary.value = summary
  } catch (error) {
    alert(
      error?.message ||
      'Nie udało się usunąć okresu dyspozycji.'
    )
  } finally {
    periodDeletionSubmitting.value = false
  }
}





const openDatePicker = (target) => {
  datePickerTarget.value = target
  createError.value = ''
  datePickerError.value = ''

  const selectedDateKey =
    target === 'from'
      ? newPeriodDateFrom.value
      : target === 'to'
        ? newPeriodDateTo.value
        : newPeriodClosesOn.value

  const selectedDate =
    getDateFromKey(selectedDateKey) ||
    new Date()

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

const changeCalendarMonth = (offset) => {
  calendarDisplayedMonth.value = new Date(
    calendarDisplayedMonth.value.getFullYear(),
    calendarDisplayedMonth.value.getMonth() + offset,
    1
  )
}

const trimBlockedDatesToCurrentRange = () => {
  newPeriodBlockedDates.value =
    newPeriodBlockedDates.value.filter(dateKey => {
      return (
        dateKey >= newPeriodDateFrom.value &&
        dateKey <= newPeriodDateTo.value
      )
    })
}

const selectCalendarDate = (day) => {
  if (!day || !datePickerTarget.value) {
    return
  }

  const selectedDateKey =
    formatDateKey(day)

  if (datePickerTarget.value === 'from') {
    newPeriodDateFrom.value = selectedDateKey

    if (
      !newPeriodDateTo.value ||
      newPeriodDateTo.value < selectedDateKey
    ) {
      newPeriodDateTo.value =
        getLastDayOfMonthKey(day)
    }

    if (
      newPeriodClosesOn.value &&
      newPeriodClosesOn.value >
        newPeriodDateTo.value
    ) {
      newPeriodClosesOn.value =
        newPeriodDateTo.value
    }

    newPeriodClosesOn.value = getNextAvailabilityDeadline({
      dateFrom: selectedDateKey,
      currentDeadline: newPeriodClosesOn.value,
      isCreating: !editingPeriodId.value,
      wasManuallyChanged:
        isPeriodDeadlineManuallyChanged.value
    })

    trimBlockedDatesToCurrentRange()

    closeDatePicker()
    return
  }

  if (datePickerTarget.value === 'to') {
    if (
      newPeriodDateFrom.value &&
      selectedDateKey < newPeriodDateFrom.value
    ) {
      datePickerError.value =
        'Data końcowa nie może być wcześniejsza od daty początkowej.'

      return
    }

    newPeriodDateTo.value = selectedDateKey

    if (
      newPeriodClosesOn.value &&
      newPeriodClosesOn.value > selectedDateKey
    ) {
      newPeriodClosesOn.value =
        selectedDateKey
    }

    trimBlockedDatesToCurrentRange()

    closeDatePicker()
    return
  }

 

  if (
    newPeriodDateTo.value &&
    selectedDateKey > newPeriodDateTo.value
  ) {
    datePickerError.value =
      'Termin wprowadzania zmian nie może przypadać po zakończeniu okresu.'

    return
  }

  if (
    editingPeriodStatus.value !== 'draft' &&
    selectedDateKey < formatDateKey(new Date())
  ) {
    datePickerError.value =
      'Nowy termin nie może przypadać przed dzisiejszym dniem.'

    return
  }

  newPeriodClosesOn.value = selectedDateKey
  if (!editingPeriodId.value) {
    isPeriodDeadlineManuallyChanged.value = true
  }
  closeDatePicker()
}

const isWeekend = (day) => {
  return (
    day.getDay() === 0 ||
    day.getDay() === 6
  )
}

const isToday = (day) => {
  return (
    formatDateKey(day) ===
    formatDateKey(new Date())
  )
}

const isSelectedCalendarDay = (day) => {
  const selectedDateKey =
    datePickerTarget.value === 'from'
      ? newPeriodDateFrom.value
      : datePickerTarget.value === 'to'
        ? newPeriodDateTo.value
        : newPeriodClosesOn.value

  return formatDateKey(day) === selectedDateKey
}

const canEditBlockedDates = computed(() => {
  return Boolean(
    !editingPeriodId.value ||
    editingPeriodStatus.value === 'draft' ||
    hasAvailabilityPeriodBeenOpened(editingPeriod.value)
  )
})

const datePickerTitle = computed(() => {
  if (datePickerTarget.value === 'from') {
    return 'Wybierz datę początkową'
  }

  if (datePickerTarget.value === 'to') {
    return 'Wybierz datę końcową'
  }

  return 'Wybierz termin wprowadzania zmian'
})

const formatBlockedDatesCount = () => {
  const count = newPeriodBlockedDates.value.length

  if (count === 0) {
    return 'Brak wyłączonych dni'
  }

  if (count === 1) {
    return '1 wyłączony dzień'
  }

  return `${count} wyłączonych dni`
}

const isDayInsideCurrentPeriod = (day) => {
  if (!day) {
    return false
  }

  const dateKey = formatDateKey(day)

  return Boolean(
    newPeriodDateFrom.value &&
    newPeriodDateTo.value &&
    dateKey >= newPeriodDateFrom.value &&
    dateKey <= newPeriodDateTo.value
  )
}

const getShiftedDateKey = (dateKey, offset) => {
  const [year, month, day] = dateKey
    .split('-')
    .map(Number)

  return formatDateKey(
    new Date(year, month - 1, day + offset)
  )
}

const getBlockedDateCalendarClasses = (
  day,
  calendarIndex
) => {
  if (!day) {
    return {}
  }

  const dateKey = formatDateKey(day)

  if (!isDayInsideCurrentPeriod(day)) {
    return {
      'blocked-date-outside-period': true
    }
  }

  const columnIndex = calendarIndex % 7

  const previousDateKey =
    getShiftedDateKey(dateKey, -1)

  const nextDateKey =
    getShiftedDateKey(dateKey, 1)

  const startsRange =
    columnIndex === 0 ||
    previousDateKey < newPeriodDateFrom.value

  const endsRange =
    columnIndex === 6 ||
    nextDateKey > newPeriodDateTo.value

  return {
    'blocked-date-period-range': true,
    'blocked-date-range-start': startsRange,
    'blocked-date-range-end': endsRange,
    'blocked-date-selected':
      blockedDatesDraft.value.includes(dateKey)
  }
}

const openBlockedDatesPicker = () => {
  if (
    !newPeriodDateFrom.value ||
    !newPeriodDateTo.value
  ) {
    return
  }

  blockedDatesDraft.value = [
    ...newPeriodBlockedDates.value
  ]

  blockedDatesError.value = ''

  const firstPeriodDate =
    getDateFromKey(newPeriodDateFrom.value)

  calendarDisplayedMonth.value = new Date(
    firstPeriodDate.getFullYear(),
    firstPeriodDate.getMonth(),
    1
  )

  showBlockedDatesModal.value = true
}

const closeBlockedDatesPicker = () => {
  if (periodsStore.isSaving) {
    return
  }

  showBlockedDatesModal.value = false
  blockedDatesDraft.value = []
  blockedDatesError.value = ''
}

const toggleBlockedDate = (day) => {
  if (
    !day ||
    !canEditBlockedDates.value ||
    !isDayInsideCurrentPeriod(day)
  ) {
    return
  }

  const dateKey = formatDateKey(day)
  const dateIndex =
    blockedDatesDraft.value.indexOf(dateKey)

  if (dateIndex === -1) {
    blockedDatesDraft.value.push(dateKey)
    blockedDatesDraft.value.sort()
    return
  }

  blockedDatesDraft.value.splice(dateIndex, 1)
}

const confirmBlockedDates = () => {
  if (
    !canEditBlockedDates.value ||
    periodsStore.isSaving
  ) {
    return
  }

  blockedDatesError.value = ''

  const selectedBlockedDates =
    [...blockedDatesDraft.value].sort()

  newPeriodBlockedDates.value =
    selectedBlockedDates

  closeBlockedDatesPicker()
}



const openCurrentPeriod = async (
  confirmCoverageShortage = false
) => {
  if (
    !editingPeriodId.value ||
    periodsStore.isSaving
  ) {
    return
  }

  createError.value = ''

  if (!canSavePeriod.value) {
    createError.value =
      'Uzupełnij nazwę, zakres dat i termin wprowadzania zmian.'

    return
  }

  if (!newPeriodDemandModelId.value) {
    createError.value =
      'Wybierz model zapotrzebowania przed otwarciem dyspozycji.'

    return
  }

  if (
    newPeriodDateFrom.value >
    newPeriodDateTo.value
  ) {
    createError.value =
      'Termin końcowy nie może być wcześniejszy od terminu początkowego.'

    return
  }

  if (
    newPeriodClosesOn.value >
    newPeriodDateTo.value
  ) {
    createError.value =
      'Termin wprowadzania zmian nie może przypadać po zakończeniu okresu.'

    return
  }

  const todayDateKey =
    formatDateKey(new Date())

  if (newPeriodClosesOn.value < todayDateKey) {
    createError.value =
      'Termin wprowadzania zmian już minął. Ustaw nowy termin.'

    return
  }

  if (newPeriodDateTo.value < todayDateKey) {
    createError.value =
      'Nie można otworzyć okresu, którego zakres już się zakończył.'

    return
  }

  try {
    const periodId = editingPeriodId.value

    await periodsStore.updatePeriod(
      periodId,
      {
        name: newPeriodName.value.trim(),

        demandModelId:
          newPeriodDemandModelId.value,

        dateFrom: newPeriodDateFrom.value,
        dateTo: newPeriodDateTo.value,
        closesOn: newPeriodClosesOn.value,
        blockedDates:
          newPeriodBlockedDates.value,

        updatedById: currentEditor.value.id,
        updatedByName: currentEditor.value.name
      }
    )

    await periodsStore.openPeriod(
      periodId,
      currentEditor.value,
      {
        confirmCoverageShortage:
          confirmCoverageShortage === true
      }
    )

    closePeriodCoverageWarning()
    closeCreateModal()
  } catch (error) {
    if (handlePeriodOpenError(error)) {
      return
    }

    createError.value =
      error?.message ||
      'Nie udało się otworzyć dyspozycji.'
  }
}

const confirmOpenPeriodWithShortage = async () => {
  await openCurrentPeriod(true)
}




const savePeriod = async () => {
  if (
    !canSavePeriod.value ||
    periodsStore.isSaving ||
    (
      editingPeriodId.value &&
      editingPeriodStatus.value !== 'draft'
    )
  ) {
    return
  }

  createError.value = ''

  if (
    newPeriodDateFrom.value >
    newPeriodDateTo.value
  ) {
    createError.value =
      'Data końcowa nie może być wcześniejsza od daty początkowej.'

    return
  }


   

  if (
    newPeriodClosesOn.value >
    newPeriodDateTo.value
  ) {
    createError.value =
      'Termin wprowadzania zmian nie może przypadać po zakończeniu okresu.'

    return
  }



  try {
    if (editingPeriodId.value) {
      await periodsStore.updatePeriod(
        editingPeriodId.value,
        {
          name: newPeriodName.value.trim(),
          demandModelId:
          newPeriodDemandModelId.value || null,
          dateFrom: newPeriodDateFrom.value,
          dateTo: newPeriodDateTo.value,
          closesOn: newPeriodClosesOn.value,
          blockedDates:
            newPeriodBlockedDates.value,
          updatedById: currentEditor.value.id,
          updatedByName: currentEditor.value.name
        }
      )
    } else {
      await periodsStore.addPeriod({
        name: newPeriodName.value.trim(),
        demandModelId:
        newPeriodDemandModelId.value || null,
        dateFrom: newPeriodDateFrom.value,
        dateTo: newPeriodDateTo.value,
        closesOn: newPeriodClosesOn.value,
        blockedDates:
          newPeriodBlockedDates.value,
        createdById: currentEditor.value.id,
        createdByName: currentEditor.value.name
      })
    }

    closeCreateModal()
  } catch (error) {
    createError.value =
      error?.message ||
      'Nie udało się zapisać okresu dyspozycji.'
  }
}

const formatDate = (dateKey) => {
  if (!dateKey) {
    return 'Wybierz datę'
  }

  const [year, month, day] =
    dateKey.split('-')

  return `${day}.${month}.${year}`
}



const formatTimestampDate = (timestamp) => {
  if (!timestamp) {
    return 'nie ustawiono'
  }

  const date =
    typeof timestamp.toDate === 'function'
      ? timestamp.toDate()
      : new Date(timestamp)

  if (Number.isNaN(date.getTime())) {
    return 'nie ustawiono'
  }

  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  }).format(date)
}




const formatDateRange = (period) => {
  return (
    `${formatDate(period.dateFrom)} – ` +
    `${formatDate(period.dateTo)}`
  )
}



const getDemandModelName = (period) => {
  const modelId = period?.demandModelId
  if (!modelId) {
    return 'nie wybrano'
  }

  if (period?.demandModelNameSnapshot) {
    return period.demandModelNameSnapshot
  }

  const model = demandModels.value.find(
    item => item.id === modelId
  )

  return model
    ? model.name
    : 'nie znaleziono modelu'
}





const getPeriodStatusLabel = (period) => {
  if (isPeriodEffectivelyOpen(period)) {
    return 'Dyspozycje otwarte'
  }

  if (period?.status === 'open') {
    return 'Termin wprowadzania zmian minął'
  }

  if (period?.status === 'closed') {
    return 'Dyspozycje zamknięte'
  }

  return 'Dyspozycje nieotwarte'
}

const editingPeriod = computed(() => {
  return periods.value.find(
    period => period.id === editingPeriodId.value
  ) || null
})

const isEditingPeriodEffectivelyOpen = computed(() => {
  return isPeriodEffectivelyOpen(
    editingPeriod.value
  )
})

const canReopenEditingPeriod = computed(() => {
  const period = editingPeriod.value

  if (
    !period ||
    period.status === 'draft' ||
    isPeriodEffectivelyOpen(period)
  ) {
    return false
  }

  return (
    period.dateTo &&
    period.dateTo >= formatDateKey(new Date())
  )
})

const canChangeEditingDeadline = computed(() => {
  if (!editingPeriodId.value) {
    return true
  }

  if (editingPeriodStatus.value === 'draft') {
    return true
  }

  const period = editingPeriod.value

  return Boolean(
    period?.dateTo &&
    period.dateTo >= formatDateKey(new Date())
  )
})

const closeCurrentPeriod = async () => {
  if (
    !editingPeriodId.value ||
    periodsStore.isSaving
  ) {
    return
  }

  createError.value = ''

  try {
    await periodsStore.closePeriod(
      editingPeriodId.value,
      currentEditor.value
    )

    closeCreateModal()
  } catch (error) {
    createError.value =
      error?.message ||
      'Nie udało się zamknąć okresu dyspozycji.'
  }
}

const saveExistingPeriodChanges = async () => {
  if (
    !editingPeriodId.value ||
    !newPeriodClosesOn.value ||
    !hasUnsavedPeriodChanges.value ||
    periodsStore.isSaving
  ) {
    return
  }

  createError.value = ''

  try {
    const savedSettings =
      await periodsStore.updatePeriodAvailabilitySettings(
      editingPeriodId.value,
      {
        closesOn: newPeriodClosesOn.value,
        blockedDates: newPeriodBlockedDates.value
      },
      currentEditor.value
    )

    newPeriodClosesOn.value = savedSettings.closesOn
    newPeriodBlockedDates.value = [
      ...savedSettings.blockedDates
    ]
    captureInitialPeriodFormState()
    closeCreateModal()
  } catch (error) {
    createError.value =
      error?.message ||
      'Nie udało się zapisać zmian okresu.'
  }
}

const saveAndCloseCurrentPeriod = async () => {
  if (
    !editingPeriodId.value ||
    !newPeriodClosesOn.value ||
    !hasUnsavedPeriodChanges.value ||
    periodsStore.isSaving
  ) {
    return
  }

  createError.value = ''

  try {
    await periodsStore.updatePeriodAvailabilitySettingsAndClose(
      editingPeriodId.value,
      {
        closesOn: newPeriodClosesOn.value,
        blockedDates: newPeriodBlockedDates.value
      },
      currentEditor.value
    )

    closeCreateModal()
  } catch (error) {
    createError.value =
      error?.message ||
      'Nie udało się zapisać zmian i wstrzymać okresu.'
  }
}

const reopenCurrentPeriod = async () => {
  if (
    !editingPeriodId.value ||
    !newPeriodClosesOn.value ||
    periodsStore.isSaving
  ) {
    return
  }

  createError.value = ''

  try {
    await periodsStore.reopenPeriod(
      editingPeriodId.value,
      newPeriodClosesOn.value,
      currentEditor.value,
      newPeriodBlockedDates.value
    )

    closeCreateModal()
  } catch (error) {
    if (handlePeriodOpenError(error)) {
      return
    }

    createError.value =
      error?.message ||
      'Nie udało się ponownie otworzyć okresu.'
  }
}
</script>

<style scoped>
.availability-period-discard-confirmation {
  z-index: 11000;
}

.availability-period-edit-actions,
.availability-period-state-actions {
  gap: 12px;
}

.availability-period-state-actions {
  margin-top: 12px;
}

.availability-period-open-hint {
  margin: 10px 0 0;
  color: #64748b;
  font-size: 13px;
  line-height: 1.4;
}

.period-deletion-options {
  display: grid;
  gap: 10px;
  margin-top: 16px;
  text-align: left;
}

.period-deletion-options label {
  display: flex;
  align-items: flex-start;
  gap: 9px;
}

.period-deletion-select-all {
  justify-self: start;
  border: 0;
  padding: 6px 0;
  color: #2563eb;
  background: transparent;
  font: inherit;
  font-weight: 700;
}

.availability-coverage-warning-dialog {
  max-height: min(86dvh, 680px);
}

.availability-coverage-warning-list {
  max-height: min(34dvh, 250px);
  margin: 12px 0;
  padding: 10px 10px 10px 30px;
  overflow-y: auto;
  border: 1px solid #fecaca;
  border-radius: 12px;
  background: #fff7f7;
  text-align: left;
}

.availability-coverage-warning-list li + li {
  margin-top: 8px;
}

@media (max-width: 420px) {
  .availability-period-edit-actions,
  .availability-period-state-actions {
    gap: 10px;
  }

  .availability-period-state-actions {
    margin-top: 14px;
  }
}
</style>
