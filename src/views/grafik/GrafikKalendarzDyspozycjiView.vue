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
        KALENDARZ DYSPOZYCYJNOŚCI
      </h2>
    </div>

    <div class="scroll-area">
  <p
    v-if="notificationTargetError"
    class="notification-target-error"
    role="alert"
    style="max-width: 760px; margin: 12px auto; padding: 12px 14px; border: 1px solid #fecaca; border-radius: 12px; color: #991b1b; background: #fef2f2; font-weight: 700;"
  >
    {{ notificationTargetError }}
  </p>
  <div
    v-if="canManageSchedule"
    class="schedule-view-switcher"
  >
    <button
      type="button"
      class="schedule-view-switcher-button"
      :class="{ active: selectedViewMode === 'mine' }"
      @click="setViewMode('mine')"
    >
      Moja
    </button>

    <button
      type="button"
      class="schedule-view-switcher-button"
      :class="{ active: selectedViewMode === 'employee' }"
      @click="setViewMode('employee')"
    >
      Pracownik
    </button>

    <button
      type="button"
      class="schedule-view-switcher-button"
      :class="{ active: selectedViewMode === 'all' }"
      @click="setViewMode('all')"
    >
      Wszyscy
    </button>
  </div>


   <div
    v-if="canManageSchedule && selectedViewMode === 'employee'"
    style="width: 100%; max-width: 420px; margin: 0 auto 18px;"
  >
    <label
      style="display: block; margin-bottom: 7px; color: #64748b; font-size: 12px; font-weight: 800; text-transform: uppercase;"
    >
      Wybierz pracownika
    </label>

    <EmployeeSearchSelect
      v-model="selectedEmployeeId"
      aria-label="Wybierz pracownika"
      :options="availabilityEmployeeOptions"
      placeholder="Wybierz osobę..."
    />
  </div>


  <div class="schedule-calendar-actions">
    <div
      v-if="visibleAvailabilityPeriods.length > 0"
      class="schedule-calendar-periods-summary"
    >
      <div
        v-for="period in visibleAvailabilityPeriods"
        :key="period.id"
        class="schedule-calendar-period-summary"
        :class="{
          'current-month': period.isCurrentMonth,
          urgent: period.daysRemaining <= 2
        }"
      >
        <template v-if="canManageSchedule">
          <span
            class="schedule-calendar-period-name"
            :title="period.name"
          >
            {{ period.name }}
          </span>

          <span class="schedule-calendar-period-separator">
            •
          </span>
        </template>

        <span class="schedule-calendar-period-nowrap">
          <template v-if="!canManageSchedule">
            zakres:
          </template>
          {{ period.dateRange }}
        </span>

        <span class="schedule-calendar-period-separator">
          •
        </span>

        <template v-if="canManageSchedule && period.modelName">
          <span
            class="schedule-calendar-period-model"
            :title="period.modelName"
          >
            {{ period.modelName }}
          </span>

          <span class="schedule-calendar-period-separator">
            •
          </span>
        </template>

        <span class="schedule-calendar-period-nowrap">
          {{ canManageSchedule ? 'do' : 'termin do' }}
          {{ period.closesOn }}
        </span>

        <span class="schedule-calendar-period-separator">
          •
        </span>

        <span class="schedule-calendar-period-nowrap">
          {{ formatDaysRemaining(period.daysRemaining) }}
        </span>
      </div>
    </div>

    <button
      type="button"
      class="schedule-multi-select-button"
      style="margin-left: auto;"
      :class="{ active: isMultiSelectMode }"
      title="Tryb zaznaczania"
      @click="toggleMultiSelectMode"
    >
      ☑️
    </button>
  </div>



  <div class="schedule-month-header">
  <button
    type="button"
    class="schedule-month-arrow"
    title="Poprzedni miesiąc"
    @click="changeMonth(-1)"
  >
    ‹
  </button>

  <div class="schedule-month-title">
    {{ displayedMonthLabel }}
  </div>

  <button
    type="button"
    class="schedule-month-arrow"
    title="Następny miesiąc"
    @click="changeMonth(1)"
  >
    ›
  </button>
</div>



<div class="schedule-calendar">
  <div class="schedule-weekdays">
    <div
      v-for="weekDay in weekDays"
      :key="weekDay"
      class="schedule-weekday"
    >
      {{ weekDay }}
    </div>
  </div>

  <div class="schedule-calendar-grid">
    <div
      v-for="(day, index) in calendarDays"
      :key="day ? day.toISOString() : `empty-${index}`"
      class="schedule-calendar-cell"
      @click="selectCalendarDay(day)"
      :class="[
        {
          empty: !day,
          today:
            day &&
            formatDateKey(day) === todayDateKey,
          selected:
            day &&
            formatDateKey(day) === selectedDateKey,
          multiSelected:
            day &&
            selectedDateKeys.includes(
              formatDateKey(day)
            )
        },
        getAvailabilityPeriodClasses(day, index)
      ]"
    >
      <template v-if="day">
  <span
    class="schedule-calendar-day-number"
    :class="{
      'coverage-warning':
        getCalendarDayCoverageStatus(day) === 'preferred',
      'coverage-shortage':
        getCalendarDayCoverageStatus(day) === 'shortage'
    }"
  >
    {{ day.getDate() }}
  </span>


  <span
  v-if="getAvailabilityForDay(day)"
  class="schedule-availability-status-dot"
  :class="`status-${getAvailabilityForDay(day).type}`"
></span>


<span
  v-if="getAvailabilityForDay(day)?.note?.trim()"
  class="schedule-availability-note-marker"
  title="Ten dzień zawiera notatkę"
>
  N
</span>


<span
  v-if="getAvailabilityForDay(day)?.managerEntry"
  class="schedule-availability-edit-marker"
  title="Dyspozycja zmieniona przez osobę zarządzającą"
>
  E
</span>
  


  <span
    v-if="isMultiSelectMode"
    class="schedule-calendar-checkbox"
    :class="{
      checked: selectedDateKeys.includes(formatDateKey(day))
    }"
  >
    <span
      v-if="selectedDateKeys.includes(formatDateKey(day))"
      class="schedule-calendar-checkbox-mark"
    >
      ✓
    </span>
  </span>
</template>
    </div>
  </div>
</div>



<div
  v-if="selectedViewMode === 'all' && selectedDateKey"
  class="schedule-selected-day-panel"
>
  <div class="schedule-selected-day-label">
    Dyspozycyjność zespołu
  </div>

  <div class="schedule-selected-day-date">
    {{ selectedDateLabel }}
  </div>

<div
  v-if="isLoadingTeamAvailability"
  class="schedule-selected-day-hint"
>
  Wczytywanie dyspozycyjności zespołu...
</div>


<div
  v-if="
    !isLoadingTeamAvailability &&
    demandModelsStore.isLoading
  "
  class="schedule-selected-day-hint"
>
  Wczytywanie modelu zapotrzebowania...
</div>


<div
  v-if="
    !isLoadingTeamAvailability &&
    !demandModelsStore.isLoading
  "
  class="schedule-demand-control-panel"
  :class="{
    'has-shortage':
      selectedDayDemandControl.status === 'shortage',
    'has-warning':
      selectedDayDemandControl.status === 'preferred'
  }"
>
  <button
    type="button"
    class="schedule-demand-control-toggle"
    :aria-expanded="isDemandDetailsExpanded ? 'true' : 'false'"
    aria-controls="selected-day-demand-details"
    @click="isDemandDetailsExpanded = !isDemandDetailsExpanded"
  >
    <span>Zapotrzebowanie</span>
    <svg
      :class="{ open: isDemandDetailsExpanded }"
      viewBox="0 0 20 20"
      aria-hidden="true"
    >
      <path d="M5.5 7.5 10 12l4.5-4.5" />
    </svg>
  </button>

  <div
    v-if="!selectedDayDemandControl.message"
    class="schedule-demand-control-day-status"
    :class="selectedDayDemandControl.status"
  >
    <template
      v-if="selectedDayDemandControl.status === 'shortage'"
    >
      Nie można zapewnić pełnej obsady.
      Brakujące miejsca:
      {{ selectedDayDemandControl.shortageCount }}.
      <template
        v-if="selectedDayDemandControl.affectedPositionNames?.length"
      >
        Zagrożone stanowiska:
        {{ selectedDayDemandControl.affectedPositionNames.join(', ') }}.
      </template>
    </template>

    <template
      v-else-if="selectedDayDemandControl.status === 'preferred'"
    >
      Obsada możliwa tylko przy nieuwzględnieniu
      {{ selectedDayDemandControl.preferredOffUsedCount }}
      {{ selectedDayDemandControl.preferredOffUsedCount === 1 ? 'prośby' : 'próśb' }}
      o wolne.
    </template>

    <template v-else>
      Obsada możliwa
    </template>
  </div>

  <div
    v-if="selectedDayDemandControl.message"
    class="schedule-demand-control-message"
  >
    {{ selectedDayDemandControl.message }}
  </div>

  <div
    v-if="isDemandDetailsExpanded && !selectedDayDemandControl.message"
    id="selected-day-demand-details"
    class="schedule-demand-control-list"
  >
    <div
      v-if="selectedDayDemandControl.modelName"
      class="schedule-demand-control-model"
    >
      {{ selectedDayDemandControl.periodName }}
      •
      {{ selectedDayDemandControl.modelName }}
    </div>

    <section
      v-for="group in selectedDayDemandControl.groups"
      :key="group.positionId"
      class="schedule-demand-control-group"
    >
      <div class="schedule-demand-control-group-title">
        {{ group.positionName }}
      </div>

      <div class="schedule-demand-control-group-rows">
        <div
          v-for="(slot, slotIndex) in group.slots"
          :key="slot.id"
          class="schedule-demand-control-row"
        >
          <span class="schedule-demand-control-slot-number">
            {{ slotIndex + 1 }}.
          </span>

          <span class="schedule-demand-control-time">
            {{ slot.from }}–{{ slot.to }}
          </span>

        </div>
      </div>
    </section>

    <div class="schedule-demand-control-note">
      Kontrola uwzględnia stanowiska, pełne godziny wakatów oraz
      dyspozycje „mogę w godzinach”. Każdy pracownik jest liczony
      maksymalnie do jednej zmiany dziennie.
    </div>
  </div>
</div>


<div
  v-if="!isLoadingTeamAvailability"
  class="schedule-team-employee-filter"
>
  <label class="schedule-team-position-filter-label">
    Pracownik
  </label>

  <EmployeeSearchSelect
    v-model="selectedTeamEmployeeFilter"
    aria-label="Filtr pracownika"
    :options="teamEmployeeFilterOptions"
    placeholder="Wszyscy"
  />
</div>

<div
  v-if="!isLoadingTeamAvailability"
  class="schedule-team-position-filter"
>
  <label class="schedule-team-position-filter-label">
    Filtr stanowiska
  </label>

  <AppSelectDropdown
    v-model="selectedPositionFilter"
    aria-label="Filtr stanowiska"
    :options="positionFilterOptions"
    placeholder="Wszystkie stanowiska"
  />
</div>



<div
  v-if="!isLoadingTeamAvailability"
  class="schedule-team-availability-list"
>
  <div
  v-for="employee in teamAvailabilityForSelectedDay"
  :key="employee.id"
  class="schedule-team-availability-row"
  :class="{
    expanded: expandedTeamEmployeeId === employee.id
  }"
  @click="toggleTeamEmployeeDetails(employee.id)"
>
    <div class="schedule-team-employee">
      <div class="schedule-team-employee-name-row">
  <div class="schedule-team-employee-name">
    {{ employee.nazwisko }} {{ employee.imie }}
  </div>

  <span
    v-if="employee.availability?.note?.trim()"
    class="schedule-team-note-marker"
    title="Pracownik dodał notatkę"
  >
    N
  </span>

  <span
  v-if="employee.availability?.managerEntry"
  class="schedule-team-edit-marker"
  title="Dyspozycja zmieniona przez osobę zarządzającą"
>
  E
</span>


</div>

      <div
  class="schedule-team-employee-status"
  :class="[
    !employee.availability
      ? 'status-full'
      : `status-${employee.availability.type}`
  ]"
>
  {{
  !employee.availability ||
  employee.availability.type === 'full'
    ? 'Mogę cały dzień'
    : employee.availability.type === 'partial'
      ? `Tylko ${employee.availability.timeFrom}–${employee.availability.timeTo}`
      : employee.availability.type === 'preferred_off'
        ? 'Prośba o wolne'
        : 'Nie mogę pracować'
}}
</div>




    </div>


    <div
  v-if="expandedTeamEmployeeId === employee.id"
  class="schedule-team-employee-details"
  @click.stop
>
  <div
    v-if="employee.availability?.note?.trim()"
    class="schedule-team-detail-block"
  >
    <div class="schedule-team-detail-label">
      Notatka
    </div>

    <div class="schedule-team-detail-text">
      {{ employee.availability.note }}
    </div>
  </div>


  <button
  type="button"
  class="schedule-team-edit-button"
  @click.stop="openTeamAvailabilityEdit(employee)"
>
  Edytuj dyspozycję
</button>



  <div class="schedule-team-detail-block">
  <div class="schedule-team-detail-label">
    Kompetencje
  </div>

  <div
    v-if="employee.positionAssignments?.length"
    class="schedule-team-competency-list"
  >
    <div
      v-for="assignment in employee.positionAssignments"
      :key="assignment.positionId"
      class="schedule-team-competency-row"
    >
      <span class="schedule-team-competency-name">
        {{ getSchedulePositionName(assignment.positionId) }}
      </span>

      <span
        class="schedule-team-competency-stars"
        :title="`${assignment.competencyStars} z 5`"
      >
        <span
          v-for="star in 5"
          :key="star"
          :class="{
            active: assignment.competencyStars >= star
          }"
        >
          ★
        </span>
      </span>
    </div>
  </div>

  <div
    v-else
    class="schedule-team-detail-text"
  >
    Brak przypisanych kompetencji
  </div>
</div>


  



  <div
  v-if="
    employee.availability?.employeeEntry ||
    employee.availability?.managerEntry
  "
  class="schedule-team-detail-block"
>
  <div class="schedule-team-detail-label">
    Informacje dodatkowe
  </div>

  <div
  v-if="employee.availability?.employeeEntry"
  class="schedule-team-detail-text"
>
  <div>
    Dyspozycja dodana przez
    {{ employee.availability.employeeEntry.enteredByName }}
    dnia
    {{
      formatAvailabilityEntryDate(
        employee.availability.employeeEntry.enteredAt
      )
    }}
  </div>

  <div>
    Stan:
    {{
      formatAvailabilityEntry(
        employee.availability.employeeEntry
      )
    }}
  </div>

  <div
  v-if="isEmployeeEntryNewerThanManager(employee.availability)"
  class="schedule-employee-newer-entry-warning"
>
  Pracownik zaktualizował deklarację po decyzji osoby zarządzającej.
</div>


</div>

 <div
  v-if="employee.availability?.managerEntry"
  class="schedule-team-detail-text schedule-team-manager-edit-info"
>
  Dyspozycja edytowana przez
  {{ employee.availability.managerEntry.enteredByName }}
  dnia
  {{
    formatAvailabilityEntryDate(
      employee.availability.managerEntry.enteredAt
    )
  }}
</div>

<button
  v-if="
    employee.availability?.employeeEntry &&
    employee.availability?.managerEntry
  "
  type="button"
  class="schedule-restore-employee-button"
  :disabled="isSavingTeamAvailability"
  @click.stop="
    restoreEmployeeAvailability(
      employee.id,
      selectedDateKey,
      employee.availability.employeeEntry
    )
  "
>
  Przywróć wersję pracownika i zdejmij blokadę
</button>

<button
  v-if="
    employee.availability?.managerEntry &&
    !employee.availability?.employeeEntry
  "
  type="button"
  class="schedule-restore-employee-button"
  :disabled="isSavingTeamAvailability"
  @click.stop="removeManagerAvailability(employee.id, selectedDateKey)"
>
  Usuń dyspozycję managera i zdejmij blokadę
</button>
</div>

  


</div>


  </div>
</div>
</div>




<div
  v-if="
    selectedViewMode !== 'all' &&
    (selectedDateKey || selectedDateKeys.length > 0)
  "
  class="schedule-selected-day-panel"
>
  <div class="schedule-selected-day-label">
  {{
    selectedDateKeys.length > 0
      ? 'Zaznaczone dni'
      : 'Wybrany dzień'
  }}
</div>

<div class="schedule-selected-day-date">
  {{
    selectedDateKeys.length > 0
      ? selectedDatesLabel
      : selectedDateLabel
  }}
</div>

<div
  v-if="
    canManageSchedule &&
    selectedViewMode === 'employee' &&
    selectedDateKeys.length > 0
  "
>
  <ScheduleManagerAvailabilityRemovalAction
    :employee-name="selectedAvailabilityEmployeeName"
    :entries-count="selectedManagerEntriesCount"
    :pending="managerEntriesRemoval.pending"
    :error="managerEntriesRemoval.error"
    @open="openManagerEntriesRemovalConfirmation"
    @cancel="closeManagerEntriesRemovalConfirmation"
    @confirm="confirmManagerEntriesRemoval"
  />
</div>

<div
  v-if="!canEditSelectedAvailability"
  class="schedule-employee-newer-entry-warning"
>
  {{ selectedAvailabilityLockMessage }}
</div>

  <div class="schedule-availability-options">
  <button
    v-for="option in availabilityOptions"
    :key="option.value"
    type="button"
    :disabled="!canEditSelectedAvailability"
    class="schedule-availability-option"
    :class="[
  `color-${option.color}`,
  {
    active: selectedAvailabilityType === option.value
  }
]"
    @click="selectedAvailabilityType = option.value"
  >
    <span class="schedule-availability-option-icon">
      {{ option.icon }}
    </span>

    <span class="schedule-availability-option-content">
      <span class="schedule-availability-option-title">
        {{ option.label }}
      </span>

      <span class="schedule-availability-option-description">
        {{ option.description }}
      </span>
    </span>
  </button>
</div>



<div
  v-if="selectedAvailabilityType === 'partial'"
  class="schedule-availability-time-range"
>
  <label class="schedule-availability-time-field">
    <span class="schedule-availability-time-label">
      Od
    </span>

    <div class="schedule-time-input-wrap">
      <input
        v-model="availabilityTimeFrom"
        type="time"
        :disabled="!canEditSelectedAvailability"
        class="schedule-availability-time-input"
        aria-label="Godzina rozpoczęcia dyspozycyjności"
      >

      <button
        class="schedule-time-picker-button"
        type="button"
        :disabled="!canEditSelectedAvailability"
        title="Wybierz godzinę rozpoczęcia"
        @click="openAvailabilityTimePicker('from')"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M12 7v5l3 2"></path>
        </svg>
      </button>
    </div>
  </label>

  <label class="schedule-availability-time-field">
    <span class="schedule-availability-time-label">
      Do
    </span>

    <div class="schedule-time-input-wrap">
      <input
        v-model="availabilityTimeTo"
        type="time"
        :disabled="!canEditSelectedAvailability"
        class="schedule-availability-time-input"
        aria-label="Godzina zakończenia dyspozycyjności"
      >

      <button
        class="schedule-time-picker-button"
        type="button"
        :disabled="!canEditSelectedAvailability"
        title="Wybierz godzinę zakończenia"
        @click="openAvailabilityTimePicker('to')"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M12 7v5l3 2"></path>
        </svg>
      </button>
    </div>
  </label>
</div>





<div class="schedule-availability-note">
  <div class="schedule-availability-note-header">
    <label class="schedule-availability-note-label">
      Notatka
    </label>

    <span class="schedule-availability-note-counter">
      {{ availabilityNote.length }}/{{ availabilityNoteMaxLength }}
    </span>
  </div>

  <textarea
    v-model="availabilityNote"
    :maxlength="availabilityNoteMaxLength"
    :disabled="!canEditSelectedAvailability"
    class="schedule-availability-note-input"
    placeholder="Opcjonalna krótka informacja..."
    rows="3"
  ></textarea>
</div>


<div
  v-if="
    selectedAvailabilityRecord?.employeeEntry ||
    selectedAvailabilityRecord?.managerEntry
  "
  class="schedule-availability-additional-info"
>
  <button
    type="button"
    class="schedule-availability-info-button"
    @click="showAvailabilityAdditionalInfo = !showAvailabilityAdditionalInfo"
  >
    <span class="schedule-availability-info-icon">
      i
    </span>

    <span>
      Informacje dodatkowe
    </span>
  </button>

  <div
    v-if="showAvailabilityAdditionalInfo"
    class="schedule-availability-info-content"
  >
    <div
  v-if="selectedAvailabilityRecord?.employeeEntry"
  class="schedule-availability-info-row"
>
  <strong>Dyspozycja pracownika</strong>

  <span>
    Dodana przez
    {{ selectedAvailabilityRecord.employeeEntry.enteredByName }}
    dnia
    {{
      formatAvailabilityEntryDate(
        selectedAvailabilityRecord.employeeEntry.enteredAt
      )
    }}
  </span>

  <span>
    Stan:
    {{
      formatAvailabilityEntry(
        selectedAvailabilityRecord.employeeEntry
      )
    }}
  </span>


  <span
  v-if="
    isEmployeeEntryNewerThanManager(
      selectedAvailabilityRecord
    )
  "
  class="schedule-employee-newer-entry-warning"
>
  Pracownik zaktualizował deklarację po decyzji osoby zarządzającej.
</span>


</div>

    <div
      v-if="selectedAvailabilityRecord?.managerEntry"
      class="schedule-availability-info-row manager"
    >


    


      <strong>Dyspozycja nadrzędna</strong>

      <span>
        Edytowana przez
        {{ selectedAvailabilityRecord.managerEntry.enteredByName }}
        dnia
        {{
          formatAvailabilityEntryDate(
            selectedAvailabilityRecord.managerEntry.enteredAt
          )
        }}
      </span>
    </div>


    <button
  v-if="
    selectedViewMode === 'employee' &&
    selectedAvailabilityRecord?.employeeEntry &&
    selectedAvailabilityRecord?.managerEntry
  "
  type="button"
  class="schedule-restore-employee-button"
  :disabled="isSavingTeamAvailability"
  @click="
    restoreEmployeeAvailability(
      availabilityEmployeeId,
      selectedDateKey,
      selectedAvailabilityRecord.employeeEntry
    )
  "
>
  Przywróć wersję pracownika i zdejmij blokadę
</button>

<button
  v-if="
    selectedViewMode === 'employee' &&
    selectedAvailabilityRecord?.managerEntry &&
    !selectedAvailabilityRecord?.employeeEntry
  "
  type="button"
  class="schedule-restore-employee-button"
  :disabled="isSavingTeamAvailability"
  @click="removeManagerAvailability(availabilityEmployeeId, selectedDateKey)"
>
  Usuń dyspozycję managera i zdejmij blokadę
</button>



  </div>
</div>



<button
  v-if="canEditSelectedAvailability"
  type="button"
  class="schedule-availability-save-button"
  :disabled="
    isSavingAvailability ||
    !canEditSelectedAvailability
  "
  :class="{
    disabled:
      isSavingAvailability ||
      !canEditSelectedAvailability
  }"
  @click="saveAvailability()"
>
  {{
    isSavingAvailability
      ? 'Zapisywanie...'
      : 'Zapisz dyspozycyjność'
  }}
</button>




</div>




  
</div>


<div
  v-if="showAvailabilityTimePickerModal"
  class="app-dialog-overlay"
  @click.self="closeAvailabilityTimePicker"
>
  <div class="app-dialog-card schedule-time-dialog">
    <div class="app-dialog-icon">
      🕒
    </div>

    <div class="app-dialog-title">
      Wybierz godzinę
    </div>

    <div class="app-dialog-message">
      Ustaw godzinę i minuty.
    </div>

    <div class="schedule-time-picker-grid">
      <div class="schedule-time-picker-column">
        <div class="schedule-time-picker-label">
          Godzina
        </div>

        <div class="schedule-time-wheel">
          <button
            v-for="hour in hours"
            :key="hour"
            type="button"
            class="schedule-time-wheel-option"
            :class="{
              'schedule-time-wheel-option-active':
                selectedHour === hour
            }"
            @click="selectedHour = hour"
          >
            {{ hour }}
          </button>
        </div>
      </div>

      <div class="schedule-time-picker-separator">
        :
      </div>

      <div class="schedule-time-picker-column">
        <div class="schedule-time-picker-label">
          Minuty
        </div>

        <div class="schedule-time-wheel">
          <button
            v-for="minute in minutes"
            :key="minute"
            type="button"
            class="schedule-time-wheel-option"
            :class="{
              'schedule-time-wheel-option-active':
                selectedMinute === minute
            }"
            @click="selectedMinute = minute"
          >
            {{ minute }}
          </button>
        </div>
      </div>
    </div>

    <div class="schedule-time-picker-preview">
      {{ selectedHour }}:{{ selectedMinute }}
    </div>

    <div class="app-dialog-actions">
      <button
        class="app-dialog-button app-dialog-cancel"
        type="button"
        @click="closeAvailabilityTimePicker"
      >
        Anuluj
      </button>

      <button
        class="app-dialog-button app-dialog-ok"
        type="button"
        @click="applyAvailabilityTime"
      >
        Ustaw
      </button>
    </div>
  </div>
</div>


<div
  v-if="saveResultModal.visible"
  class="app-dialog-overlay"
>
  <div
    class="app-dialog-card schedule-save-result-dialog"
    :class="{
      success: saveResultModal.type === 'success',
      error: saveResultModal.type === 'error'
    }"
  >
    <div class="schedule-save-result-icon">
      {{
        saveResultModal.type === 'success'
          ? '✓'
          : '!'
      }}
    </div>

    <div class="app-dialog-title">
      {{
        saveResultModal.type === 'success'
          ? 'Gotowe'
          : 'Nie można zapisać'
      }}
    </div>

    <div class="app-dialog-message">
      {{ saveResultModal.message }}
    </div>
    <div
  v-if="saveResultModal.requireConfirmation"
  class="app-dialog-actions"
>
  <button
    type="button"
    class="app-dialog-button app-dialog-ok"
    @click="saveResultModal.visible = false"
  >
    OK
  </button>
</div>
  </div>
</div>


<div
  v-if="managerCoverageFeedbackModal.visible"
  class="app-dialog-overlay"
  @click.self="closeManagerCoverageFeedback"
>
  <div
    class="app-dialog-card manager-coverage-feedback-card"
    :class="`is-${managerCoverageFeedbackModal.type}`"
  >
    <div class="app-dialog-icon" aria-hidden="true">
      {{ managerCoverageFeedbackModal.type === 'warning' ? '⚠️' : 'ℹ️' }}
    </div>

    <div class="app-dialog-title">
      {{ managerCoverageFeedbackModal.type === 'warning'
        ? 'Ostrzeżenie o obsadzie'
        : 'Informacja o obsadzie' }}
    </div>

    <div class="app-dialog-message manager-coverage-feedback-message">
      <p>{{ managerCoverageFeedbackModal.summary }}</p>

      <section
        v-for="section in managerCoverageFeedbackModal.sections"
        :key="section.title"
        class="manager-coverage-feedback-section"
        :class="`is-${section.tone}`"
      >
        <strong>{{ section.title }}</strong>
        <article
          v-for="day in section.days"
          :key="`${section.title}-${day.dateKey}`"
          class="manager-coverage-feedback-day"
        >
          <b>{{ day.dateLabel }} — {{ day.shortageLabel }}</b>
          <ul>
            <li
              v-for="shortage in day.shortages"
              :key="`${shortage.positionId}-${shortage.from}-${shortage.to}`"
            >
              {{ shortage.positionName }}, {{ shortage.from }}–{{ shortage.to }}:
              brak {{ shortage.missingCount }}
              {{ shortage.missingCount === 1 ? 'osoby' : 'osób' }}
            </li>
          </ul>
        </article>
      </section>

      <section
        v-if="managerCoverageFeedbackModal.preferredDays.length"
        class="manager-coverage-feedback-section is-warning"
      >
        <strong>Wykorzystanie prośby o wolne</strong>
        <p
          v-for="day in managerCoverageFeedbackModal.preferredDays"
          :key="`preferred-${day.dateKey}`"
        >
          {{ day.dateLabel }} — pełna obsada będzie możliwa tylko z wykorzystaniem
          pracownika mającego prośbę o wolne.
        </p>
      </section>
    </div>

    <div class="app-dialog-actions">
      <button
        type="button"
        class="app-dialog-button app-dialog-cancel"
        @click="closeManagerCoverageFeedback"
      >
        Anuluj
      </button>

      <button
        type="button"
        class="app-dialog-button"
        :class="managerCoverageFeedbackModal.type === 'warning'
          ? 'app-dialog-delete'
          : 'app-dialog-ok'"
        @click="confirmManagerAvailabilitySave"
      >
        {{ managerCoverageFeedbackModal.type === 'warning'
          ? 'Zapisz mimo ostrzeżenia'
          : 'Zapisz' }}
      </button>
    </div>
  </div>
</div>

  <div
  v-if="isTeamAvailabilityEditOpen && editingTeamEmployee"
  class="schedule-team-edit-modal-overlay"
  @click.self="closeTeamAvailabilityEdit"
>
  <div class="schedule-team-edit-modal">
    <div class="schedule-team-edit-modal-header">
     <div class="schedule-team-edit-modal-heading">
        <div class="schedule-team-edit-modal-label">
          Edycja dyspozycji
        </div>

        <div class="schedule-team-edit-modal-name">
          {{ editingTeamEmployee.nazwisko }}
          {{ editingTeamEmployee.imie }}
        </div>

        <div class="schedule-team-edit-modal-date">
          {{ selectedDateKey }}
        </div>




      </div>

      <button
        type="button"
        class="schedule-team-edit-modal-close"
        @click="closeTeamAvailabilityEdit"
      >
        ×
      </button>
    </div>

    <div class="schedule-availability-options">
      <button
      v-for="option in availabilityOptions"
     :key="option.value"
     type="button"
     class="schedule-availability-option"
     :class="[
      `color-${option.color}`,
      {
        active: teamEditAvailabilityType === option.value
      }
    ]"
    @click="teamEditAvailabilityType = option.value"
  >
    <span class="schedule-availability-option-icon">
      {{ option.icon }}
    </span>

    <span class="schedule-availability-option-content">
      <span class="schedule-availability-option-title">
        {{ option.label }}
      </span>

      <span class="schedule-availability-option-description">
        {{ option.description }}
      </span>
    </span>
  </button>
</div>



<div
  v-if="teamEditAvailabilityType === 'partial'"
  class="schedule-availability-time-range"
>
  <label class="schedule-availability-time-field">
    <span class="schedule-availability-time-label">
      Od
    </span>

    <div class="schedule-time-input-wrap">
      <input
        v-model="teamEditTimeFrom"
        type="time"
        class="schedule-availability-time-input"
        aria-label="Godzina rozpoczęcia dyspozycyjności pracownika"
      >

      <button
        class="schedule-time-picker-button"
        type="button"
        title="Wybierz godzinę rozpoczęcia"
        @click="openAvailabilityTimePicker('team-from')"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M12 7v5l3 2"></path>
        </svg>
      </button>
    </div>
  </label>

  <label class="schedule-availability-time-field">
    <span class="schedule-availability-time-label">
      Do
    </span>

    <div class="schedule-time-input-wrap">
      <input
        v-model="teamEditTimeTo"
        type="time"
        class="schedule-availability-time-input"
        aria-label="Godzina zakończenia dyspozycyjności pracownika"
      >

      <button
        class="schedule-time-picker-button"
        type="button"
        title="Wybierz godzinę zakończenia"
        @click="openAvailabilityTimePicker('team-to')"
      >
        <svg
          xmlns="http://www.w3.org/2000/svg"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M12 7v5l3 2"></path>
        </svg>
      </button>
    </div>
  </label>
</div>




<div class="schedule-availability-note">
  <div class="schedule-availability-note-header">
    <label class="schedule-availability-note-label">
      Notatka
    </label>

    <span class="schedule-availability-note-counter">
      {{ teamEditNote.length }}/{{ availabilityNoteMaxLength }}
    </span>
  </div>

  <textarea
    v-model="teamEditNote"
    :maxlength="availabilityNoteMaxLength"
    class="schedule-availability-note-input"
    placeholder="Opcjonalna krótka informacja..."
    rows="3"
  ></textarea>
</div>




<button
  type="button"
  class="schedule-availability-save-button"
  :disabled="isSavingTeamAvailability"
  :class="{ disabled: isSavingTeamAvailability }"
  @click="saveTeamAvailability()"
>
  {{
    isSavingTeamAvailability
      ? 'Zapisywanie...'
      : 'Zapisz zmiany'
  }}
</button>


 





  </div>
</div>



  </main>

</template>

<script setup>
import {
  computed,
  onMounted,
  onUnmounted,
  ref,
  watch
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import AppSelectDropdown from '../../components/common/AppSelectDropdown.vue'
import EmployeeSearchSelect from '../../components/common/EmployeeSearchSelect.vue'
import ScheduleManagerAvailabilityRemovalAction from '../../components/schedule/ScheduleManagerAvailabilityRemovalAction.vue'
import { useEmployeeAuthStore } from '../../stores/employeeAuthStore.js'
import { useAuthorizationStore } from '../../stores/authorizationStore.js'
import { useScheduleEmployeesStore as useEmployeesStore } from '../../stores/scheduleEmployeesStore.js'
import { useSchedulePositionsStore } from '../../stores/schedulePositionsStore.js'
import { useAuthStore } from '../../stores/authStore.js'
import { useScheduleAvailabilityPeriodsStore } from '../../stores/scheduleAvailabilityPeriodsStore.js'
import { useScheduleDemandModelsStore } from '../../stores/scheduleDemandModelsStore.js'
import { collection, doc, getDoc, getDocs, onSnapshot, query, runTransaction, serverTimestamp, where } from 'firebase/firestore'
import { db } from '../../firebase.js'
import { getCompetencyStars } from '../../utils/employeeAssignments.js'
import {
  buildEmployeeSelectOptions,
  compareEmployeeSelectItems
} from '../../utils/employeeSelect.js'
import {
  isPeriodEffectivelyOpen as isAvailabilityPeriodEffectivelyOpen
} from '../../utils/scheduleCreationValidation.js'
import {
  buildManagerAvailabilityRemoval,
  buildManagerAvailabilityWrite,
  canEditAvailabilityDate,
  findAvailabilityPeriodForDate,
  getAvailabilityDocumentId,
  getManagerAvailabilityRemovalDateKeys
} from '../../utils/scheduleAvailability.js'
import {
  createScheduleListenerSlot,
  getScheduleAvailabilityAccessPlan,
  normalizeAvailabilitySelectionForAccess,
  shouldIgnoreScheduleListenerCallback,
  shouldIgnoreScheduleListenerError
} from '../../utils/scheduleAvailabilityAccess.js'
import {
  evaluateAvailabilityDayCoverage
} from '../../utils/scheduleAvailabilityCoverage.js'
import {
  buildManagerAvailabilityFeedbackPresentation,
  evaluateManagerAvailabilityFeedback
} from '../../utils/managerAvailabilityFeedback.js'
import {
  saveEmployeeAvailability
} from '../../services/employeeAvailability.js'

const router = useRouter()
const route = useRoute()
const employeeAuthStore = useEmployeeAuthStore()
const authorizationStore = useAuthorizationStore()
const employeesStore = useEmployeesStore()
const positionsStore = useSchedulePositionsStore()
const authStore = useAuthStore()
const periodsStore =
  useScheduleAvailabilityPeriodsStore()
const demandModelsStore =
  useScheduleDemandModelsStore()

const periodsClock = ref(Date.now())
let periodsClockInterval = null
let isAvailabilityViewMounted = false
let scheduleAccessRevision = 0
const notificationTargetError = ref('')

onMounted(async () => {
  isAvailabilityViewMounted = true

  await periodsStore.fetchPeriods()
  if (route.query.fromNotification === '1' && route.query.periodId) {
    const requestedPeriodId = String(route.query.periodId).trim()
    const requestedPeriod = periodsStore.periods.find(
      period => period.id === requestedPeriodId
    )
    if (requestedPeriod?.dateFrom) {
      const [year, month] = requestedPeriod.dateFrom.split('-').map(Number)
      displayedMonth.value = new Date(year, month - 1, 1)
    } else {
      notificationTargetError.value =
        'Okres dyspozycji wskazany w powiadomieniu nie jest już dostępny.'
    }
  }
  await synchronizeScheduleAvailabilityAccess()

  periodsClockInterval = window.setInterval(() => {
    periodsClock.value = Date.now()
  }, 30000)
})

onUnmounted(() => {
  isAvailabilityViewMounted = false
  scheduleAccessRevision += 1
  periodsStore.stopPeriodsListener()
  stopAvailabilityListener()
  clearManagerScheduleAvailabilityData()

  if (periodsClockInterval) {
    window.clearInterval(periodsClockInterval)
    periodsClockInterval = null
  }
})





const canManageSchedule = computed(() => {
  return authorizationStore.hasPermission('can_manage_schedule')
})

const loggedEmployeeId = computed(() => {
  return authorizationStore.employeeId || null
})

const selectedEmployeeId = ref(
  authorizationStore.employeeId || null
)

const selectedViewMode = ref('mine')

const setViewMode = async (mode) => {
  if (mode !== 'mine' && !canManageSchedule.value) {
    return
  }

  selectedViewMode.value = mode
  isDemandDetailsExpanded.value = false

  if (mode !== 'all') {
    stopTeamAvailabilityListener()
    stopMonthAvailabilityListener()
  } else {
    stopAvailabilityListener()
    loadMonthAvailability()
  }

  if (mode === 'mine') {
    selectedEmployeeId.value = loggedEmployeeId.value
  }

  if (!selectedDateKey.value) {
    return
  }

  if (mode === 'all') {
    await loadTeamAvailabilityForDay(
      selectedDateKey.value
    )
    return
  }

  await loadAvailability()

  loadAvailabilityIntoForm(
    selectedDateKey.value
  )
}



const selectedDateLabel = computed(() => {
  if (!selectedDateKey.value) {
    return ''
  }

  const [year, month, day] = selectedDateKey.value
    .split('-')
    .map(Number)

  const selectedDate = new Date(
    year,
    month - 1,
    day
  )

  return new Intl.DateTimeFormat('pl-PL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Warsaw'
  }).format(selectedDate)
})


const selectedDatesLabel = computed(() => {
  if (selectedDateKeys.value.length === 0) {
    return ''
  }

  const sortedDateKeys = [...selectedDateKeys.value].sort()

  const groupedDates = new Map()

  sortedDateKeys.forEach(dateKey => {
    const [year, month, day] = dateKey
      .split('-')
      .map(Number)

    const monthKey = `${String(month).padStart(2, '0')}/${year}`

    if (!groupedDates.has(monthKey)) {
      groupedDates.set(monthKey, [])
    }

    groupedDates.get(monthKey).push(day)
  })

  return [...groupedDates.entries()]
    .map(([monthYear, days]) => {
      return `(${days.join(', ')})/${monthYear}`
    })
    .join(' • ')
})



const selectedDateKey = ref(null)

const isMultiSelectMode = ref(false)
const selectedDateKeys = ref([])

const availabilityOptions = [
  {
    value: 'full',
    label: 'Mogę cały dzień',
    description: 'Pełna dostępność',
    icon: '✓',
    color: 'green'
  },
  {
    value: 'partial',
    label: 'Tylko w godzinach',
    description: 'Podaj dostępne godziny',
    icon: '◷',
    color: 'blue'
  },
  {
    value: 'preferred_off',
    label: 'Prośba o wolne',
    description: 'Preferowany dzień wolny',
    icon: '♡',
    color: 'orange'
  },
  {
    value: 'unavailable',
    label: 'Nie mogę pracować',
    description: 'Brak dostępności',
    icon: '×',
    color: 'red'
  }
]


const availabilityEmployeeId = computed(() => {
  if (selectedViewMode.value === 'mine') {
    return loggedEmployeeId.value
  }

  if (selectedViewMode.value === 'employee') {
    return selectedEmployeeId.value
  }

  return null
})


const isManagerEditingEmployee = computed(() => {
  return (
    canManageSchedule.value &&
    Boolean(availabilityEmployeeId.value) &&
    (
      selectedViewMode.value === 'mine' ||
      selectedViewMode.value === 'employee'
    )
  )
})


const selectedAvailabilityEmployee = computed(() => {
  if (!availabilityEmployeeId.value) {
    return null
  }

  return activeEmployees.value.find(
    employee =>
      employee.id === availabilityEmployeeId.value
  ) || null
})




const availabilityRestaurantId = computed(() => {
  return authorizationStore.restaurantId || null
})





const datesSelectedForAvailability = computed(() => {
  if (selectedDateKeys.value.length > 0) {
    return [...selectedDateKeys.value].sort()
  }

  if (selectedDateKey.value) {
    return [selectedDateKey.value]
  }

  return []
})

const canEditSelectedAvailability = computed(() => {
  if (canManageSchedule.value) {
    return true
  }

  const selectedDates =
    datesSelectedForAvailability.value

  if (selectedDates.length === 0) {
    return false
  }

  return selectedDates.every(dateKey => {
    return canEditAvailabilityDate({
      periods: periodsStore.periods,
      dateKey,
      isEffectivelyOpen: isPeriodEffectivelyOpen
    })
  })
})



const selectedAvailabilityLockMessage = computed(() => {
  const selectedDates =
    datesSelectedForAvailability.value

  const containsBlockedDay =
    selectedDates.some(dateKey => {
      const period =
        getOpenPeriodForDateKey(dateKey)

      return Boolean(
        period &&
        isDateBlockedInPeriod(period, dateKey)
      )
    })

  if (containsBlockedDay) {
    return 'Ten dzień został wyłączony z edycji w obecnym okresie dyspozycji.'
  }

  return 'Ten dzień nie należy obecnie do otwartego okresu dyspozycji. Możesz zobaczyć zapisaną dyspozycję, ale nie możesz jej zmienić.'
})




const isSavingAvailability = ref(false)
const saveResultModal = ref({
  visible: false,
  type: 'success',
  message: ''
})

let saveResultModalTimeout = null

const showSaveResultModal = (
  type,
  message,
  duration = 1000,
  requireConfirmation = false
) => {
  if (saveResultModalTimeout) {
    clearTimeout(saveResultModalTimeout)
  }

  saveResultModal.value = {
   visible: true,
   type,
   message,
   requireConfirmation
  }

  if (!requireConfirmation) {
   saveResultModalTimeout = setTimeout(() => {
    saveResultModal.value.visible = false
   }, duration)
  }
}
const availabilityRecords = ref({})
const isLoadingAvailability = ref(false)
const managerEntriesRemoval = ref({
  pending: false,
  error: '',
  employeeId: null,
  dateKeys: []
})

const selectedManagerEntryDateKeys = computed(() => {
  if (
    !canManageSchedule.value ||
    selectedViewMode.value !== 'employee' ||
    !availabilityEmployeeId.value
  ) {
    return []
  }

  return getManagerAvailabilityRemovalDateKeys({
    dateKeys: datesSelectedForAvailability.value,
    recordsByDate: availabilityRecords.value
  })
})

const selectedManagerEntriesCount = computed(() => (
  selectedManagerEntryDateKeys.value.length
))

const selectedAvailabilityEmployeeName = computed(() => {
  const employee = selectedAvailabilityEmployee.value

  return (
    `${employee?.imie || ''} ${employee?.nazwisko || ''}`.trim() ||
    'wybranego pracownika'
  )
})

const teamAvailabilityRecords = ref({})
const isLoadingTeamAvailability = ref(false)
const monthAvailabilityRecords = ref({})
const ownAvailabilityListenerSlot = createScheduleListenerSlot(
  'employee-availability'
)
const teamAvailabilityListenerSlot = createScheduleListenerSlot(
  'team-availability'
)
const monthAvailabilityListenerSlot = createScheduleListenerSlot(
  'month-availability'
)
const expandedTeamEmployeeId = ref(null)
const selectedTeamEmployeeFilter = ref('')
const selectedPositionFilter = ref('')
const isDemandDetailsExpanded = ref(false)
const editingTeamEmployee = ref(null)
const isTeamAvailabilityEditOpen = ref(false)
const teamEditAvailabilityType = ref('full')
const teamEditTimeFrom = ref('00:00')
const teamEditTimeTo = ref('00:00')
const teamEditNote = ref('')
const isSavingTeamAvailability = ref(false)
const createEmptyManagerCoverageFeedbackModal = () => ({
  visible: false,
  type: 'info',
  summary: '',
  sections: [],
  preferredDays: [],
  saveSource: null
})
const managerCoverageFeedbackModal = ref(
  createEmptyManagerCoverageFeedbackModal()
)
const hasTeamAvailabilityChanges = computed(() => {
  const availability = editingTeamEmployee.value?.availability

  const currentType = availability?.type || 'full'
  const currentTimeFrom =
    currentType === 'partial'
      ? availability?.timeFrom || '00:00'
      : null

  const currentTimeTo =
    currentType === 'partial'
      ? availability?.timeTo || '00:00'
      : null

  const editedTimeFrom =
    teamEditAvailabilityType.value === 'partial'
      ? teamEditTimeFrom.value
      : null

  const editedTimeTo =
    teamEditAvailabilityType.value === 'partial'
      ? teamEditTimeTo.value
      : null

  return (
    teamEditAvailabilityType.value !== currentType ||
    editedTimeFrom !== currentTimeFrom ||
    editedTimeTo !== currentTimeTo ||
    teamEditNote.value.trim() !== (availability?.note || '').trim()
  )
})



const formatAvailabilityEntry = (entry) => {
  if (!entry) {
    return 'Mogę cały dzień'
  }

  if (entry.type === 'full') {
    return entry.note
      ? `Mogę cały dzień. Notatka: ${entry.note}`
      : 'Mogę cały dzień'
  }

  if (entry.type === 'partial') {
    const timeText =
      `Mogę pracować w godzinach ${entry.timeFrom}–${entry.timeTo}`

    return entry.note
      ? `${timeText}. Notatka: ${entry.note}`
      : timeText
  }

  if (entry.type === 'preferred_off') {
    return entry.note
      ? `Prośba o wolne. Notatka: ${entry.note}`
      : 'Prośba o wolne'
  }

  if (entry.type === 'unavailable') {
    return entry.note
      ? `Nie mogę pracować. Notatka: ${entry.note}`
      : 'Nie mogę pracować'
  }

  return 'Brak informacji'
}


const getSchedulePositionName = (positionId) => {
  const position = positionsStore.positions.find(
    item => item.id === positionId
  )

  return position
    ? position.nazwa
    : 'Nieznane stanowisko'
}


const getAvailabilityEntryMilliseconds = (timestamp) => {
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

const isEmployeeEntryNewerThanManager = (availability) => {
  if (
    !availability?.employeeEntry?.enteredAt ||
    !availability?.managerEntry?.enteredAt
  ) {
    return false
  }

  return (
    getAvailabilityEntryMilliseconds(
      availability.employeeEntry.enteredAt
    ) >
    getAvailabilityEntryMilliseconds(
      availability.managerEntry.enteredAt
    )
  )
}



const formatAvailabilityEntryDate = (timestamp) => {
  if (!timestamp) {
    return ''
  }

  const date =
    typeof timestamp.toDate === 'function'
      ? timestamp.toDate()
      : new Date(timestamp)

  return new Intl.DateTimeFormat('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Warsaw'
  }).format(date)
}








const teamAvailabilityEditor = computed(() => {



  const employee = employeeAuthStore.currentEmployee

  if (employee) {
    return {
      id: employee.id,
      name: `${employee.imie || ''} ${employee.nazwisko || ''}`.trim()
    }
  }

  return {
    id: authStore.currentUser?.uid || null,
    name: 'Administrator'
  }
})


const openTeamAvailabilityEdit = (employee) => {
  editingTeamEmployee.value = employee

  const availability = employee.availability

  if (!availability) {
    teamEditAvailabilityType.value = 'full'
    teamEditTimeFrom.value = '00:00'
    teamEditTimeTo.value = '00:00'
    teamEditNote.value = ''
  } else {
    teamEditAvailabilityType.value = availability.type || 'full'
    teamEditTimeFrom.value = availability.timeFrom || '00:00'
    teamEditTimeTo.value = availability.timeTo || '00:00'
    teamEditNote.value = availability.note || ''
  }

  isTeamAvailabilityEditOpen.value = true
}

const closeTeamAvailabilityEdit = () => {
  editingTeamEmployee.value = null
  isTeamAvailabilityEditOpen.value = false
}

const closeManagerCoverageFeedback = () => {
  managerCoverageFeedbackModal.value =
    createEmptyManagerCoverageFeedbackModal()
}

const getManagerCoverageFeedback = (
  employee,
  dateKey
) => {
  const currentAvailability =
    teamAvailabilityRecords.value[employee.id] || null

  const currentType =
    currentAvailability?.type || 'full'

  const currentTimeFrom = currentType === 'partial'
    ? currentAvailability?.timeFrom || '00:00'
    : null

  const currentTimeTo = currentType === 'partial'
    ? currentAvailability?.timeTo || '00:00'
    : null

  const proposedType =
    teamEditAvailabilityType.value

  const proposedTimeFrom = proposedType === 'partial'
    ? teamEditTimeFrom.value
    : null

  const proposedTimeTo = proposedType === 'partial'
    ? teamEditTimeTo.value
    : null

  const changesAvailabilityRules =
    proposedType !== currentType ||
    proposedTimeFrom !== currentTimeFrom ||
    proposedTimeTo !== currentTimeTo

  if (!changesAvailabilityRules) {
    return null
  }

  const currentCoverage = evaluateDayCoverage(
    dateKey,
    teamAvailabilityRecords.value
  )

  const proposedAvailability = {
    type: proposedType,
    timeFrom: proposedTimeFrom,
    timeTo: proposedTimeTo,
    note: teamEditNote.value.trim()
  }

  const proposedCoverage = evaluateDayCoverage(
    dateKey,
    {
      ...teamAvailabilityRecords.value,
      [employee.id]: proposedAvailability
    }
  )

  return buildManagerAvailabilityFeedbackPresentation([
    evaluateManagerAvailabilityFeedback({
      dateKey,
      dateLabel: formatCompactDateKey(dateKey),
      currentCoverage,
      proposedCoverage
    })
  ])
}

const confirmManagerAvailabilitySave = async () => {
  const saveSource =
    managerCoverageFeedbackModal.value.saveSource

  closeManagerCoverageFeedback()

  if (saveSource === 'employee') {
    await saveEmployeeViewAsManager(true)
    return
  }

  await saveTeamAvailability(true)
}


const saveTeamAvailability = async (
  ignoreCoverageWarning = false,
  retryCount = 0
) => {
  if (isSavingTeamAvailability.value) return

    if (!hasTeamAvailabilityChanges.value) {
    closeTeamAvailabilityEdit()

    showSaveResultModal(
      'success',
      'Nie wprowadzono żadnych zmian'
    )

    return
  }

  const restaurantId = availabilityRestaurantId.value
  const employee = editingTeamEmployee.value
  const dateKey = selectedDateKey.value

  if (!restaurantId || !employee || !dateKey) {
    showSaveResultModal(
      'error',
      'Brakuje danych potrzebnych do zapisu'
    )
    return
  }

  if (
    teamEditAvailabilityType.value === 'partial' &&
    teamEditTimeFrom.value === teamEditTimeTo.value
  ) {
    showSaveResultModal(
  'error',
  'Wybierz różne godziny rozpoczęcia i zakończenia.',
  2000
)
    return
  }

  if (!ignoreCoverageWarning) {
    const feedback = getManagerCoverageFeedback(
      employee,
      dateKey
    )

    if (feedback) {
      managerCoverageFeedbackModal.value = {
        visible: true,
        ...feedback,
        saveSource: 'team'
      }

      return
    }
  }

  isSavingTeamAvailability.value = true

  try {
    const expectedVersions =
      await fetchAvailabilityDayVersions(
        restaurantId,
        [dateKey]
      )

    const currentTeamAvailability =
      await fetchTeamAvailabilityRecordsForDay(dateKey)

    const availabilityPeriod =
      getPeriodForDateKey(dateKey)

    const currentAvailability =
      currentTeamAvailability[employee.id] || null

    const employeeEntry =
      currentAvailability?.employeeEntry || null

    const managerWrite = buildManagerAvailabilityWrite({
      employeeId: employee.id,
      dateKey,
      periodId: availabilityPeriod?.id || null,
      type: teamEditAvailabilityType.value,
      timeFrom: teamEditTimeFrom.value,
      timeTo: teamEditTimeTo.value,
      note: teamEditNote.value.trim(),
      editorId: teamAvailabilityEditor.value.id,
      editorName: teamAvailabilityEditor.value.name,
      enteredAt: serverTimestamp(),
      employeeEntry
    })

    const availabilityRef = doc(
      db,
      'users',
      restaurantId,
      'grafik_dyspozycyjnosc',
      managerWrite.documentId
    )

    await commitAvailabilityMutations({
      restaurantId,
      dateKeys: [dateKey],
      expectedVersions,
      mutations: [{
        type: 'set',
        ref: availabilityRef,
        data: managerWrite.data
      }]
    })

    await loadTeamAvailabilityForDay(dateKey)

    closeTeamAvailabilityEdit()

    showSaveResultModal(
      'success',
      'Zapisano zmianę dyspozycyjności'
    )
  } catch (error) {
    if (
      isAvailabilityDayConflict(error) &&
      retryCount < 1
    ) {
      isSavingTeamAvailability.value = false

      await loadTeamAvailabilityForDay(dateKey)
      await saveTeamAvailability(false, retryCount + 1)
      return
    }

    console.error(
      'Błąd zapisu edycji dyspozycyjności:',
      error
    )

    showSaveResultModal(
      'error',
      isAvailabilityDayConflict(error)
        ? 'Dane tego dnia zmieniły się ponownie. Spróbuj zapisać jeszcze raz.'
        : 'Nie udało się zapisać zmiany'
    )
  } finally {
    isSavingTeamAvailability.value = false
  }
}


const restoreEmployeeAvailability = async (
  employeeId,
  dateKey,
  employeeEntry,
  retryCount = 0
) => {
  if (
    isSavingTeamAvailability.value ||
    !employeeId ||
    !dateKey ||
    !employeeEntry
  ) {
    return
  }

  const restaurantId = availabilityRestaurantId.value

  if (!restaurantId) {
    showSaveResultModal(
      'error',
      'Nie udało się rozpoznać restauracji.',
      2000
    )
    return
  }

  isSavingTeamAvailability.value = true

  try {
    const expectedVersions =
      await fetchAvailabilityDayVersions(
        restaurantId,
        [dateKey]
      )

    const currentTeamAvailability =
      await fetchTeamAvailabilityRecordsForDay(dateKey)

    const restoredEmployeeEntry =
      currentTeamAvailability[employeeId]
        ?.employeeEntry || employeeEntry

    const availabilityRef = doc(
      db,
      'users',
      restaurantId,
      'grafik_dyspozycyjnosc',
      getAvailabilityDocumentId(employeeId, dateKey)
    )

    const availabilityData = {
      employeeId,
      date: dateKey,

      type: restoredEmployeeEntry.type,
      timeFrom:
        restoredEmployeeEntry.type === 'partial'
          ? restoredEmployeeEntry.timeFrom
          : null,
      timeTo:
        restoredEmployeeEntry.type === 'partial'
          ? restoredEmployeeEntry.timeTo
          : null,
      note: restoredEmployeeEntry.note || '',

      effectiveSource: 'employee',
      employeeEntry: restoredEmployeeEntry,

      updatedAt: serverTimestamp()
    }

    await commitAvailabilityMutations({
      restaurantId,
      dateKeys: [dateKey],
      expectedVersions,
      mutations: [
        {
          type: 'set',
          ref: availabilityRef,
          data: availabilityData
        }
      ]
    })

    showAvailabilityAdditionalInfo.value = false

    if (selectedViewMode.value === 'all') {
      await loadTeamAvailabilityForDay(dateKey)
    } else {
      await loadAvailability()
      loadAvailabilityIntoForm(dateKey)
    }

    showSaveResultModal(
      'success',
      'Przywrócono wersję pracownika'
    )
  } catch (error) {
    if (
      isAvailabilityDayConflict(error) &&
      retryCount < 1
    ) {
      isSavingTeamAvailability.value = false

      if (selectedViewMode.value === 'all') {
        await loadTeamAvailabilityForDay(dateKey)
      } else {
        await loadAvailability()
      }

      await restoreEmployeeAvailability(
        employeeId,
        dateKey,
        employeeEntry,
        retryCount + 1
      )

      return
    }

    console.error(
      'Błąd przywracania wersji pracownika:',
      error
    )

    showSaveResultModal(
      'error',
      isAvailabilityDayConflict(error)
        ? 'Dane tego dnia zmieniły się ponownie. Spróbuj przywrócić wersję jeszcze raz.'
        : 'Nie udało się przywrócić wersji pracownika',
      2000
    )
  } finally {
    isSavingTeamAvailability.value = false
  }
}


const getEmployeeViewManagerCoverageFeedback = async (
  employee,
  selectedDates
) => {
  const feedbacks = []

  for (const dateKey of selectedDates) {
    const currentTeamAvailability =
      await fetchTeamAvailabilityRecordsForDay(dateKey)

    const currentAvailability =
      currentTeamAvailability[employee.id] || null

    const currentType =
      currentAvailability?.type || 'full'

    const currentTimeFrom = currentType === 'partial'
      ? currentAvailability?.timeFrom || '00:00'
      : null

    const currentTimeTo = currentType === 'partial'
      ? currentAvailability?.timeTo || '00:00'
      : null

    const proposedType =
      selectedAvailabilityType.value

    const proposedTimeFrom = proposedType === 'partial'
      ? availabilityTimeFrom.value
      : null

    const proposedTimeTo = proposedType === 'partial'
      ? availabilityTimeTo.value
      : null

    const changesAvailabilityRules =
      proposedType !== currentType ||
      proposedTimeFrom !== currentTimeFrom ||
      proposedTimeTo !== currentTimeTo

    if (!changesAvailabilityRules) {
      continue
    }

    const currentCoverage = evaluateDayCoverage(
      dateKey,
      currentTeamAvailability
    )

    const proposedCoverage = evaluateDayCoverage(
      dateKey,
      {
        ...currentTeamAvailability,
        [employee.id]: {
          type: proposedType,
          timeFrom: proposedTimeFrom,
          timeTo: proposedTimeTo,
          note: availabilityNote.value.trim()
        }
      }
    )

    feedbacks.push(evaluateManagerAvailabilityFeedback({
      dateKey,
      dateLabel: formatCompactDateKey(dateKey),
      currentCoverage,
      proposedCoverage
    }))
  }

  return buildManagerAvailabilityFeedbackPresentation(feedbacks)
}

const saveEmployeeViewAsManager = async (
  ignoreCoverageWarning = false,
  retryCount = 0
) => {
  const employee = selectedAvailabilityEmployee.value
  const selectedDates = datesSelectedForAvailability.value

  if (!employee || selectedDates.length === 0) {
    showSaveResultModal(
      'error',
      'Brakuje danych potrzebnych do zapisu'
    )
    return
  }

  if (
    selectedAvailabilityType.value === 'partial' &&
    availabilityTimeFrom.value === availabilityTimeTo.value
  ) {
    showSaveResultModal(
      'error',
      'Wybierz różne godziny rozpoczęcia i zakończenia.',
      2000
    )
    return
  }

  if (!ignoreCoverageWarning) {
    const feedback =
      await getEmployeeViewManagerCoverageFeedback(
        employee,
        selectedDates
      )

    if (feedback) {
      managerCoverageFeedbackModal.value = {
        visible: true,
        ...feedback,
        saveSource: 'employee'
      }

      return
    }
  }

  isSavingAvailability.value = true

  try {
    const restaurantId = availabilityRestaurantId.value
    const expectedVersions =
      await fetchAvailabilityDayVersions(
        restaurantId,
        selectedDates
      )

    const currentTeamSnapshots = await Promise.all(
      selectedDates.map(dateKey => {
        return fetchTeamAvailabilityRecordsForDay(dateKey)
      })
    )

    const currentTeamAvailabilityByDate =
      selectedDates.reduce((records, dateKey, index) => {
        records[dateKey] = currentTeamSnapshots[index]
        return records
      }, {})

    const mutations = []
    const changedDateKeys = []
    let changedDatesCount = 0

    selectedDates.forEach(dateKey => {
      const availabilityPeriod =
        getPeriodForDateKey(dateKey)

      const currentAvailability =
        (
          currentTeamAvailabilityByDate[dateKey] || {}
        )[employee.id] || null

        const currentType =
  currentAvailability?.type || 'full'

const currentTimeFrom =
  currentType === 'partial'
    ? currentAvailability?.timeFrom || '00:00'
    : null

const currentTimeTo =
  currentType === 'partial'
    ? currentAvailability?.timeTo || '00:00'
    : null

const newTimeFrom =
  selectedAvailabilityType.value === 'partial'
    ? availabilityTimeFrom.value
    : null

const newTimeTo =
  selectedAvailabilityType.value === 'partial'
    ? availabilityTimeTo.value
    : null

const hasChanges =
  selectedAvailabilityType.value !== currentType ||
  newTimeFrom !== currentTimeFrom ||
  newTimeTo !== currentTimeTo ||
  availabilityNote.value.trim() !==
    (currentAvailability?.note || '').trim()

if (!hasChanges) {
  return
}

changedDatesCount += 1
changedDateKeys.push(dateKey)

      const employeeEntry =
  currentAvailability?.employeeEntry || null

      const managerWrite = buildManagerAvailabilityWrite({
        employeeId: employee.id,
        dateKey,
        periodId: availabilityPeriod?.id || null,
        type: selectedAvailabilityType.value,
        timeFrom: availabilityTimeFrom.value,
        timeTo: availabilityTimeTo.value,
        note: availabilityNote.value.trim(),
        editorId: teamAvailabilityEditor.value.id,
        editorName: teamAvailabilityEditor.value.name,
        enteredAt: serverTimestamp(),
        employeeEntry
      })

      const availabilityRef = doc(
        db,
        'users',
        restaurantId,
        'grafik_dyspozycyjnosc',
        managerWrite.documentId
      )

      mutations.push({
        type: 'set',
        ref: availabilityRef,
        data: managerWrite.data
      })
    })

    if (changedDatesCount === 0) {
  showSaveResultModal(
    'success',
    'Nie wprowadzono żadnych zmian'
  )

  return
}

    await commitAvailabilityMutations({
      restaurantId,
      dateKeys: changedDateKeys,
      expectedVersions,
      mutations
    })

    await loadAvailability()

    if (selectedDateKey.value) {
      loadAvailabilityIntoForm(
        selectedDateKey.value
      )
    }

    if (selectedDates.length > 1) {
      isMultiSelectMode.value = false
      selectedDateKeys.value = []
    }

    showSaveResultModal(
      'success',
      selectedDates.length === 1
        ? 'Zapisano zmianę dyspozycyjności'
        : `Zapisano zmiany dla ${selectedDates.length} dni`
    )
  } catch (error) {
    if (
      isAvailabilityDayConflict(error) &&
      retryCount < 1
    ) {
      isSavingAvailability.value = false

      await loadAvailability()
      await saveEmployeeViewAsManager(
        false,
        retryCount + 1
      )

      return
    }

    console.error(
      'Błąd zapisu dyspozycyjności przez managera:',
      error
    )

    showSaveResultModal(
      'error',
      isAvailabilityDayConflict(error)
        ? 'Dane jednego z dni zmieniły się ponownie. Spróbuj zapisać jeszcze raz.'
        : 'Nie udało się zapisać zmiany'
    )
  } finally {
    isSavingAvailability.value = false
  }
}



const toggleTeamEmployeeDetails = (employeeId) => {
  expandedTeamEmployeeId.value =
    expandedTeamEmployeeId.value === employeeId
      ? null
      : employeeId
}

const fetchTeamAvailabilityRecordsForDay = async (
  dateKey
) => {
  const restaurantId = availabilityRestaurantId.value

  if (
    !restaurantId ||
    !dateKey ||
    !canManageSchedule.value
  ) {
    return {}
  }

  const teamQuery = query(
    collection(
      db,
      'users',
      restaurantId,
      'grafik_dyspozycyjnosc'
    ),
    where('date', '==', dateKey)
  )

  const snapshot = await getDocs(teamQuery)

  return snapshot.docs.reduce(
    (records, documentSnapshot) => {
      const data = documentSnapshot.data()

      if (data.employeeId) {
        records[data.employeeId] = {
          id: documentSnapshot.id,
          ...data
        }
      }

      return records
    },
    {}
  )
}

const stopTeamAvailabilityListener = () => {
  teamAvailabilityListenerSlot.stop()
}

const stopMonthAvailabilityListener = () => {
  monthAvailabilityListenerSlot.stop()
}

const loadMonthAvailability = () => {
  const restaurantId = availabilityRestaurantId.value

  stopMonthAvailabilityListener()
  monthAvailabilityRecords.value = {}

  if (
    !restaurantId ||
    !canManageSchedule.value ||
    selectedViewMode.value !== 'all'
  ) {
    return
  }

  const monthStart = formatDateKey(
    new Date(
      displayedMonth.value.getFullYear(),
      displayedMonth.value.getMonth(),
      1
    )
  )

  const monthEnd = formatDateKey(
    new Date(
      displayedMonth.value.getFullYear(),
      displayedMonth.value.getMonth() + 1,
      0
    )
  )

  const monthQuery = query(
    collection(
      db,
      'users',
      restaurantId,
      'grafik_dyspozycyjnosc'
    ),
    where('date', '>=', monthStart),
    where('date', '<=', monthEnd)
  )

  const listener = monthAvailabilityListenerSlot.begin()
  const listenerRevision = listener.revision
  const managerAccessAtStart = canManageSchedule.value

  const unsubscribe = onSnapshot(
    monthQuery,
    snapshot => {
      if (
        !monthAvailabilityListenerSlot.isCurrent(listener) ||
        shouldIgnoreScheduleListenerCallback({
          listenerRevision,
          currentRevision:
            monthAvailabilityListenerSlot.getRevision(),
          managerAccessRequired: true,
          managerAccessAtStart,
          hasManagerAccess: canManageSchedule.value
        }) ||
        selectedViewMode.value !== 'all' ||
        restaurantId !== availabilityRestaurantId.value
      ) {
        return
      }

      monthAvailabilityListenerSlot.markSnapshotDelivered(listener)
      const recordsByDate = {}

      snapshot.docs.forEach(documentSnapshot => {
        const data = documentSnapshot.data()

        if (!data.date || !data.employeeId) {
          return
        }

        if (!recordsByDate[data.date]) {
          recordsByDate[data.date] = {}
        }

        recordsByDate[data.date][data.employeeId] = {
          id: documentSnapshot.id,
          ...data
        }
      })

      monthAvailabilityRecords.value = recordsByDate
    },
    error => {
      if (shouldIgnoreScheduleListenerError({
        listener,
        isCurrentListener: monthAvailabilityListenerSlot.isCurrent,
        managerAccessRequired: true,
        managerAccessAtStart,
        error
      })) {
        monthAvailabilityListenerSlot.finish(listener)
        return
      }

      console.error(
        'Błąd pobierania statusów obsady miesiąca:',
        error
      )

      monthAvailabilityRecords.value = {}
      monthAvailabilityListenerSlot.finish(listener)
    }
  )
  monthAvailabilityListenerSlot.attach(listener, unsubscribe)
}

const loadTeamAvailabilityForDay = async (dateKey) => {
  const restaurantId = availabilityRestaurantId.value

  stopTeamAvailabilityListener()

  if (
    !restaurantId ||
    !dateKey ||
    !canManageSchedule.value ||
    selectedViewMode.value !== 'all'
  ) {
    teamAvailabilityRecords.value = {}
    return
  }

  isLoadingTeamAvailability.value = true

  const teamQuery = query(
    collection(
      db,
      'users',
      restaurantId,
      'grafik_dyspozycyjnosc'
    ),
    where('date', '==', dateKey)
  )

  const listener = teamAvailabilityListenerSlot.begin()
  const listenerRevision = listener.revision
  const managerAccessAtStart = canManageSchedule.value

  return new Promise((resolve, reject) => {
    let isFirstSnapshot = true

    const unsubscribe = onSnapshot(
      teamQuery,
      snapshot => {
        if (
          !teamAvailabilityListenerSlot.isCurrent(listener) ||
          shouldIgnoreScheduleListenerCallback({
            listenerRevision,
            currentRevision:
              teamAvailabilityListenerSlot.getRevision(),
            managerAccessRequired: true,
            managerAccessAtStart,
            hasManagerAccess: canManageSchedule.value
          }) ||
          selectedViewMode.value !== 'all' ||
          restaurantId !== availabilityRestaurantId.value
        ) {
          if (isFirstSnapshot) {
            isFirstSnapshot = false
            if (teamAvailabilityListenerSlot.isCurrent(listener)) {
              isLoadingTeamAvailability.value = false
            }
            resolve()
          }
          return
        }

        teamAvailabilityListenerSlot.markSnapshotDelivered(listener)
        teamAvailabilityRecords.value =
          snapshot.docs.reduce(
            (records, documentSnapshot) => {
              const data = documentSnapshot.data()

              if (data.employeeId) {
                records[data.employeeId] = {
                  id: documentSnapshot.id,
                  ...data
                }
              }

              return records
            },
            {}
          )

        isLoadingTeamAvailability.value = false

        if (isFirstSnapshot) {
          isFirstSnapshot = false
          resolve()
        }
      },
      error => {
        if (shouldIgnoreScheduleListenerError({
          listener,
          isCurrentListener: teamAvailabilityListenerSlot.isCurrent,
          managerAccessRequired: true,
          managerAccessAtStart,
          error
        })) {
          if (isFirstSnapshot) {
            isFirstSnapshot = false
            if (teamAvailabilityListenerSlot.isCurrent(listener)) {
              isLoadingTeamAvailability.value = false
            }
            resolve()
          }
          teamAvailabilityListenerSlot.finish(listener)
          return
        }

        console.error(
          'Błąd pobierania dyspozycyjności zespołu:',
          error
        )

        teamAvailabilityRecords.value = {}
        isLoadingTeamAvailability.value = false
        teamAvailabilityListenerSlot.finish(listener)

        if (isFirstSnapshot) {
          isFirstSnapshot = false
          reject(error)
        }
      }
    )
    teamAvailabilityListenerSlot.attach(listener, unsubscribe)
  })
}
const stopAvailabilityListener = () => {
  ownAvailabilityListenerSlot.stop()
}

const loadAvailability = async () => {
  const restaurantId = availabilityRestaurantId.value
  const employeeId = availabilityEmployeeId.value

  stopAvailabilityListener()

  if (!restaurantId || !employeeId) {
    availabilityRecords.value = {}
    return
  }

  isLoadingAvailability.value = true

  const availabilityQuery = query(
    collection(
      db,
      'users',
      restaurantId,
      'grafik_dyspozycyjnosc'
    ),
    where('employeeId', '==', employeeId)
  )

  const listener = ownAvailabilityListenerSlot.begin()
  const listenerRevision = listener.revision
  const managerAccessRequired = employeeId !== loggedEmployeeId.value
  const managerAccessAtStart = canManageSchedule.value

  return new Promise(resolve => {
    let isFirstSnapshot = true

    const unsubscribe = onSnapshot(
      availabilityQuery,
      snapshot => {
        if (
          !ownAvailabilityListenerSlot.isCurrent(listener) ||
          shouldIgnoreScheduleListenerCallback({
            listenerRevision,
            currentRevision:
              ownAvailabilityListenerSlot.getRevision(),
            managerAccessRequired,
            managerAccessAtStart,
            hasManagerAccess: canManageSchedule.value
          }) ||
          restaurantId !== availabilityRestaurantId.value ||
          employeeId !== availabilityEmployeeId.value ||
          selectedViewMode.value === 'all'
        ) {
          if (isFirstSnapshot) {
            isFirstSnapshot = false
            if (ownAvailabilityListenerSlot.isCurrent(listener)) {
              isLoadingAvailability.value = false
            }
            resolve()
          }
          return
        }

        ownAvailabilityListenerSlot.markSnapshotDelivered(listener)
        availabilityRecords.value =
          snapshot.docs.reduce(
            (records, documentSnapshot) => {
              const data = documentSnapshot.data()

              if (data.date) {
                records[data.date] = {
                  id: documentSnapshot.id,
                  ...data
                }
              }

              return records
            },
            {}
          )

        isLoadingAvailability.value = false

        if (isFirstSnapshot) {
          isFirstSnapshot = false
          resolve()
        }
      },
      error => {
        if (shouldIgnoreScheduleListenerError({
          listener,
          isCurrentListener: ownAvailabilityListenerSlot.isCurrent,
          managerAccessRequired,
          managerAccessAtStart,
          error
        })) {
          if (isFirstSnapshot) {
            isFirstSnapshot = false
            if (ownAvailabilityListenerSlot.isCurrent(listener)) {
              isLoadingAvailability.value = false
            }
            resolve()
          }
          ownAvailabilityListenerSlot.finish(listener)
          return
        }

        console.error(
          'Błąd nasłuchiwania dyspozycyjności:',
          error
        )

        availabilityRecords.value = {}
        isLoadingAvailability.value = false
        ownAvailabilityListenerSlot.finish(listener)

        if (isFirstSnapshot) {
          isFirstSnapshot = false
          resolve()
        }
      }
    )
    ownAvailabilityListenerSlot.attach(listener, unsubscribe)
  })
}

const clearManagerScheduleAvailabilityData = () => {
  stopTeamAvailabilityListener()
  stopMonthAvailabilityListener()
  employeesStore.clearSensitiveData()
  positionsStore.clearSensitiveData()
  demandModelsStore.clearSensitiveData()
  teamAvailabilityRecords.value = {}
  monthAvailabilityRecords.value = {}
  expandedTeamEmployeeId.value = null
  selectedTeamEmployeeFilter.value = ''
  selectedPositionFilter.value = ''
  isDemandDetailsExpanded.value = false
  isTeamAvailabilityEditOpen.value = false
  editingTeamEmployee.value = null
  managerCoverageFeedbackModal.value =
    createEmptyManagerCoverageFeedbackModal()
  isLoadingTeamAvailability.value = false
}

const synchronizeScheduleAvailabilityAccess = async () => {
  if (!isAvailabilityViewMounted) {
    return
  }

  const revision = ++scheduleAccessRevision
  const accessPlan = getScheduleAvailabilityAccessPlan({
    canManageSchedule: canManageSchedule.value
  })

  if (!accessPlan.loadTeamAvailability) {
    const wasListeningToAnotherEmployee = Boolean(
      availabilityEmployeeId.value &&
      availabilityEmployeeId.value !== loggedEmployeeId.value
    )

    if (wasListeningToAnotherEmployee) {
      stopAvailabilityListener()
      availabilityRecords.value = {}
      isLoadingAvailability.value = false
    }

    const selection = normalizeAvailabilitySelectionForAccess({
      canManageSchedule: false,
      selectedViewMode: selectedViewMode.value,
      loggedEmployeeId: loggedEmployeeId.value
    })

    clearManagerScheduleAvailabilityData()
    selectedViewMode.value = selection.selectedViewMode
    selectedEmployeeId.value = selection.selectedEmployeeId
    return
  }

  await Promise.all([
    employeesStore.fetchEmployees(),
    positionsStore.fetchPositions(),
    demandModelsStore.fetchModels()
  ])

  if (
    revision !== scheduleAccessRevision ||
    !isAvailabilityViewMounted ||
    !canManageSchedule.value
  ) {
    return
  }

  if (selectedViewMode.value === 'all') {
    loadMonthAvailability()
  }
}

watch(
  canManageSchedule,
  async () => {
    if (!isAvailabilityViewMounted) {
      return
    }

    await synchronizeScheduleAvailabilityAccess()
  },
  { flush: 'sync' }
)


const getAvailabilityForDay = (day) => {
  if (!day) return null

  return availabilityRecords.value[formatDateKey(day)] || null
}

const loadAvailabilityIntoForm = (dateKey) => {
  const record = availabilityRecords.value[dateKey]

  if (!record) {
    selectedAvailabilityType.value = 'full'
    availabilityTimeFrom.value = '00:00'
    availabilityTimeTo.value = '00:00'
    availabilityNote.value = ''
    return
  }

  selectedAvailabilityType.value = record.type || 'full'
  availabilityTimeFrom.value = record.timeFrom || '00:00'
  availabilityTimeTo.value = record.timeTo || '00:00'
  availabilityNote.value = record.note || ''
}





watch(
  availabilityEmployeeId,
  async () => {
    await loadAvailability()

    if (
      selectedDateKey.value &&
      selectedViewMode.value !== 'all'
    ) {
      loadAvailabilityIntoForm(
        selectedDateKey.value
      )
    }
  },
  { immediate: true }
)

const getEmployeeAvailabilitySaveErrorMessage = error => {
  const backendCode = error?.details?.code
  const dates = Array.isArray(error?.details?.dates)
    ? error.details.dates
        .filter(dateKey => typeof dateKey === 'string')
        .map(formatCompactDateKey)
    : []

  if (backendCode === 'availability-coverage-would-worsen') {
    const datesMessage = dates.length > 0
      ? ` Problematyczne daty: ${dates.join(', ')}.`
      : ''

    return (
      'Nie możesz zapisać tej dyspozycji, ponieważ pogorszyłaby ' +
      `możliwość zapewnienia obsady.${datesMessage} Skontaktuj się z managerem.`
    )
  }

  if (backendCode === 'availability-day-not-editable') {
    return 'Co najmniej jeden wybrany dzień nie jest już otwarty do wprowadzania dyspozycji.'
  }

  if (error?.code === 'functions/permission-denied') {
    return 'Ta sesja lub urządzenie nie ma już dostępu do zapisu dyspozycji.'
  }

  if (
    error?.code === 'functions/unavailable' ||
    error?.code === 'functions/deadline-exceeded'
  ) {
    return 'Nie udało się połączyć z bezpiecznym zapisem dyspozycji. Spróbuj ponownie.'
  }

  return 'Nie udało się bezpiecznie zapisać dyspozycji. Spróbuj ponownie.'
}

const saveAvailability = async () => {
  if (isSavingAvailability.value) return

  if (isManagerEditingEmployee.value) {
    await saveEmployeeViewAsManager()
    return
  }

  const restaurantId = availabilityRestaurantId.value
  const employeeId = availabilityEmployeeId.value
  const selectedDates = datesSelectedForAvailability.value

  if (!restaurantId) {
    alert('Nie udało się rozpoznać restauracji.')
    return
  }

  if (!employeeId) {
    alert('Nie udało się rozpoznać pracownika.')
    return
  }

  if (selectedDates.length === 0) {
    alert('Wybierz co najmniej jeden dzień.')
    return
  }

  const closedDate = canManageSchedule.value
    ? null
    : selectedDates.find(
        dateKey =>
          !getEditablePeriodForDateKey(dateKey)
      )

  if (closedDate) {
    showSaveResultModal(
      'error',
      'Co najmniej jeden wybrany dzień nie jest już otwarty do wprowadzania dyspozycji.',
      3000
    )

    return
  }

  if (
    selectedAvailabilityType.value === 'partial' &&
    availabilityTimeFrom.value === availabilityTimeTo.value
  ) {
    showSaveResultModal(
  'error',
  'Wybierz różne godziny rozpoczęcia i zakończenia.',
  2000
)
    return
  }

  isSavingAvailability.value = true

  try {
    const managerEditorNames = new Set()

    selectedDates.forEach(dateKey => {
      const currentAvailability =
        availabilityRecords.value[dateKey] || null

      const existingManagerEntry =
        currentAvailability?.managerEntry || null

      if (existingManagerEntry?.enteredByName) {
        managerEditorNames.add(
          existingManagerEntry.enteredByName
        )
      }
    })

    await saveEmployeeAvailability({
      restaurantId,
      entries: selectedDates.map(dateKey => ({
        date: dateKey,
        type: selectedAvailabilityType.value,
        timeFrom: availabilityTimeFrom.value,
        timeTo: availabilityTimeTo.value,
        note: availabilityNote.value.trim()
      }))
    })

    await loadAvailability()

    if (
      selectedDateKey.value &&
      selectedViewMode.value !== 'all'
    ) {
      loadAvailabilityIntoForm(
        selectedDateKey.value
      )
    }

    if (selectedDates.length > 1) {
      isMultiSelectMode.value = false
      selectedDateKeys.value = []

      selectedAvailabilityType.value = 'full'
      availabilityTimeFrom.value = '00:00'
      availabilityTimeTo.value = '00:00'
      availabilityNote.value = ''
    }

        if (managerEditorNames.size > 0) {
      const editorNames =
        [...managerEditorNames].join(', ')

      showSaveResultModal(
        'success',
        managerEditorNames.size === 1
          ? `Twoja deklaracja została zapisana, ale nadal obowiązuje dyspozycja ustawiona przez: ${editorNames}. Skontaktuj się z tą osobą, jeśli potrzebujesz zmiany.`
          : `Twoja deklaracja została zapisana, ale dla części dni nadal obowiązują dyspozycje osób zarządzających: ${editorNames}.`,
        5000,
        true
      )
    } else {
      showSaveResultModal(
        'success',
        selectedDates.length === 1
          ? 'Zapisano dyspozycyjność'
          : `Zapisano dyspozycyjność dla ${selectedDates.length} dni`
      )
    }
  } catch (error) {
    console.error(
      'Błąd bezpiecznego zapisu dyspozycyjności:',
      String(error?.code || 'unknown')
    )

    showSaveResultModal(
      'error',
      getEmployeeAvailabilitySaveErrorMessage(error),
      6000,
      true
    )
  } finally {
    isSavingAvailability.value = false
  }
}

 




const selectedAvailabilityType = ref('full')
const availabilityTimeFrom = ref('00:00')
const availabilityTimeTo = ref('00:00')
const showAvailabilityTimePickerModal = ref(false)
const availabilityTimePickerTarget = ref(null)

const selectedHour = ref('00')
const selectedMinute = ref('00')

const hours = Array.from(
  { length: 24 },
  (_, index) => String(index).padStart(2, '0')
)

const minutes = Array.from(
  { length: 60 },
  (_, index) => String(index).padStart(2, '0')
)

const openAvailabilityTimePicker = (target) => {
  availabilityTimePickerTarget.value = target

  let currentTime = '00:00'

  if (target === 'from') {
    currentTime = availabilityTimeFrom.value
  }

  if (target === 'to') {
    currentTime = availabilityTimeTo.value
  }

  if (target === 'team-from') {
    currentTime = teamEditTimeFrom.value
  }

  if (target === 'team-to') {
    currentTime = teamEditTimeTo.value
  }

  const [hour = '00', minute = '00'] =
    currentTime.split(':')

  selectedHour.value = hour
  selectedMinute.value = minute

  showAvailabilityTimePickerModal.value = true
}

const closeAvailabilityTimePicker = () => {
  showAvailabilityTimePickerModal.value = false
  availabilityTimePickerTarget.value = null
}

const applyAvailabilityTime = () => {
  const selectedTime =
    `${selectedHour.value}:${selectedMinute.value}`

  if (availabilityTimePickerTarget.value === 'from') {
    availabilityTimeFrom.value = selectedTime
  }

  if (availabilityTimePickerTarget.value === 'to') {
    availabilityTimeTo.value = selectedTime
  }

  if (availabilityTimePickerTarget.value === 'team-from') {
    teamEditTimeFrom.value = selectedTime
  }

  if (availabilityTimePickerTarget.value === 'team-to') {
    teamEditTimeTo.value = selectedTime
  }

  closeAvailabilityTimePicker()
}
const availabilityNote = ref('')
const availabilityNoteMaxLength = 60
const showAvailabilityAdditionalInfo = ref(false)
const selectedAvailabilityRecord = computed(() => {
  if (!selectedDateKey.value) {
    return null
  }

  return availabilityRecords.value[selectedDateKey.value] || null
})

const doesAvailabilityFormMatchRecord = (record) => {
  const recordType = record?.type || 'full'

  const recordTimeFrom = recordType === 'partial'
    ? record?.timeFrom || '00:00'
    : null

  const recordTimeTo = recordType === 'partial'
    ? record?.timeTo || '00:00'
    : null

  const formTimeFrom =
    selectedAvailabilityType.value === 'partial'
      ? availabilityTimeFrom.value
      : null

  const formTimeTo =
    selectedAvailabilityType.value === 'partial'
      ? availabilityTimeTo.value
      : null

  return (
    selectedAvailabilityType.value === recordType &&
    formTimeFrom === recordTimeFrom &&
    formTimeTo === recordTimeTo &&
    availabilityNote.value.trim() ===
      (record?.note || '').trim()
  )
}

watch(
  selectedAvailabilityRecord,
  (newRecord, previousRecord) => {
    if (
      selectedViewMode.value === 'all' ||
      !selectedDateKey.value ||
      isMultiSelectMode.value ||
      !doesAvailabilityFormMatchRecord(previousRecord)
    ) {
      return
    }

    loadAvailabilityIntoForm(
      selectedDateKey.value
    )
  }
)


watch(
  [
    selectedDateKey,
    selectedEmployeeId,
    selectedViewMode
  ],
  () => {
    showAvailabilityAdditionalInfo.value = false
  }
)





const toggleMultiSelectMode = () => {
  isMultiSelectMode.value = !isMultiSelectMode.value

  selectedDateKey.value = null
  selectedDateKeys.value = []

  selectedAvailabilityType.value = 'full'
  availabilityTimeFrom.value = '00:00'
  availabilityTimeTo.value = '00:00'
  availabilityNote.value = ''
}

const selectCalendarDay = async (day) => {
  if (!day) return

  const dateKey = formatDateKey(day)

  const canEditDate =
    canSelectAvailabilityDate(dateKey)

  if (
    isMultiSelectMode.value &&
    !canEditDate
  ) {
    showSaveResultModal(
      'error',
      'Dyspozycje dla tego dnia nie są obecnie otwarte.',
      2500
    )

    return
  }

  if (isMultiSelectMode.value) {
    const dayIndex = selectedDateKeys.value.indexOf(dateKey)

    if (dayIndex === -1) {
      selectedDateKeys.value.push(dateKey)
    } else {
      selectedDateKeys.value.splice(dayIndex, 1)
    }

    return
  }

  if (selectedDateKey.value !== dateKey) {
    isDemandDetailsExpanded.value = false
  }
  selectedDateKey.value = dateKey

  if (selectedViewMode.value === 'all') {
    await loadTeamAvailabilityForDay(dateKey)
    return
  }

  loadAvailabilityIntoForm(dateKey)
}



const displayedMonth = ref(
  new Date(
    new Date().getFullYear(),
    new Date().getMonth(),
    1
  )
)


watch(
  displayedMonth,
  () => {
    showAvailabilityAdditionalInfo.value = false
    selectedDateKey.value = null
    isDemandDetailsExpanded.value = false
    expandedTeamEmployeeId.value = null
    stopTeamAvailabilityListener()
    teamAvailabilityRecords.value = {}

    if (selectedViewMode.value === 'all') {
      loadMonthAvailability()
    }
  }
)




const displayedMonthLabel = computed(() => {
  return new Intl.DateTimeFormat('pl-PL', {
    month: 'long',
    year: 'numeric'
  }).format(displayedMonth.value)
})

const changeMonth = (offset) => {
  displayedMonth.value = new Date(
    displayedMonth.value.getFullYear(),
    displayedMonth.value.getMonth() + offset,
    1
  )
}



const formatCompactDateKey = (dateKey) => {
  if (!dateKey) {
    return '--.--'
  }

  const [, month, day] = dateKey.split('-')

  return `${day}.${month}`
}

const getDateFromTimestamp = (timestamp) => {
  if (!timestamp) {
    return null
  }

  const date =
    typeof timestamp.toDate === 'function'
      ? timestamp.toDate()
      : new Date(timestamp)

  return Number.isNaN(date.getTime())
    ? null
    : date
}

const getWarsawDateKey = (date) => {
  const parts = new Intl.DateTimeFormat(
    'en-GB',
    {
      timeZone: 'Europe/Warsaw',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }
  ).formatToParts(date)

  const getPart = (type) => {
    return parts.find(part => part.type === type)?.value || ''
  }

  return (
    `${getPart('year')}-` +
    `${getPart('month')}-` +
    getPart('day')
  )
}

const getDaysBetweenDateKeys = (
  firstDateKey,
  secondDateKey
) => {
  const toUtcDay = (dateKey) => {
    const [year, month, day] = dateKey
      .split('-')
      .map(Number)

    return Date.UTC(year, month - 1, day)
  }

  return Math.max(
    0,
    Math.round(
      (
        toUtcDay(secondDateKey) -
        toUtcDay(firstDateKey)
      ) / 86400000
    )
  )
}

const getDemandModelName = period => {
  const modelId = period?.demandModelId
  if (!modelId) return ''

  if (period?.demandModelNameSnapshot) {
    return period.demandModelNameSnapshot
  }

  const model = demandModelsStore.models.find(
    item => item.id === modelId
  )

  return model?.name || ''
}

function formatManagerEntriesCount (count) {
  if (count === 1) return '1 wpis'

  if (
    count % 10 >= 2 &&
    count % 10 <= 4 &&
    (count % 100 < 12 || count % 100 > 14)
  ) {
    return `${count} wpisy`
  }

  return `${count} wpisów`
}

const resetManagerEntriesRemoval = () => {
  managerEntriesRemoval.value = {
    pending: false,
    error: '',
    employeeId: null,
    dateKeys: []
  }
}

const openManagerEntriesRemovalConfirmation = () => {
  if (
    !canManageSchedule.value ||
    !availabilityEmployeeId.value ||
    selectedManagerEntryDateKeys.value.length === 0
  ) {
    return
  }

  managerEntriesRemoval.value = {
    pending: false,
    error: '',
    employeeId: availabilityEmployeeId.value,
    dateKeys: [...selectedManagerEntryDateKeys.value]
  }
}

const closeManagerEntriesRemovalConfirmation = () => {
  if (managerEntriesRemoval.value.pending) return
  resetManagerEntriesRemoval()
}

const getManagerEntriesRemovalError = error => {
  if (isAvailabilityDayConflict(error)) {
    return 'Dyspozycje w zaznaczonych dniach uległy zmianie. Sprawdź je i spróbuj ponownie.'
  }

  if (error?.code === 'permission-denied') {
    return 'Nie masz uprawnień do usuwania dyspozycji managera.'
  }

  return 'Nie udało się usunąć dyspozycji managera. Spróbuj ponownie.'
}

const commitManagerEntriesRemoval = async ({
  restaurantId,
  employeeId,
  dateKeys
}) => runTransaction(db, async transaction => {
  const uniqueDateKeys = [...new Set(dateKeys)]
  const availabilityRefs = uniqueDateKeys.map(dateKey => doc(
    db,
    'users',
    restaurantId,
    'grafik_dyspozycyjnosc',
    getAvailabilityDocumentId(employeeId, dateKey)
  ))
  const versionRefs = uniqueDateKeys.map(dateKey => (
    getAvailabilityDayVersionRef(restaurantId, dateKey)
  ))
  const [availabilitySnapshots, versionSnapshots] = await Promise.all([
    Promise.all(availabilityRefs.map(ref => transaction.get(ref))),
    Promise.all(versionRefs.map(ref => transaction.get(ref)))
  ])
  const updatedAt = serverTimestamp()
  let removedCount = 0

  availabilitySnapshots.forEach((snapshot, index) => {
    if (!snapshot.exists()) return

    const entry = snapshot.data()
    if (
      entry.employeeId !== employeeId ||
      entry.date !== uniqueDateKeys[index] ||
      !entry.managerEntry
    ) {
      return
    }

    const removal = buildManagerAvailabilityRemoval({
      entry,
      updatedAt
    })

    if (removal.type === 'delete') {
      transaction.delete(availabilityRefs[index])
    } else {
      transaction.set(availabilityRefs[index], removal.data)
    }

    const currentVersion = versionSnapshots[index].exists()
      ? Number(versionSnapshots[index].data()?.version || 0)
      : 0
    transaction.set(versionRefs[index], {
      date: uniqueDateKeys[index],
      version: currentVersion + 1,
      updatedAt
    })
    removedCount += 1
  })

  return removedCount
})

const confirmManagerEntriesRemoval = async () => {
  if (managerEntriesRemoval.value.pending) return

  const restaurantId = availabilityRestaurantId.value
  const employeeId = managerEntriesRemoval.value.employeeId
  const requestedDateKeys = [
    ...new Set(managerEntriesRemoval.value.dateKeys)
  ]

  if (
    !canManageSchedule.value ||
    !restaurantId ||
    !employeeId ||
    requestedDateKeys.length === 0
  ) {
    managerEntriesRemoval.value.error =
      'Brakuje danych potrzebnych do usunięcia dyspozycji managera.'
    return
  }

  managerEntriesRemoval.value.pending = true
  managerEntriesRemoval.value.error = ''

  try {
    const removedCount = await commitManagerEntriesRemoval({
      restaurantId,
      employeeId,
      dateKeys: requestedDateKeys
    })

    if (removedCount === 0) {
      managerEntriesRemoval.value.error =
        'W zaznaczonych dniach nie ma już dyspozycji managera do usunięcia.'
      return
    }
    resetManagerEntriesRemoval()
    selectedDateKeys.value = []
    isMultiSelectMode.value = false
    await loadAvailability()

    showSaveResultModal(
      'success',
      `Usunięto ${formatManagerEntriesCount(removedCount)} managera.`
    )
  } catch (error) {
    console.error(
      'Błąd usuwania zaznaczonych dyspozycji managera:',
      error
    )
    managerEntriesRemoval.value.error =
      getManagerEntriesRemovalError(error)
  } finally {
    managerEntriesRemoval.value.pending = false
  }
}

const removeManagerAvailability = async (
  employeeId,
  dateKey,
  retryCount = 0
) => {
  if (
    isSavingTeamAvailability.value ||
    !employeeId ||
    !dateKey
  ) {
    return
  }

  const restaurantId = availabilityRestaurantId.value

  if (!restaurantId) {
    showSaveResultModal(
      'error',
      'Nie udało się rozpoznać restauracji.',
      2000
    )
    return
  }

  try {
    const expectedVersions =
      await fetchAvailabilityDayVersions(
        restaurantId,
        [dateKey]
      )

    const currentTeamAvailability =
      await fetchTeamAvailabilityRecordsForDay(dateKey)

    const currentAvailability =
      currentTeamAvailability[employeeId] || null

    if (currentAvailability?.employeeEntry) {
      await restoreEmployeeAvailability(
        employeeId,
        dateKey,
        currentAvailability.employeeEntry
      )
      return
    }

    if (!currentAvailability?.managerEntry) {
      showSaveResultModal(
        'success',
        'Blokada jest już zdjęta',
        1800
      )
      return
    }

    isSavingTeamAvailability.value = true

    const availabilityRef = doc(
      db,
      'users',
      restaurantId,
      'grafik_dyspozycyjnosc',
      getAvailabilityDocumentId(employeeId, dateKey)
    )

    await commitAvailabilityMutations({
      restaurantId,
      dateKeys: [dateKey],
      expectedVersions,
      mutations: [{ type: 'delete', ref: availabilityRef }]
    })

    showAvailabilityAdditionalInfo.value = false

    if (selectedViewMode.value === 'all') {
      await loadTeamAvailabilityForDay(dateKey)
    } else {
      await loadAvailability()
      loadAvailabilityIntoForm(dateKey)
    }

    showSaveResultModal(
      'success',
      'Usunięto dyspozycję managera i zdjęto blokadę'
    )
  } catch (error) {
    if (
      isAvailabilityDayConflict(error) &&
      retryCount < 1
    ) {
      isSavingTeamAvailability.value = false
      await removeManagerAvailability(
        employeeId,
        dateKey,
        retryCount + 1
      )
      return
    }

    console.error(
      'Błąd usuwania dyspozycji managera:',
      error
    )

    showSaveResultModal(
      'error',
      isAvailabilityDayConflict(error)
        ? 'Dane tego dnia zmieniły się ponownie. Spróbuj zdjąć blokadę jeszcze raz.'
        : 'Nie udało się usunąć dyspozycji managera',
      2500
    )
  } finally {
    isSavingTeamAvailability.value = false
  }
}

const formatDaysRemaining = (days) => {
  if (days === 1) {
    return '1 dzień'
  }

  if (
    days % 10 >= 2 &&
    days % 10 <= 4 &&
    (days % 100 < 12 || days % 100 > 14)
  ) {
    return `${days} dni`
  }

  return `${days} dni`
}

const visibleAvailabilityPeriods = computed(() => {
  const monthStart = formatDateKey(
    new Date(
      displayedMonth.value.getFullYear(),
      displayedMonth.value.getMonth(),
      1
    )
  )

  const monthEnd = formatDateKey(
    new Date(
      displayedMonth.value.getFullYear(),
      displayedMonth.value.getMonth() + 1,
      0
    )
  )

  const todayKey = getWarsawDateKey(
    new Date(periodsClock.value)
  )

  return periodsStore.periods
    .filter(period => {
      return isPeriodEffectivelyOpen(period)
    })
    .map(period => {
      const closesAtDate =
        getDateFromTimestamp(period.closesAt)

      const closesOnKey = closesAtDate
        ? getWarsawDateKey(closesAtDate)
        : todayKey

      return {
        id: period.id,
        dateFrom: period.dateFrom,
        dateTo: period.dateTo,
        isCurrentMonth:
          period.dateFrom <= monthEnd &&
          period.dateTo >= monthStart,
        name: period.name || 'Okres bez nazwy',
        modelName: getDemandModelName(period),
        dateRange:
          `${formatCompactDateKey(period.dateFrom)}–` +
          `${formatCompactDateKey(period.dateTo)}`,
        closesOn: formatCompactDateKey(closesOnKey),
        daysRemaining: getDaysBetweenDateKeys(
          todayKey,
          closesOnKey
        )
      }
    })
    .sort((periodA, periodB) => {
      const endDateComparison =
        periodB.dateTo.localeCompare(periodA.dateTo)

      if (endDateComparison !== 0) {
        return endDateComparison
      }

      return periodB.dateFrom.localeCompare(
        periodA.dateFrom
      )
    })
})



const formatDateKey = (date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')

  return `${year}-${month}-${day}`
}

const todayDateKey = new Intl.DateTimeFormat(
  'en-CA',
  {
    timeZone: 'Europe/Warsaw',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }
).format(new Date())

const isPeriodEffectivelyOpen = (period) => {
  return isAvailabilityPeriodEffectivelyOpen(period, {
    nowMs: periodsClock.value,
    todayDateKey
  })
}

const getOpenPeriodForDateKey = (dateKey) => {
  return findAvailabilityPeriodForDate({
    periods: periodsStore.periods,
    dateKey,
    isPeriodAllowed: isPeriodEffectivelyOpen
  })
}

const getPeriodForDateKey = (dateKey) => {
  return findAvailabilityPeriodForDate({
    periods: periodsStore.periods,
    dateKey
  })
}

const isDateBlockedInPeriod = (period, dateKey) => {
  return Boolean(
    period?.blockedDates?.includes(dateKey)
  )
}

const getEditablePeriodForDateKey = (dateKey) => {
  const period = getOpenPeriodForDateKey(dateKey)

  if (
    !period ||
    isDateBlockedInPeriod(period, dateKey)
  ) {
    return null
  }

  return period
}

const getShiftedDateKey = (dateKey, offset) => {
  const [year, month, day] = dateKey
    .split('-')
    .map(Number)

  return formatDateKey(
    new Date(year, month - 1, day + offset)
  )
}

const getAvailabilityPeriodClasses = (
  day,
  calendarIndex
) => {
  if (!day) {
    return {}
  }

  const dateKey = formatDateKey(day)
  const getCalendarPeriod = canManageSchedule.value
    ? getPeriodForDateKey
    : getOpenPeriodForDateKey

  const period = getCalendarPeriod(dateKey)

  if (!period) {
    return {
      'availability-period-closed': true,
      'availability-period-manager-override':
        canManageSchedule.value
    }
  }

  const columnIndex = calendarIndex % 7

  const previousPeriod =
    columnIndex > 0
      ? getCalendarPeriod(
          getShiftedDateKey(dateKey, -1)
        )
      : null

  const nextPeriod =
    columnIndex < 6
      ? getCalendarPeriod(
          getShiftedDateKey(dateKey, 1)
        )
      : null

  const startsRange =
    previousPeriod?.id !== period.id

  const endsRange =
    nextPeriod?.id !== period.id

  return {
    'availability-period-open':
      isPeriodEffectivelyOpen(period),
    'availability-period-assigned':
      canManageSchedule.value &&
      !isPeriodEffectivelyOpen(period),
    'availability-period-start': startsRange,
    'availability-period-end': endsRange,
    'availability-period-blocked':
      isDateBlockedInPeriod(period, dateKey)
  }
}

const canSelectAvailabilityDate = (dateKey) => {
  if (selectedViewMode.value === 'all') {
    return true
  }

  return canEditAvailabilityDate({
    periods: periodsStore.periods,
    dateKey,
    isManager: canManageSchedule.value,
    isEffectivelyOpen: isPeriodEffectivelyOpen
  })
}





const weekDays = [
  'Pn',
  'Wt',
  'Śr',
  'Cz',
  'Pt',
  'Sb',
  'Nd'
]

const calendarDays = computed(() => {
  const year = displayedMonth.value.getFullYear()
  const month = displayedMonth.value.getMonth()

  const firstDayOfMonth = new Date(year, month, 1)
  const lastDayOfMonth = new Date(year, month + 1, 0)

  const firstWeekDay =
    (firstDayOfMonth.getDay() + 6) % 7

  const days = []

  for (let i = 0; i < firstWeekDay; i += 1) {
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





const activeEmployees = computed(() => {
  return [...(employeesStore.employees || [])]
    .filter(employee => employee.aktywny !== false)
    .sort(compareEmployeeSelectItems)
})

const availabilityEmployeeOptions = computed(() => (
  buildEmployeeSelectOptions(activeEmployees.value)
))

const teamEmployeeFilterOptions = computed(() => [
  { value: '', label: 'Wszyscy', searchTerms: ['wszyscy'] },
  ...availabilityEmployeeOptions.value
])

const positionFilterOptions = computed(() => [
  { value: '', label: 'Wszystkie stanowiska' },
  ...positionsStore.positions.map(position => ({
    value: position.id,
    label: position.nazwa
  }))
])


const evaluateDayCoverage = (
  dateKey,
  availabilityByEmployee = teamAvailabilityRecords.value
) => {
  const period = getPeriodForDateKey(dateKey)
  const demandModel = period?.demandModelSnapshot ||
    demandModelsStore.models.find(
      model => model.id === period?.demandModelId
    )

  return evaluateAvailabilityDayCoverage({
    dateKey,
    period,
    demandModel,
    employees: activeEmployees.value,
    availabilityByEmployee,
    getPositionName: getSchedulePositionName
  })
}

const selectedDayDemandControl = computed(() => {
  return evaluateDayCoverage(
    selectedDateKey.value,
    teamAvailabilityRecords.value
  )
})

const AVAILABILITY_DAY_CHANGED_ERROR =
  'availability-day-version-changed'

const getAvailabilityDayVersionRef = (
  restaurantId,
  dateKey
) => {
  return doc(
    db,
    'users',
    restaurantId,
    'grafik_dyspozycyjnosc_wersje',
    dateKey
  )
}

const fetchAvailabilityDayVersions = async (
  restaurantId,
  dateKeys
) => {
  const uniqueDateKeys = [...new Set(dateKeys)]

  const snapshots = await Promise.all(
    uniqueDateKeys.map(dateKey => {
      return getDoc(
        getAvailabilityDayVersionRef(
          restaurantId,
          dateKey
        )
      )
    })
  )

  return uniqueDateKeys.reduce(
    (versions, dateKey, index) => {
      const snapshot = snapshots[index]

      versions[dateKey] = snapshot.exists()
        ? Number(snapshot.data()?.version || 0)
        : 0

      return versions
    },
    {}
  )
}

const commitAvailabilityMutations = async ({
  restaurantId,
  dateKeys,
  expectedVersions,
  mutations
}) => {
  const uniqueDateKeys = [...new Set(dateKeys)]

  if (uniqueDateKeys.length === 0) {
    return
  }

  await runTransaction(db, async transaction => {
    const versionRefs = uniqueDateKeys.map(
      dateKey => {
        return getAvailabilityDayVersionRef(
          restaurantId,
          dateKey
        )
      }
    )

    const versionSnapshots = await Promise.all(
      versionRefs.map(versionRef => {
        return transaction.get(versionRef)
      })
    )

    uniqueDateKeys.forEach((dateKey, index) => {
      const snapshot = versionSnapshots[index]

      const currentVersion = snapshot.exists()
        ? Number(snapshot.data()?.version || 0)
        : 0

      if (
        currentVersion !==
        Number(expectedVersions[dateKey] || 0)
      ) {
        const conflictError = new Error(
          AVAILABILITY_DAY_CHANGED_ERROR
        )

        conflictError.code =
          AVAILABILITY_DAY_CHANGED_ERROR

        throw conflictError
      }
    })

    mutations.forEach(mutation => {
      if (mutation.type === 'delete') {
        transaction.delete(mutation.ref)
        return
      }

      transaction.set(
        mutation.ref,
        mutation.data
      )
    })

    uniqueDateKeys.forEach((dateKey, index) => {
      const currentVersion =
        Number(expectedVersions[dateKey] || 0)

      transaction.set(versionRefs[index], {
        date: dateKey,
        version: currentVersion + 1,
        updatedAt: serverTimestamp()
      })
    })
  })
}

const isAvailabilityDayConflict = error => {
  return (
    error?.code === AVAILABILITY_DAY_CHANGED_ERROR ||
    error?.message === AVAILABILITY_DAY_CHANGED_ERROR
  )
}

const calendarDayCoverageByDate = computed(() => {
  if (
    !canManageSchedule.value ||
    selectedViewMode.value !== 'all'
  ) {
    return {}
  }

  return calendarDays.value.reduce((statuses, day) => {
    if (!day) {
      return statuses
    }

    const dateKey = formatDateKey(day)
    const period = getPeriodForDateKey(dateKey)

    if (
      !period ||
      isDateBlockedInPeriod(period, dateKey)
    ) {
      return statuses
    }

    statuses[dateKey] = evaluateDayCoverage(
      dateKey,
      monthAvailabilityRecords.value[dateKey] || {}
    ).status || 'empty'

    return statuses
  }, {})
})

const getCalendarDayCoverageStatus = (day) => {
  if (!day) {
    return 'empty'
  }

  return (
    calendarDayCoverageByDate.value[
      formatDateKey(day)
    ] || 'empty'
  )
}


const teamAvailabilityForSelectedDay = computed(() => {
  let employees = activeEmployees.value.map(employee => {
    return {
      ...employee,
      availability:
        teamAvailabilityRecords.value[employee.id] || null
    }
  })

  if (selectedTeamEmployeeFilter.value) {
    employees = employees.filter(
      employee => employee.id === selectedTeamEmployeeFilter.value
    )
  }

  if (!selectedPositionFilter.value) {
    return employees
  }

  employees = employees.filter(employee => {
    return Boolean(
      getCompetencyStars(employee, selectedPositionFilter.value)
    )
  })

  return employees.sort((employeeA, employeeB) => {
    const starsA = getCompetencyStars(employeeA, selectedPositionFilter.value)

    const starsB = getCompetencyStars(employeeB, selectedPositionFilter.value)

    return starsB - starsA
  })
})






</script>
