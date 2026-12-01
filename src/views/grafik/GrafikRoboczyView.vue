<template>
  <main
    class="screen-with-topbar schedule-workspace-screen"
    :class="{ 'preview-mode': isGeneratorPreview }"
  >
    <div class="zamawiarka-menu-topbar">
      <button class="zamawiarka-menu-back" type="button" @click="router.push('/grafik/grafiki')">←</button>
      <h2 class="zamawiarka-menu-title">EDYCJA GRAFIKU</h2>
    </div>

    <div class="scroll-area editor-page">
      <div v-if="isLoading" class="editor-state">Pobieranie grafiku...</div>
      <div v-else-if="loadError" class="editor-state error">{{ loadError }}</div>

      <template v-else-if="schedule">
        <section class="editor-header">
          <div class="heading-row">
            <div class="editor-heading-summary">
              <div class="editor-heading-title">
                <div class="kicker">WERSJA ROBOCZA</div>
                <h3>{{ schedule.name }}</h3>
              </div>
              <div class="summary-grid">
                <div><strong>{{ days.length }}</strong><span>Dni</span></div>
                <div><strong>{{ schedule.vacanciesCount || 0 }}</strong><span>Wakaty</span></div>
                <div><strong>{{ schedule.assignedCount || 0 }}</strong><span>Obsadzone wakaty</span></div>
                <div><strong>{{ schedule.unfilledCount || 0 }}</strong><span>Nieobsadzonych</span></div>
                <div><strong>{{ schedule.extraShiftsCount || 0 }}</strong><span>Dodatkowych</span></div>
              </div>
            </div>
            <div class="header-actions">
              <span
                class="status-badge"
                :class="publicationStatusClass"
              >{{ publicationStatusLabel }}</span>
              <button
                v-if="canGenerateSchedule && !isGeneratorPreview"
                class="generate-schedule-button"
                type="button"
                :disabled="isGenerating"
                @click="generatePreview"
              >{{ isGenerating ? 'Przygotowywanie…' : 'Wygeneruj automatycznie' }}</button>
              <button
                v-if="canUndoGeneratorApplication && !isGeneratorPreview"
                class="undo-generator-button"
                type="button"
                :disabled="isUndoingGenerator"
                @click="showGeneratorUndoModal = true"
              >Cofnij ostatnie generowanie</button>
              <button
                v-if="canShowPublicationButton && !isGeneratorPreview"
                class="publish-schedule-button"
                type="button"
                @click="openPublicationModal"
              >{{ publicationButtonLabel }}</button>
              <button
                v-if="canShowUnpublicationButton && !isGeneratorPreview"
                class="unpublish-schedule-button"
                type="button"
                @click="openUnpublicationModal"
              >Wycofaj publikację</button>
              <span
                v-if="saveState"
                class="save-state header-save-state"
                :class="saveState"
              >{{ saveStateLabel }}</span>
              <button
                v-if="isGeneratorPreview"
                type="button"
                class="return-without-changes"
                @click="closeGeneratorPreview"
              >Wróć bez zmian</button>
              <button
                v-if="isGeneratorPreview && canGenerateSchedule"
                type="button"
                class="apply-proposal-button"
                :disabled="isApplyingGenerator"
                @click="openGeneratorApplyModal"
              >Zastosuj propozycję</button>
            </div>
          </div>

          <div
            v-if="schedule.hasUnpublishedChanges"
            class="unpublished-changes-notice"
          >
            <span>Grafik zawiera zmiany, które nie zostały jeszcze opublikowane.</span>
            <button
              v-if="canPublishLatestChanges && !isGeneratorPreview"
              type="button"
              class="publish-latest-changes-button"
              @click="openPublishLatestChangesModal"
            >Opublikuj zmiany</button>
          </div>

          <ScheduleGeneratorPreviewBar
            v-if="isGeneratorPreview"
            :summary="generatorPreviewModel.summary"
            :warnings-label="warningsLabel"
            :show-publication-notice="schedule.publicationStatus !== PUBLICATION_STATUSES.UNPUBLISHED"
            @select="openPreviewDetails"
          />
        </section>

        <section class="matrix-card">
          <div ref="matrixScroll" class="matrix-scroll">
            <table class="matrix-table">
              <thead>
                <tr>
                  <th class="person-cell corner">
                    <button
                      type="button"
                      class="corner-vacancies-toggle"
                      :aria-expanded="vacanciesExpanded"
                      @click="vacanciesExpanded = !vacanciesExpanded"
                    >
                      {{ vacanciesExpanded ? 'Zwiń listę wakatów' : 'Rozwiń listę wakatów' }}
                    </button>
                    <span class="corner-label">Pracownik</span>
                  </th>
                  <th
                    v-for="day in workspaceDays"
                    :key="day.id"
                    class="day-head"
                    :class="{
                      'day-incomplete': hasUnfilledShifts(day),
                      'day-closed': day.isClosed === true
                    }"
                  >
                    <span>{{ formatWeekday(day.date) }}</span>
                    <strong>{{ formatDayMonth(day.date) }}</strong>
                    <small v-if="day.isClosed" class="closed-day-label">Lokal nieczynny</small>
                    <small v-else-if="!vacanciesExpanded" :aria-label="getVacancySummaryLabel(day)">
                      <i class="vacancy-dot unfilled">{{ getVacancySummary(day).unfilled }}</i>
                      <i class="vacancy-dot warning">{{ getVacancySummary(day).warning }}</i>
                      <i class="vacancy-dot filled">{{ getVacancySummary(day).filled }}</i>
                    </small>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-if="vacanciesExpanded" class="unfilled-row">
                  <th class="person-cell"><strong>Lista wakatów</strong><span>{{ totalUnfilled }} bez obsady</span></th>
                  <td
                    v-for="day in workspaceDays"
                    :key="day.id"
                    :class="{
                      'day-incomplete-cell': hasUnfilledShifts(day),
                      'day-closed-cell': day.isClosed === true
                    }"
                  >
                    <div class="matrix-cell-content">
                      <span v-if="day.isClosed" class="closed-day-cell-label">Lokal nieczynny</span>
                      <template
                        v-else
                        v-for="requirement in getRequiredShiftGroups(day)"
                        :key="requirement.requirementId"
                      >
                        <div
                          v-if="requirement.isSplit"
                          class="split-vacancy-group"
                        >
                          <div class="split-vacancy-heading">
                            <div>
                              <strong>Podzielona zmiana</strong>
                              <span>{{ requirement.from }}–{{ requirement.to }}</span>
                            </div>
                            <div v-if="!isGeneratorPreview" class="split-vacancy-actions">
                              <button
                                type="button"
                                class="copy-split-button"
                                :disabled="isSaving"
                                @click.stop="openCopySplitModal(day, requirement)"
                              >Kopiuj podział</button>
                              <button
                                type="button"
                                class="restore-split-button"
                                :disabled="isSaving"
                                @click.stop="openRestoreSplitModal(day, requirement)"
                              >Cofnij podział</button>
                            </div>
                          </div>
                          <div
                            class="split-vacancy-status"
                            :class="getRequirementVacancyStatus(requirement, day).className"
                          >{{ getRequirementVacancyStatus(requirement, day).label }}</div>
                          <button
                            v-for="shift in requirement.segments"
                            :key="shift.id"
                            class="shift-pill vacancy-pill split-vacancy-segment"
                            :class="getSegmentVacancyStatus(shift).className"
                            type="button"
                            :style="getShiftStyle(shift)"
                            :disabled="isGeneratorPreview"
                            :aria-label="getSegmentVacancyStatus(shift).ariaLabel"
                            @click="!isGeneratorPreview && openShift(day, shift)"
                          >
                            <strong>{{ shift.from }}–{{ shift.to }}</strong>
                            <span>{{ getPositionName(shift) }}</span>
                            <em>{{ getSegmentVacancyStatus(shift).label }}</em>
                          </button>
                        </div>
                        <button
                          v-else
                          class="shift-pill vacancy-pill"
                          :class="getVacancyStatus(requirement.segments[0], day).className"
                          type="button"
                          :style="getShiftStyle(requirement.segments[0])"
                          :disabled="isGeneratorPreview"
                          :aria-label="getVacancyStatus(requirement.segments[0], day).ariaLabel"
                          @click="!isGeneratorPreview && openShift(day, requirement.segments[0])"
                        >
                          <strong>{{ requirement.segments[0].from }}–{{ requirement.segments[0].to }}</strong>
                          <span>{{ getPositionName(requirement.segments[0]) }}</span>
                          <em>{{ getVacancyStatus(requirement.segments[0], day).label }}</em>
                        </button>
                      </template>
                      <span v-if="!day.isClosed && getRequiredShifts(day).length === 0" class="empty-mark">—</span>
                    </div>
                  </td>
                </tr>

                <tr v-for="(employee, employeeIndex) in workspaceEmployees" :key="employee.id">
                  <th class="person-cell">
                    <div class="employee-row-heading">
                      <div>
                        <strong>{{ getEmployeeName(employee) }}</strong>
                        <span>{{ formatMinutes(getEmployeeMinutes(employee.id)) }}</span>
                      </div>
                      <div v-if="canShowEmployeeOrderControls" class="employee-order-actions">
                        <button
                          type="button"
                          :aria-label="`Przesuń wyżej: ${getEmployeeName(employee)}`"
                          :disabled="isSaving || employeeIndex === 0"
                          @click="moveEmployeeRow(employee.id, -1)"
                        >↑</button>
                        <button
                          type="button"
                          :aria-label="`Przesuń niżej: ${getEmployeeName(employee)}`"
                          :disabled="isSaving || employeeIndex === workspaceEmployees.length - 1"
                          @click="moveEmployeeRow(employee.id, 1)"
                        >↓</button>
                      </div>
                    </div>
                  </th>
                  <td
                    v-for="day in workspaceDays"
                    :key="day.id"
                    :class="{
                      'day-incomplete-cell': hasUnfilledShifts(day),
                      'day-closed-cell': day.isClosed === true
                    }"
                  >
                    <div class="matrix-cell-content">
                      <span v-if="day.isClosed" class="closed-day-cell-label">Lokal nieczynny</span>
                      <button
                        v-else
                        v-for="shift in getEmployeeShifts(day, employee.id)"
                        :key="shift.id"
                        class="shift-pill assigned"
                        :class="[
                          getShiftClasses(shift),
                          {
                            'has-availability-marker': getAvailabilityMarkers(shift).length,
                            'has-multiple-availability-markers': getAvailabilityMarkers(shift).length > 1
                          }
                        ]"
                        type="button"
                        :style="getShiftStyle(shift)"
                        :disabled="isGeneratorPreview"
                        @click="!isGeneratorPreview && openShift(day, shift)"
                      >
                        <strong>{{ shift.from }}–{{ shift.to }}</strong>
                        <span>{{ getPositionName(shift) }}</span>
                        <em v-if="isExtraShift(shift)">Dodatkowa</em>
                        <em v-else-if="isAutomaticAssignment(shift)" class="automatic-label">Automatyczna</em>
                        <em v-if="shouldShowGeneralOverride(shift)" class="override-message"><span class="override-icon" aria-hidden="true">⚠</span> Z pominięciem ograniczeń</em>
                        <span
                          v-if="getAvailabilityMarkers(shift).length"
                          class="shift-availability-markers"
                        >
                          <i
                            v-for="marker in getAvailabilityMarkers(shift)"
                            :key="marker.className"
                            class="shift-availability-marker"
                            :class="marker.className"
                            :title="marker.label"
                            :aria-label="marker.label"
                          >{{ marker.symbol }}</i>
                        </span>
                      </button>
                      <div
                        v-if="!day.isClosed && !isGeneratorPreview && shouldShowQuickAdd(employee, day)"
                        class="cell-add-actions"
                      >
                        <button
                          class="add-button quick-add"
                          :class="getQuickAddClasses(employee, day)"
                          type="button"
                          :title="getQuickAddTitle(employee, day)"
                          :aria-label="getQuickAddAriaLabel(employee, day)"
                          @click="openEmployeeDay(employee, day)"
                        >+</button>
                      </div>
                      <span
                        v-else-if="!day.isClosed && getEmployeeShifts(day, employee.id).length === 0"
                        class="empty-mark"
                      >—</span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      </template>

      <div v-else class="editor-state error">Nie znaleziono tego grafiku.</div>
    </div>

    <div v-if="isGenerating" class="app-dialog-overlay generator-loading-overlay">
      <div class="app-dialog-card generator-loading-card" role="status" aria-live="polite">
        <div class="generator-spinner" aria-hidden="true"></div>
        <div class="app-dialog-title">Generator przygotowuje propozycję grafiku…</div>
        <div class="app-dialog-message">Możesz anulować obliczenie bez zmiany grafiku.</div>
        <div class="app-dialog-actions">
          <button class="app-dialog-button app-dialog-cancel" type="button" @click="cancelGeneration">Anuluj</button>
        </div>
      </div>
    </div>

    <div v-if="generatorError" class="app-dialog-overlay generator-error-overlay" @click.self="generatorError = ''">
      <div class="app-dialog-card generator-error-card">
        <button class="modal-close-button" type="button" aria-label="Zamknij" @click="generatorError = ''">×</button>
        <div class="app-dialog-icon generator-error-icon">!</div>
        <div class="app-dialog-title">Nie udało się przygotować propozycji</div>
        <div class="app-dialog-message">{{ generatorError }}</div>
        <div class="app-dialog-actions">
          <button class="app-dialog-button app-dialog-ok" type="button" @click="generatorError = ''">OK</button>
        </div>
      </div>
    </div>

    <div
      v-if="showGeneratorApplyModal && generatorApplicationPlan"
      class="app-dialog-overlay"
      @click.self="closeGeneratorApplyModal"
    >
      <div class="app-dialog-card">
        <button class="modal-close-button" type="button" aria-label="Zamknij" :disabled="isApplyingGenerator" @click="closeGeneratorApplyModal">×</button>
        <div class="app-dialog-title">Zastosować propozycję?</div>
        <div class="app-dialog-message">
          Zostanie dodanych: {{ generatorApplicationPlan.addedCount }}, zmienionych:
          {{ generatorApplicationPlan.changedCount }}, usuniętych:
          {{ generatorApplicationPlan.removedCount }} automatycznych przydziałów.
          Po zapisie pozostanie {{ generatorApplicationPlan.unfilledCount }} nieobsadzonych wakatów.
          Ręczne przydziały pozostaną bez zmian.
        </div>
        <div class="app-dialog-actions">
          <button class="app-dialog-button app-dialog-cancel" type="button" :disabled="isApplyingGenerator" @click="closeGeneratorApplyModal">Anuluj</button>
          <button class="app-dialog-button app-dialog-ok" type="button" :disabled="isApplyingGenerator" @click="confirmGeneratorApplication">{{ isApplyingGenerator ? 'Zapisywanie…' : 'Zastosuj propozycję' }}</button>
        </div>
      </div>
    </div>

    <div v-if="showGeneratorUndoModal" class="app-dialog-overlay" @click.self="closeGeneratorUndoModal">
      <div class="app-dialog-card">
        <button class="modal-close-button" type="button" aria-label="Zamknij" :disabled="isUndoingGenerator" @click="closeGeneratorUndoModal">×</button>
        <div class="app-dialog-title">Cofnąć ostatnie generowanie?</div>
        <div class="app-dialog-message">
          Zostaną przywrócone automatyczne przydziały sprzed ostatniego zastosowania propozycji. Ręczne przydziały i opublikowany grafik nie zostaną zmienione.
        </div>
        <div class="app-dialog-actions">
          <button class="app-dialog-button app-dialog-cancel" type="button" :disabled="isUndoingGenerator" @click="closeGeneratorUndoModal">Anuluj</button>
          <button class="app-dialog-button app-dialog-delete" type="button" :disabled="isUndoingGenerator" @click="confirmGeneratorUndo">{{ isUndoingGenerator ? 'Cofanie…' : 'Cofnij generowanie' }}</button>
        </div>
      </div>
    </div>

    <div v-if="generatorActionMessage" class="app-dialog-overlay" @click.self="generatorActionMessage = ''">
      <div class="app-dialog-card">
        <button class="modal-close-button" type="button" aria-label="Zamknij" @click="generatorActionMessage = ''">×</button>
        <div class="app-dialog-title">{{ generatorActionTitle }}</div>
        <div class="app-dialog-message">{{ generatorActionMessage }}</div>
        <div class="app-dialog-actions">
          <button class="app-dialog-button app-dialog-ok" type="button" @click="generatorActionMessage = ''">OK</button>
        </div>
      </div>
    </div>

    <ScheduleGeneratorPreview
      v-if="generatorPreviewModel && previewDetailsSection"
      :model="generatorPreviewModel"
      :active-section="previewDetailsSection"
      @close="previewDetailsSection = ''"
      @select="previewDetailsSection = $event"
    />

    <div
      v-if="showPublicationModal && schedule"
      class="app-dialog-overlay publication-overlay"
      @click.self="closePublicationModal"
    >
      <div class="app-dialog-card publication-dialog">
        <button
          class="modal-close-button publication-close-button"
          type="button"
          aria-label="Zamknij"
          title="Zamknij"
          :disabled="isPublishing"
          @click="closePublicationModal"
        >×</button>
        <div class="app-dialog-icon publication-icon">↑</div>
        <div class="app-dialog-title">
          {{ schedule.publicationStatus === 'partially_published'
            ? 'Rozszerz publikację'
            : 'Opublikuj grafik' }}
        </div>
        <div class="app-dialog-message publication-message">
          <template v-if="schedule.publicationStatus === 'partially_published'">
            Grafik jest obecnie opublikowany do
            {{ formatDate(schedule.publishedUntil) }}. Wybierz nową datę
            końcową publikacji.
          </template>
          <template v-else>
            Pracownicy zobaczą grafik od {{ formatDate(schedule.dateFrom) }}
            do wskazanego dnia. Dalsza część pozostanie nieopublikowana.
          </template>
        </div>

        <label class="publication-date-field">
          <span>Publikacja do</span>
          <input
            v-model="publicationEndDate"
            type="date"
            :min="publicationMinDate"
            :max="schedule.dateTo"
            :disabled="isPublishing"
          >
        </label>

        <div
          v-if="publicationVacanciesMessage"
          class="publication-vacancies-info"
        >
          {{ publicationVacanciesMessage }}
        </div>

        <div v-if="publicationError" class="modal-error">
          {{ publicationError }}
        </div>

        <div class="app-dialog-actions publication-actions">
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="isPublishing"
            @click="closePublicationModal"
          >Anuluj</button>
          <button
            class="app-dialog-button publication-confirm-button"
            type="button"
            :disabled="isPublishing || !isPublicationEndDateValid"
            @click="confirmPublication"
          >
            {{ isPublishing
              ? 'Publikowanie...'
              : schedule.publicationStatus === 'partially_published'
                ? 'Rozszerz publikację'
                : 'Opublikuj' }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="publishedSuccessUntil"
      class="app-dialog-overlay publication-success-overlay"
      @click.self="publishedSuccessUntil = ''"
    >
      <div class="app-dialog-card publication-dialog">
        <button
          class="modal-close-button"
          type="button"
          aria-label="Zamknij"
          title="Zamknij"
          @click="publishedSuccessUntil = ''"
        >×</button>
        <div class="app-dialog-icon publication-success-icon">✓</div>
        <div class="app-dialog-title">Grafik opublikowany</div>
        <div class="app-dialog-message">
          Grafik został opublikowany do
          {{ formatDate(publishedSuccessUntil) }}.
        </div>
        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            @click="publishedSuccessUntil = ''"
          >OK</button>
        </div>
      </div>
    </div>

    <div
      v-if="showUnpublicationModal && schedule"
      class="app-dialog-overlay publication-overlay"
      @click.self="closeUnpublicationModal"
    >
      <div class="app-dialog-card publication-dialog">
        <button
          class="modal-close-button"
          type="button"
          aria-label="Zamknij"
          title="Zamknij"
          :disabled="isUnpublishing"
          @click="closeUnpublicationModal"
        >×</button>
        <div class="app-dialog-icon unpublication-icon">!</div>
        <div class="app-dialog-title">Wycofać publikację grafiku?</div>
        <div class="app-dialog-message publication-message">
          Grafik przestanie być widoczny dla pracowników. Wersja robocza
          i wszystkie wprowadzone zmiany pozostaną bez zmian. Grafik będzie
          można ponownie opublikować.
        </div>
        <div v-if="unpublicationError" class="modal-error">
          {{ unpublicationError }}
        </div>
        <div class="app-dialog-actions publication-actions">
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="isUnpublishing"
            @click="closeUnpublicationModal"
          >Anuluj</button>
          <button
            class="app-dialog-button unpublication-confirm-button"
            type="button"
            :disabled="isUnpublishing"
            @click="confirmUnpublication"
          >
            {{ isUnpublishing ? 'Wycofywanie...' : 'Wycofaj publikację' }}
          </button>
        </div>
      </div>
    </div>

    <div
      v-if="showUnpublicationSuccess"
      class="app-dialog-overlay publication-success-overlay"
      @click.self="showUnpublicationSuccess = false"
    >
      <div class="app-dialog-card publication-dialog">
        <button
          class="modal-close-button"
          type="button"
          aria-label="Zamknij"
          title="Zamknij"
          @click="showUnpublicationSuccess = false"
        >×</button>
        <div class="app-dialog-icon publication-success-icon">✓</div>
        <div class="app-dialog-title">Publikacja została wycofana</div>
        <div class="app-dialog-message">
          Grafik nie jest już dostępny dla pracowników.
        </div>
        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            @click="showUnpublicationSuccess = false"
          >OK</button>
        </div>
      </div>
    </div>

    <div v-if="editorMode" class="app-dialog-overlay editor-modal-overlay" @click.self="closeEditorModal">
      <div class="app-dialog-card editor-modal">
        <button
          class="modal-close-button"
          type="button"
          aria-label="Zamknij"
          title="Zamknij"
          :disabled="isSaving"
          @click="closeEditorModal"
        >×</button>

        <template v-if="editorMode === 'shift' && selectedShift && selectedDay">
          <div class="modal-kicker">{{ formatDateWithWeekday(selectedDay.date) }}</div>
          <div class="app-dialog-title modal-title">{{ getPositionName(selectedShift) }}</div>
          <div class="modal-time">{{ selectedShift.from }}–{{ selectedShift.to }}</div>

          <template v-if="selectedShift.employeeId && !showCandidates">
            <div class="current-assignment">
              <span>Przypisany pracownik</span>
              <div class="modal-employee-action-row">
                <strong>{{ getShiftEmployeeName(selectedShift) }}</strong>
                <button
                  v-if="canAssignEmployee(selectedEmployee)"
                  class="extra-shift-shortcut"
                  type="button"
                  @click="openExtraShift(selectedEmployee, selectedDay)"
                >Zmiana dodatkowa</button>
              </div>
              <small>{{ getAssignmentSourceLabel(selectedShift) }}</small>
            </div>
            <div v-if="selectedShift.warnings?.length" class="assignment-warnings">
              <strong>Ostrzeżenia</strong>
              <span v-for="warning in selectedShift.warnings" :key="warning">{{ warning }}</span>
            </div>
            <div class="main-actions">
              <button class="change-button" type="button" @click="showCandidates = true">Zmień pracownika</button>
              <button class="remove-button" type="button" @click="showRemoveConfirm = true">Usuń z grafiku</button>
            </div>
          </template>

          <template v-else>
            <div class="section-title">{{ selectedShift.employeeId ? 'Wybierz nowego pracownika' : 'Wybierz pracownika' }}</div>
            <button
              v-if="!selectedShift.employeeId && !isExtraShift(selectedShift) && !isSplitShiftSegment(selectedShift)"
              class="split-shift-button"
              type="button"
              :disabled="isSaving"
              @click="openSplitShiftModal"
            >Podziel zmianę</button>
            <div v-if="candidateList.length" class="candidate-list">
              <article v-for="candidate in candidateList" :key="candidate.employee.id" class="candidate-card">
                <div class="candidate-main">
                  <div><strong>{{ getEmployeeName(candidate.employee) }}</strong><span>{{ formatStars(candidate.competency) }}</span></div>
                  <span class="candidate-status" :class="candidate.statusClass">{{ candidate.statusLabel }}</span>
                </div>
                <div v-if="candidate.otherShiftLabel" class="other-shift">{{ candidate.otherShiftLabel }}</div>
                <button
                  type="button"
                  :class="{ 'override-action': candidate.warnings.length }"
                  :disabled="isSaving"
                  @click="attemptAssignment(candidate, selectedDay, selectedShift)"
                >
                  {{ candidate.warnings.length ? 'Wstaw mimo ograniczeń' : 'Wstaw' }}
                </button>
              </article>
            </div>
            <div v-else class="empty-list">Brak aktywnych pracowników mających przypisane to stanowisko.</div>
          </template>
        </template>

        <template v-else-if="editorMode === 'employeeDay' && selectedEmployee && selectedDay">
          <div class="modal-kicker">{{ formatDateWithWeekday(selectedDay.date) }}</div>
          <div class="modal-employee-action-row modal-employee-heading">
            <div class="app-dialog-title modal-title">{{ getEmployeeName(selectedEmployee) }}</div>
            <button
              class="extra-shift-shortcut"
              type="button"
              @click="openExtraShift(selectedEmployee, selectedDay)"
            >Zmiana dodatkowa</button>
          </div>
          <div
            class="employee-day-availability"
            :class="selectedEmployeeDayAvailability.className"
          >
            <strong>Dyspozycja na ten dzień</strong>
            <span>{{ selectedEmployeeDayAvailability.label }}</span>
            <small>{{ selectedEmployeeDayAvailability.sourceLabel }}</small>
          </div>
          <div class="section-title">Wybierz nieobsadzoną zmianę</div>
          <div v-if="employeeAvailableShifts.length" class="employee-shift-list">
            <article v-for="item in employeeAvailableShifts" :key="item.shift.id" class="employee-shift-card">
              <div><strong>{{ getPositionName(item.shift) }}</strong><span>{{ item.shift.from }}–{{ item.shift.to }}</span></div>
              <span class="candidate-status" :class="item.candidate.statusClass">{{ item.candidate.statusLabel }}</span>
              <div class="employee-shift-actions">
                <button
                  v-if="item.splitProposal"
                  class="split-and-assign-action"
                  type="button"
                  :disabled="isSaving"
                  @click="openSplitAndAssign(item)"
                >Wstaw i podziel zmianę</button>
                <button
                  type="button"
                  :class="{ 'override-action': item.candidate.warnings.length }"
                  :disabled="isSaving"
                  @click="attemptAssignment(item.candidate, selectedDay, item.shift)"
                >
                  {{ item.candidate.warnings.length ? 'Wstaw mimo ograniczeń' : 'Wstaw' }}
                </button>
              </div>
            </article>
          </div>
          <div v-else class="empty-list">W tym dniu nie ma nieobsadzonego wakatu zgodnego ze stanowiskami tego pracownika.</div>
        </template>

        <template v-else-if="editorMode === 'extra' && selectedEmployee && selectedDay">
          <div class="modal-kicker">{{ formatDateWithWeekday(selectedDay.date) }}</div>
          <div class="app-dialog-title modal-title">Dodatkowa zmiana</div>
          <div class="extra-employee-name">{{ getEmployeeName(selectedEmployee) }}</div>

          <div class="extra-mode-buttons">
            <button
              type="button"
              :class="{ active: extraMode === 'template' }"
              @click="setExtraMode('template')"
            >
              Istniejąca zmiana
            </button>
            <button
              type="button"
              :class="{ active: extraMode === 'custom' }"
              @click="setExtraMode('custom')"
            >
              Własne godziny
            </button>
          </div>

          <template v-if="extraMode === 'template'">
            <div class="section-title">Wybierz zmianę z tego dnia</div>
            <div v-if="extraShiftTemplates.length" class="employee-shift-list">
              <article
                v-for="templateShift in extraShiftTemplates"
                :key="templateShift.templateKey"
                class="employee-shift-card extra-template-card"
                :class="{ selected: selectedExtraTemplate?.templateKey === templateShift.templateKey }"
              >
                <div>
                  <strong>{{ getPositionName(templateShift) }}</strong>
                  <span>{{ templateShift.from }}–{{ templateShift.to }}</span>
                  <small class="template-assignment-status">
                    {{ templateShift.sourceEmployeeName
                      ? `Obsadzona: ${templateShift.sourceEmployeeName}`
                      : 'Nieobsadzony wakat' }}
                  </small>
                </div>
                <button type="button" :disabled="isSaving" @click="selectExtraTemplate(templateShift)">
                  {{ selectedExtraTemplate?.templateKey === templateShift.templateKey ? 'Wybrano' : 'Wybierz' }}
                </button>
                <div
                  v-if="selectedExtraTemplate?.templateKey === templateShift.templateKey"
                  class="extra-template-editor"
                  @click.stop
                >
                  <div class="section-title">Godziny tworzonej zmiany</div>
                  <div class="extra-time-grid">
                    <div class="extra-time-field">
                      <label for="extra-template-from">Od</label>
                      <div class="extra-time-entry">
                        <input
                          id="extra-template-from"
                          :value="extraTimeFrom"
                          type="text"
                          inputmode="numeric"
                          enterkeyhint="done"
                          maxlength="5"
                          placeholder="HHMM"
                          pattern="[0-2][0-9]:[0-5][0-9]"
                          autocomplete="off"
                          aria-label="Godzina rozpoczęcia. Wpisz cztery cyfry w formacie HHMM"
                          :disabled="isSaving"
                          @input="handleExtraTimeInput('from', $event)"
                          @focus="keepSplitFieldVisible"
                          @blur="normalizeExtraTime('from')"
                        >
                        <button
                          type="button"
                          aria-label="Wybierz godzinę rozpoczęcia"
                          :disabled="isSaving"
                          @click.prevent.stop="openExtraTimePicker('from')"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="9" />
                            <path d="M12 7v5l3 2" />
                          </svg>
                        </button>
                      </div>
                    </div>
                    <div class="extra-time-field">
                      <label for="extra-template-to">Do</label>
                      <div class="extra-time-entry">
                        <input
                          id="extra-template-to"
                          :value="extraTimeTo"
                          type="text"
                          inputmode="numeric"
                          enterkeyhint="done"
                          maxlength="5"
                          placeholder="HHMM"
                          pattern="[0-2][0-9]:[0-5][0-9]"
                          autocomplete="off"
                          aria-label="Godzina zakończenia. Wpisz cztery cyfry w formacie HHMM"
                          :disabled="isSaving"
                          @input="handleExtraTimeInput('to', $event)"
                          @focus="keepSplitFieldVisible"
                          @blur="normalizeExtraTime('to')"
                        >
                        <button
                          type="button"
                          aria-label="Wybierz godzinę zakończenia"
                          :disabled="isSaving"
                          @click.prevent.stop="openExtraTimePicker('to')"
                        >
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                            <circle cx="12" cy="12" r="9" />
                            <path d="M12 7v5l3 2" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </div>
                  <p class="extra-template-note">
                    Zmieniasz tylko nową zmianę dodatkową. Wybrana zmiana pozostanie bez zmian.
                  </p>
                  <button
                    class="create-extra-button"
                    type="button"
                    :disabled="isSaving"
                    @click.stop="attemptExtraTemplate"
                  >{{ isSaving ? 'Zapisywanie...' : 'Dodaj zmianę dodatkową' }}</button>
                </div>
              </article>
            </div>
            <div v-else class="empty-list">W tym dniu nie ma zmiany ze stanowiskiem, którą można skopiować.</div>
          </template>

          <template v-else>
            <div class="section-title">Ustaw godziny bez stanowiska</div>
            <div class="custom-time-grid">
              <div>
                <span>Od</span>
                <button type="button" @click="openExtraTimePicker('from')">{{ extraTimeFrom }}</button>
              </div>
              <div>
                <span>Do</span>
                <button type="button" @click="openExtraTimePicker('to')">{{ extraTimeTo }}</button>
              </div>
            </div>
            <button class="create-extra-button" type="button" :disabled="isSaving" @click="attemptCustomExtra">
              Dodaj zmianę dodatkową
            </button>
          </template>
        </template>

        <div v-if="editorError" class="modal-error">{{ editorError }}</div>
      </div>
    </div>

    <div v-if="showOverrideConfirm && pendingAssignment" class="app-dialog-overlay confirm-overlay">
      <div class="app-dialog-card confirm-dialog">
        <button
          class="modal-close-button"
          type="button"
          aria-label="Zamknij"
          title="Zamknij"
          :disabled="isSaving"
          @click="cancelOverride"
        >×</button>
        <div class="app-dialog-icon warning-icon">!</div>
        <div class="app-dialog-title">Wstawić mimo ograniczeń?</div>
        <div class="app-dialog-message">{{ getEmployeeName(pendingAssignment.candidate.employee) }} nie spełnia wszystkich warunków tej zmiany.</div>
        <div class="warning-list"><span v-for="warning in pendingAssignment.candidate.warnings" :key="warning">{{ warning }}</span></div>
        <div class="app-dialog-actions">
          <button class="app-dialog-button app-dialog-cancel" type="button" :disabled="isSaving" @click="cancelOverride">Anuluj</button>
          <button class="app-dialog-button confirm-button" type="button" :disabled="isSaving" @click="confirmOverride">{{ isSaving ? 'Zapisywanie...' : 'Wstaw' }}</button>
        </div>
      </div>
    </div>

    <div v-if="showSplitShiftModal && selectedShift" class="app-dialog-overlay split-shift-overlay" @click.self="closeSplitShiftModal">
      <div class="app-dialog-card split-shift-dialog">
        <div class="split-shift-scroll">
          <button class="modal-close-button" type="button" aria-label="Zamknij" :disabled="isSaving" @click="closeSplitShiftModal">×</button>
          <div class="modal-kicker">{{ formatDateWithWeekday(selectedDay?.date) }}</div>
          <div class="app-dialog-title">
            {{ pendingSplitAssignment ? 'Wstaw i podziel zmianę' : 'Podziel zmianę' }}
          </div>
          <div class="split-original-range">
            <span>{{ getPositionName(selectedShift) }}</span>
            <strong>{{ selectedShift.from }}–{{ selectedShift.to }}</strong>
          </div>
          <div class="split-introduction">
            <span v-if="pendingSplitAssignment">
              Ustaw granicę podziału. Wybrana część zostanie przypisana pracownikowi, a druga pozostanie wakatem.
            </span>
            <span v-else>Ustaw godziny, w których zmiana zostanie podzielona na osobne części.</span>
            <InfoPopover label="Informacja o podziale zmiany">
              Podział nie zwiększa liczby wymaganych zmian. Podzielona zmiana otrzyma status „obsadzona” dopiero wtedy, gdy do każdej jej części zostanie przypisany pracownik.
            </InfoPopover>
          </div>
          <label v-if="!pendingSplitAssignment" class="split-parts-field">
            <span>Liczba części</span>
            <select v-model.number="splitPartCount" :disabled="isSaving" @change="resetSplitBoundaries">
              <option :value="2">2</option>
              <option :value="3">3</option>
              <option :value="4">4</option>
            </select>
          </label>
          <div class="split-boundaries">
            <div
              v-for="(_, index) in splitBoundaryTimes"
              :key="index"
              class="split-boundary-field"
            >
              <label :for="`split-boundary-${index}`">
                {{ getSplitBoundaryLabel(index, splitPartCount) }}
              </label>
              <div class="split-time-entry">
                <input
                  :id="`split-boundary-${index}`"
                  :value="splitBoundaryTimes[index]"
                  type="text"
                  inputmode="numeric"
                  enterkeyhint="done"
                  maxlength="5"
                  placeholder="HHMM"
                  pattern="[0-2][0-9]:[0-5][0-9]"
                  autocomplete="off"
                  :aria-label="`Godzina granicy ${index + 1}. Wpisz cztery cyfry w formacie HHMM`"
                  :disabled="isSaving"
                  @input="handleSplitBoundaryInput(index, $event)"
                  @focus="keepSplitFieldVisible"
                  @blur="normalizeSplitBoundary(index)"
                >
                <button
                  type="button"
                  :aria-label="`Wybierz godzinę granicy ${index + 1}`"
                  :disabled="isSaving"
                  @click.prevent.stop="openSplitBoundaryPicker(index, $event)"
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
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </svg>
                </button>
              </div>
            </div>
          </div>
          <div class="split-preview" aria-live="polite">
            <strong>{{ pendingSplitAssignment ? 'Podgląd podziału' : 'Powstaną części' }}</strong>
            <div
              v-if="pendingSplitAssignment && splitAssignmentPreview.employeeSegment"
              class="split-assignment-preview"
            >
              <div class="split-assignment-part employee-part">
                <span>{{ getEmployeeName(pendingSplitAssignment.candidate.employee) }}</span>
                <strong>
                  {{ splitAssignmentPreview.employeeSegment.from }}–{{ splitAssignmentPreview.employeeSegment.to }}
                </strong>
              </div>
              <div class="split-assignment-part vacancy-part">
                <span>Pozostały wakat</span>
                <strong>
                  {{ splitAssignmentPreview.vacancySegment.from }}–{{ splitAssignmentPreview.vacancySegment.to }}
                </strong>
              </div>
            </div>
            <div v-else-if="splitPreviewSegments.length" class="split-preview-list">
              <span v-for="segment in splitPreviewSegments" :key="segment.id">
                {{ segment.from }}–{{ segment.to }}
              </span>
            </div>
            <p v-else>Wprowadź pełne godziny granic w formacie HH:MM.</p>
          </div>
          <div
            v-if="pendingSplitAssignment && splitAssignmentPreview.candidate?.warnings?.length"
            class="assignment-warnings"
          >
            <span
              v-for="warning in splitAssignmentPreview.candidate.warnings"
              :key="warning"
            >{{ warning }}</span>
          </div>
          <div v-if="splitError || splitPreviewError" class="modal-error">
            {{ splitError || splitPreviewError }}
          </div>
        </div>
        <div class="app-dialog-actions split-shift-actions">
          <button class="app-dialog-button app-dialog-cancel" type="button" :disabled="isSaving" @click="closeSplitShiftModal">Anuluj</button>
          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            :disabled="isSaving || !splitPreviewSegments.length"
            @click="confirmSplitShift"
          >{{ splitConfirmLabel }}</button>
        </div>
      </div>
    </div>

    <div
      v-if="showRestoreSplitModal && selectedSplitRequirement"
      class="app-dialog-overlay confirm-overlay"
      @click.self="closeRestoreSplitModal"
    >
      <div class="app-dialog-card confirm-dialog">
        <button
          class="modal-close-button"
          type="button"
          aria-label="Zamknij"
          :disabled="isSaving"
          @click="closeRestoreSplitModal"
        >×</button>
        <div class="app-dialog-title">
          {{ canRestoreSelectedSplit ? 'Cofnąć podział zmiany?' : 'Nie można cofnąć podziału' }}
        </div>
        <div class="app-dialog-message">
          <template v-if="canRestoreSelectedSplit">
            Części {{ selectedSplitRequirement.from }}–{{ selectedSplitRequirement.to }}
            zostaną ponownie połączone w jeden pusty wakat. Operacja zmieni wyłącznie
            wersję roboczą grafiku; dotychczasowa publikacja pozostanie bez zmian.
          </template>
          <template v-else>
            Najpierw usuń przydziały ze wszystkich części, a następnie cofnij podział.
            Żaden przydział nie zostanie usunięty automatycznie.
          </template>
        </div>
        <div v-if="restoreSplitError" class="modal-error">{{ restoreSplitError }}</div>
        <div class="app-dialog-actions">
          <button
            v-if="canRestoreSelectedSplit"
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="isSaving"
            @click="closeRestoreSplitModal"
          >Anuluj</button>
          <button
            v-if="canRestoreSelectedSplit"
            class="app-dialog-button app-dialog-delete"
            type="button"
            :disabled="isSaving"
            @click="confirmRestoreSplit"
          >{{ isSaving ? 'Zapisywanie...' : 'Cofnij podział' }}</button>
          <button
            v-else
            class="app-dialog-button app-dialog-ok"
            type="button"
            @click="closeRestoreSplitModal"
          >OK</button>
        </div>
      </div>
    </div>

    <div
      v-if="showCopySplitModal && selectedCopySourceRequirement"
      class="app-dialog-overlay copy-split-overlay"
      @click.self="closeCopySplitModal"
    >
      <div class="app-dialog-card copy-split-dialog">
        <div class="copy-split-scroll">
          <button
            class="modal-close-button"
            type="button"
            aria-label="Zamknij"
            :disabled="isSaving"
            @click="closeCopySplitModal"
          >×</button>
          <div class="modal-kicker">
            {{ formatDateWithWeekday(selectedCopySourceDay?.date) }}
          </div>
          <div class="app-dialog-title">Kopiuj podział</div>
          <div class="copy-split-source">
            <strong>{{ getPositionName(selectedCopySourceRequirement.segments[0]) }}</strong>
            <span>{{ selectedCopySourceRequirement.from }}–{{ selectedCopySourceRequirement.to }}</span>
          </div>
          <p class="copy-split-description">
            Wybierz konkretne wakaty, które mają otrzymać taki sam układ części.
          </p>

          <label
            v-if="splitCopySourceHasAssignments"
            class="copy-split-assignments-option"
          >
            <input
              v-model="includeSplitCopyAssignments"
              type="checkbox"
              :disabled="isSaving"
            >
            <span>
              <strong>Dołącz obsadę</strong>
              <small>Skopiowane przydziały będą zapisane jako ręczne.</small>
            </span>
          </label>

          <div class="copy-split-targets">
            <strong class="copy-split-section-title">Dni i wakaty docelowe</strong>
            <label
              v-for="target in splitCopyTargetOptions"
              :key="target.id"
              class="copy-split-target"
            >
              <input
                type="checkbox"
                :checked="selectedSplitCopyTargetIds.includes(target.id)"
                :disabled="isSaving"
                @change="toggleSplitCopyTarget(target.id)"
              >
              <span>
                <strong>{{ formatDateWithWeekday(target.date) }}</strong>
                <small>
                  {{ target.positionName }} · {{ target.from }}–{{ target.to }}
                  <template v-if="target.occurrenceCount > 1">
                    · wakat {{ target.occurrence }} z {{ target.occurrenceCount }}
                  </template>
                </small>
              </span>
              <span
                v-if="splitCopyWarningTargetIds.has(target.id)"
                class="copy-split-warning-icon"
                role="img"
                aria-label="Ostrzeżenia dla tego wakatu"
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M12 3 22 21H2L12 3Z" />
                  <path d="M12 9v5.5M12 18h.01" />
                </svg>
              </span>
            </label>
            <p v-if="!splitCopyTargetOptions.length" class="copy-split-empty">
              Brak wolnych wakatów o tym samym stanowisku i godzinach.
            </p>
          </div>

          <div v-if="splitCopyPreview.rows.length" class="copy-split-preview">
            <strong class="copy-split-section-title">Podgląd docelowych zmian</strong>
            <article v-for="row in splitCopyPreview.rows" :key="row.id">
              <strong>{{ formatDateWithWeekday(row.date) }}</strong>
              <span v-for="segment in row.segments" :key="segment.id">
                {{ segment.from }}–{{ segment.to }} · {{ segment.employeeName }}
              </span>
            </article>
          </div>

          <div v-if="splitCopyPreview.warnings.length" class="copy-split-warnings">
            <strong class="copy-split-section-title">Ostrzeżenia przed zapisem</strong>
            <article v-for="warning in splitCopyPreview.warnings" :key="warning.id">
              <strong>
                {{ formatDateWithWeekday(warning.date) }} · {{ warning.employeeName }} ·
                {{ warning.from }}–{{ warning.to }}
              </strong>
              <span v-for="message in warning.messages" :key="message">{{ message }}</span>
            </article>
          </div>

          <div v-if="splitCopyError || splitCopyPreview.error" class="modal-error">
            {{ splitCopyError || splitCopyPreview.error }}
          </div>
        </div>
        <div class="app-dialog-actions copy-split-dialog-actions">
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="isSaving"
            @click="closeCopySplitModal"
          >Anuluj</button>
          <button
            class="app-dialog-button app-dialog-ok"
            type="button"
            :disabled="isSaving || !splitCopyPreview.targets.length"
            @click="requestSplitCopy"
          >{{ isSaving ? 'Kopiowanie...' : 'Kopiuj podział' }}</button>
        </div>
      </div>
    </div>

    <div
      v-if="showCopySplitOverrideConfirm"
      class="app-dialog-overlay split-copy-confirm-overlay"
    >
      <div class="app-dialog-card confirm-dialog">
        <div class="app-dialog-icon warning-icon">!</div>
        <div class="app-dialog-title">Kopiować mimo ograniczeń?</div>
        <div class="app-dialog-message">
          Skopiowana obsada narusza ograniczenia w wybranych dniach. Sprawdź ostrzeżenia i świadomie potwierdź zapis.
        </div>
        <div class="warning-list split-copy-confirm-warnings">
          <template v-for="warning in splitCopyPreview.warnings" :key="warning.id">
            <strong>
              {{ formatDateWithWeekday(warning.date) }} · {{ warning.employeeName }} ·
              {{ warning.from }}–{{ warning.to }}
            </strong>
            <span v-for="message in warning.messages" :key="message">{{ message }}</span>
          </template>
        </div>
        <div class="app-dialog-actions">
          <button
            class="app-dialog-button app-dialog-cancel"
            type="button"
            :disabled="isSaving"
            @click="showCopySplitOverrideConfirm = false"
          >Wróć</button>
          <button
            class="app-dialog-button confirm-button"
            type="button"
            :disabled="isSaving"
            @click="saveSplitCopy"
          >{{ isSaving ? 'Kopiowanie...' : 'Kopiuj mimo ograniczeń' }}</button>
        </div>
      </div>
    </div>

    <div v-if="showRemoveConfirm && selectedShift" class="app-dialog-overlay confirm-overlay">
      <div class="app-dialog-card confirm-dialog">
        <button
          class="modal-close-button"
          type="button"
          aria-label="Zamknij"
          title="Zamknij"
          :disabled="isSaving"
          @click="showRemoveConfirm = false"
        >×</button>
        <div class="app-dialog-icon remove-icon">−</div>
        <div class="app-dialog-title">
          {{
            isExtraShift(selectedShift)
              ? 'Usunąć zmianę dodatkową?'
              : 'Usunąć pracownika ze zmiany?'
          }}
        </div>
        <div class="app-dialog-message">
          {{
            isExtraShift(selectedShift)
              ? 'Zmiana dodatkowa zostanie całkowicie usunięta z grafiku.'
              : 'Wakat pozostanie jako nieobsadzony i będzie można przypisać do niego inną osobę.'
          }}
        </div>
        <div class="app-dialog-actions">
          <button class="app-dialog-button app-dialog-cancel" type="button" :disabled="isSaving" @click="showRemoveConfirm = false">Anuluj</button>
          <button class="app-dialog-button app-dialog-delete" type="button" :disabled="isSaving" @click="removeSelectedAssignment">{{ isSaving ? 'Usuwanie...' : 'Usuń' }}</button>
        </div>
      </div>
    </div>

    <div
      v-if="showTimePickerModal"
      class="app-dialog-overlay time-picker-overlay"
      @click.self="closeTimePicker"
      @keydown.esc.prevent.stop="handleTimePickerKeydown"
    >
      <div
        ref="timePickerDialog"
        class="app-dialog-card schedule-time-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Wybierz godzinę"
      >
        <button
          class="modal-close-button"
          type="button"
          aria-label="Zamknij"
          title="Zamknij"
          @click="closeTimePicker"
        >×</button>
        <div class="app-dialog-icon">🕒</div>
        <div class="app-dialog-title">Wybierz godzinę</div>
        <div class="app-dialog-message">Ustaw godzinę i minuty.</div>

        <div class="schedule-time-picker-grid">
          <div class="schedule-time-picker-column">
            <div class="schedule-time-picker-label">Godzina</div>
            <div class="schedule-time-wheel">
              <button
                v-for="hour in hours"
                :key="hour"
                type="button"
                class="schedule-time-wheel-option"
                :class="{ 'schedule-time-wheel-option-active': selectedHour === hour }"
                @click="selectedHour = hour"
              >{{ hour }}</button>
            </div>
          </div>
          <div class="schedule-time-picker-separator">:</div>
          <div class="schedule-time-picker-column">
            <div class="schedule-time-picker-label">Minuty</div>
            <div class="schedule-time-wheel">
              <button
                v-for="minute in minutes"
                :key="minute"
                type="button"
                class="schedule-time-wheel-option"
                :class="{ 'schedule-time-wheel-option-active': selectedMinute === minute }"
                @click="selectedMinute = minute"
              >{{ minute }}</button>
            </div>
          </div>
        </div>

        <div class="schedule-time-picker-preview">{{ selectedHour }}:{{ selectedMinute }}</div>
        <div class="app-dialog-actions">
          <button class="app-dialog-button app-dialog-cancel" type="button" @click="closeTimePicker">Anuluj</button>
          <button class="app-dialog-button app-dialog-ok" type="button" @click="applySelectedTime">Ustaw</button>
        </div>
      </div>
    </div>

    <SchedulePublishChangesDialog
      v-if="scheduleToPublishChanges"
      :schedule="scheduleToPublishChanges"
      @close="closePublishLatestChangesModal"
      @published="closePublishLatestChangesModal"
    />
  </main>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import InfoPopover from '../../components/common/InfoPopover.vue'
import SchedulePublishChangesDialog from '../../components/grafik/SchedulePublishChangesDialog.vue'
import ScheduleGeneratorPreview from '../../components/grafik/ScheduleGeneratorPreview.vue'
import ScheduleGeneratorPreviewBar from '../../components/grafik/ScheduleGeneratorPreviewBar.vue'
import { useScheduleDraftsStore } from '../../stores/scheduleDraftsStore.js'
import { useAuthorizationStore } from '../../stores/authorizationStore.js'
import {
  getCompetencyStars,
  getEmployeeFullName,
  resolveShiftEmployeeName
} from '../../utils/employeeAssignments.js'
import { getEmploymentRuleWarnings } from '../../utils/employmentRules.js'
import { shouldShowEmployeeDayQuickAdd } from '../../utils/scheduleStructure.js'
import {
  assignShiftManually,
  getWorkingRequirementSummaries,
  getWorkingShiftCounters,
  isAutomaticAssignment,
  isExtraShift,
  isSplitShiftSegment,
  splitRegularVacancy
} from '../../utils/scheduleAssignments.js'
import {
  copySplitRequirementToDay,
  getSplitCopyTargetOptions,
  getSplitCopyWarningTargetIds
} from '../../utils/scheduleSplitCopy.js'
import {
  hasAvailabilityRangeWarning,
  shouldShowGeneralOverride
} from '../../utils/scheduleShiftWarnings.js'
import {
  PUBLICATION_STATUSES,
  canPublishSchedule,
  getDefaultPublicationEndDate,
  getPublicationDateKeys,
  getSchedulePublicationErrorMessage
} from '../../utils/schedulePublication.js'
import {
  buildScheduleGeneratorPreviewInput,
  buildScheduleGeneratorPreviewModel,
  getScheduleDayVacancySummary,
  getScheduleVacancyStatus,
  getWarningsLabel
} from '../../utils/scheduleGeneratorPreview.js'
import {
  buildGeneratorApplicationPlan,
  getGeneratorApplicationErrorMessage
} from '../../utils/scheduleGeneratorApplication.js'
import {
  SCHEDULE_GENERATOR_CANCELLED,
  createScheduleGeneratorWorkerRunner
} from '../../utils/scheduleGeneratorWorkerRunner.js'
import {
  moveScheduleEmployee,
  sortScheduleEmployees
} from '../../utils/scheduleEmployeeOrder.js'
import { sortEmployeeVacancyOptions } from '../../utils/scheduleVacancyPresentation.js'
import { getAvailabilityEdgeSplitProposal } from '../../utils/scheduleAvailabilitySplit.js'
import {
  createSplitTimePickerInteraction,
  formatSplitBoundaryInput,
  getSplitBoundaryLabel
} from '../../utils/scheduleSplitTimePicker.js'
import {
  getAvailabilityPresentation
} from '../../utils/scheduleAvailabilityPresentation.js'
import {
  buildPublicationVacanciesMessage
} from '../../utils/schedulePublicationPresentation.js'

const route = useRoute()
const router = useRouter()
const scheduleDraftsStore = useScheduleDraftsStore()
const authorizationStore = useAuthorizationStore()

const isLoading = ref(false)
const loadError = ref('')
const editorError = ref('')
const editorMode = ref(null)
const selectedDay = ref(null)
const selectedShift = ref(null)
const selectedEmployee = ref(null)
const showCandidates = ref(false)
const showOverrideConfirm = ref(false)
const showRemoveConfirm = ref(false)
const showSplitShiftModal = ref(false)
const splitPartCount = ref(2)
const splitBoundaryTimes = ref([])
const splitError = ref('')
const pendingSplitAssignment = ref(null)
const showRestoreSplitModal = ref(false)
const selectedSplitRequirement = ref(null)
const selectedSplitDay = ref(null)
const restoreSplitError = ref('')
const showCopySplitModal = ref(false)
const showCopySplitOverrideConfirm = ref(false)
const selectedCopySourceDay = ref(null)
const selectedCopySourceRequirement = ref(null)
const selectedSplitCopyTargetIds = ref([])
const includeSplitCopyAssignments = ref(false)
const splitCopyError = ref('')
const pendingAssignment = ref(null)
const isSaving = ref(false)
const saveState = ref('')
const matrixScroll = ref(null)
const timePickerDialog = ref(null)
const extraMode = ref('template')
const selectedExtraTemplate = ref(null)
const extraTimeFrom = ref('00:00')
const extraTimeTo = ref('00:00')
const showTimePickerModal = ref(false)
const activeTimeField = ref(null)
const selectedHour = ref('00')
const selectedMinute = ref('00')
const showPublicationModal = ref(false)
const publicationEndDate = ref('')
const publicationError = ref('')
const isPublishing = ref(false)
const publishedSuccessUntil = ref('')
const scheduleToPublishChanges = ref(null)
const showUnpublicationModal = ref(false)
const unpublicationError = ref('')
const isUnpublishing = ref(false)
const showUnpublicationSuccess = ref(false)
const isGenerating = ref(false)
const generatorError = ref('')
const generatorResult = ref(null)
const generatorInput = ref(null)
const showGeneratorApplyModal = ref(false)
const isApplyingGenerator = ref(false)
const showGeneratorUndoModal = ref(false)
const isUndoingGenerator = ref(false)
const generatorActionTitle = ref('')
const generatorActionMessage = ref('')
const vacanciesExpanded = ref(false)
const previewDetailsSection = ref('')
const previewScrollPosition = ref({ left: 0, top: 0 })
const generatorRunner = createScheduleGeneratorWorkerRunner()
let saveStateTimer = null

const splitTimePickerInteraction = createSplitTimePickerInteraction({
  splitModalOpen: showSplitShiftModal,
  pickerOpen: showTimePickerModal,
  activeTimeField,
  boundaryTimes: splitBoundaryTimes,
  selectedHour,
  selectedMinute,
  pickerDialog: timePickerDialog
})

const hours = Array.from(
  { length: 24 },
  (_, index) => String(index).padStart(2, '0')
)
const minutes = Array.from(
  { length: 60 },
  (_, index) => String(index).padStart(2, '0')
)

const schedule = computed(() => scheduleDraftsStore.currentSchedule)
const days = computed(() => scheduleDraftsStore.currentDays)
const splitPreview = computed(() => {
  if (!selectedShift.value || !showSplitShiftModal.value) {
    return { segments: [], error: '' }
  }
  try {
    return {
      segments: splitRegularVacancy({
        shift: selectedShift.value,
        boundaryTimes: [...splitBoundaryTimes.value]
      }),
      error: ''
    }
  } catch (error) {
    return { segments: [], error: error?.message || 'Godziny podziału są nieprawidłowe.' }
  }
})
const splitPreviewSegments = computed(() => splitPreview.value.segments)
const splitPreviewError = computed(() => splitPreview.value.error)
const splitAssignmentPreview = computed(() => {
  if (!pendingSplitAssignment.value || splitPreviewSegments.value.length !== 2) {
    return { employeeSegment: null, vacancySegment: null, candidate: null }
  }

  const assignedIndex = pendingSplitAssignment.value.assignedPart === 'first' ? 0 : 1
  const employeeSegment = splitPreviewSegments.value[assignedIndex]
  const vacancySegment = splitPreviewSegments.value[assignedIndex === 0 ? 1 : 0]
  const candidate = getCandidateInfo(
    pendingSplitAssignment.value.candidate.employee,
    pendingSplitAssignment.value.day,
    employeeSegment
  )

  return { employeeSegment, vacancySegment, candidate }
})
const splitConfirmLabel = computed(() => {
  if (isSaving.value) return 'Zapisywanie...'
  if (!pendingSplitAssignment.value) return 'Podziel'
  return splitAssignmentPreview.value.candidate?.warnings?.length
    ? 'Podziel i wstaw mimo ograniczeń'
    : 'Podziel i wstaw'
})
const canRestoreSelectedSplit = computed(() => (
  Boolean(selectedSplitRequirement.value?.segments?.length) &&
  selectedSplitRequirement.value.segments.every(shift => !shift.employeeId)
))
const splitCopySourceHasAssignments = computed(() => (
  selectedCopySourceRequirement.value?.segments?.some(
    segment => Boolean(segment.employeeId)
  ) || false
))
const splitCopyTargetOptions = computed(() => {
  if (!selectedCopySourceDay.value || !selectedCopySourceRequirement.value) {
    return []
  }
  try {
    return getSplitCopyTargetOptions({
      days: days.value,
      sourceDayId: selectedCopySourceDay.value.id,
      sourceRequirement: selectedCopySourceRequirement.value
    })
  } catch {
    return []
  }
})
const selectedSplitCopyTargets = computed(() => {
  const selected = new Set(selectedSplitCopyTargetIds.value)
  return splitCopyTargetOptions.value.filter(option => (
    selected.has(option.id)
  ))
})
const canGenerateSchedule = computed(() => (
  authorizationStore.hasPermission('can_manage_schedule') &&
  Boolean(schedule.value)
))
const canUndoGeneratorApplication = computed(() => (
  authorizationStore.hasPermission('can_manage_schedule') &&
  Boolean(schedule.value?.lastGeneratorApplication?.operationId)
))
const generatorPreviewModel = computed(() => (
  generatorResult.value && generatorInput.value
    ? buildScheduleGeneratorPreviewModel({
        input: generatorInput.value,
        result: generatorResult.value
      })
    : null
))
const isGeneratorPreview = computed(() => Boolean(generatorPreviewModel.value))
const generatorApplicationPlan = computed(() => {
  if (!generatorPreviewModel.value) return null
  try {
    return buildGeneratorApplicationPlan({
      sourceDays: days.value,
      proposalDays: generatorPreviewModel.value.workspaceDays
    })
  } catch {
    return null
  }
})
const canShowEmployeeOrderControls = computed(() => (
  authorizationStore.hasPermission('can_manage_schedule') &&
  !isGeneratorPreview.value
))
const workspaceDays = computed(() => (
  generatorPreviewModel.value?.workspaceDays || days.value
))
const warningsLabel = computed(() => getWarningsLabel(
  generatorPreviewModel.value?.summary?.warnings || 0
))
const publicationStatusLabel = computed(() => {
  if (
    schedule.value?.publicationStatus ===
    PUBLICATION_STATUSES.PARTIALLY_PUBLISHED
  ) {
    return `Opublikowano do ${formatDate(
      schedule.value.publishedUntil
    )}`
  }

  if (
    schedule.value?.publicationStatus ===
    PUBLICATION_STATUSES.PUBLISHED
  ) {
    return 'Opublikowany'
  }

  return 'Nieopublikowany'
})
const publicationStatusClass = computed(() => (
  schedule.value?.publicationStatus ||
  PUBLICATION_STATUSES.UNPUBLISHED
))
const publicationButtonLabel = computed(() => (
  schedule.value?.publicationStatus ===
  PUBLICATION_STATUSES.PARTIALLY_PUBLISHED
    ? 'Rozszerz publikację'
    : 'Opublikuj grafik'
))
const canCurrentUserPublish = computed(() => canPublishSchedule({
  employeePermissions: authorizationStore.permissions,
  isOwner: authorizationStore.isOwner,
  isFirebaseEmployee: authorizationStore.isFirebaseEmployee
}))
const canShowPublicationButton = computed(() => (
  canCurrentUserPublish.value &&
  schedule.value?.publicationStatus !== PUBLICATION_STATUSES.PUBLISHED
))
const canShowUnpublicationButton = computed(() => (
  canCurrentUserPublish.value && [
    PUBLICATION_STATUSES.PARTIALLY_PUBLISHED,
    PUBLICATION_STATUSES.PUBLISHED
  ].includes(schedule.value?.publicationStatus)
))
const canPublishLatestChanges = computed(() => (
  canCurrentUserPublish.value &&
  schedule.value?.hasUnpublishedChanges === true &&
  [
    PUBLICATION_STATUSES.PARTIALLY_PUBLISHED,
    PUBLICATION_STATUSES.PUBLISHED
  ].includes(schedule.value?.publicationStatus)
))
const publicationMinDate = computed(() => {
  if (!schedule.value) return ''

  try {
    return getPublicationDateKeys({
      schedule: schedule.value,
      publishUntil: schedule.value.dateTo
    })[0] || ''
  } catch {
    return ''
  }
})
const publicationDateKeys = computed(() => {
  if (!schedule.value || !publicationEndDate.value) return []

  try {
    return getPublicationDateKeys({
      schedule: schedule.value,
      publishUntil: publicationEndDate.value
    })
  } catch {
    return []
  }
})
const isPublicationEndDateValid = computed(() => (
  publicationDateKeys.value.length > 0
))
const publicationVacancyCounts = computed(() => {
  const dateKeys = new Set(publicationDateKeys.value)

  return days.value
    .filter(day => dateKeys.has(day.date))
    .reduce((summary, day) => {
      const counters = getWorkingShiftCounters(day.workingShifts)
      summary.partiallyAssignedCount += counters.partiallyAssignedCount
      summary.unfilledCount += Math.max(
        0,
        counters.unfilledCount - counters.partiallyAssignedCount
      )
      return summary
    }, { unfilledCount: 0, partiallyAssignedCount: 0 })
})
const publicationVacanciesMessage = computed(() => (
  buildPublicationVacanciesMessage(publicationVacancyCounts.value)
))
const activeEmployees = computed(() => [...(
  scheduleDraftsStore.planningEmployees || []
)].filter(e => e.aktywny !== false))
const employeesById = computed(() => new Map((
  scheduleDraftsStore.planningEmployees || []
).map(e => [e.id, e])))
const workspaceEmployees = computed(() => {
  const employees = new Map(
    activeEmployees.value.map(employee => [employee.id, employee])
  )

  workspaceDays.value.forEach(day => {
    const workingShifts = day.workingShifts || []

    workingShifts.forEach(shift => {
      if (!shift.employeeId) return

      const currentEmployee = employeesById.value.get(shift.employeeId)
      const existingEmployee = employees.get(shift.employeeId)
      const displayName = resolveShiftEmployeeName(
        shift,
        currentEmployee
      )
      let displayEmployee = {
        id: shift.employeeId,
        displayName,
        aktywny: false,
        isDeleted: true
      }

      if (currentEmployee) {
        displayEmployee = { ...currentEmployee, displayName }
      }

      if (existingEmployee) {
        displayEmployee = { ...existingEmployee, displayName }
      }

      employees.set(
        shift.employeeId,
        displayEmployee
      )
    })
  })

  return sortScheduleEmployees({
    employeeOrder: schedule.value?.employeeOrder,
    employees: [...employees.values()],
    positions: scheduleDraftsStore.planningPositions || []
  })
})
const positionsById = computed(() => new Map((
  scheduleDraftsStore.planningPositions || []
).map(p => [p.id, p])))
const employmentProfilesById = computed(() => new Map((
  scheduleDraftsStore.planningEmploymentProfiles || []
).map(profile => [profile.id, profile])))
const availabilityByDateEmployee = computed(() => {
  const map = new Map()
  scheduleDraftsStore.availabilityEntries.forEach(entry => {
    if (entry.date && entry.employeeId) map.set(`${entry.date}_${entry.employeeId}`, entry)
  })
  return map
})
const totalUnfilled = computed(() => workspaceDays.value.reduce(
  (sum, day) => (
    sum + getWorkingShiftCounters(day.workingShifts).unfilledCount
  ),
  0
))
const candidateList = computed(() => {
  if (!selectedDay.value || !selectedShift.value) return []
  return activeEmployees.value
    .filter(employee => employee.id !== selectedShift.value.employeeId && getCompetencyStars(employee, selectedShift.value.positionId) >= 1)
    .map(employee => getCandidateInfo(employee, selectedDay.value, selectedShift.value))
    .sort(compareCandidates)
})
const employeeAvailableShifts = computed(() => {
  if (!selectedDay.value || !selectedEmployee.value) return []
  const options = getUnfilledShifts(selectedDay.value)
    .filter(shift => getCompetencyStars(selectedEmployee.value, shift.positionId) >= 1)
    .map(shift => {
      const candidate = getCandidateInfo(
        selectedEmployee.value,
        selectedDay.value,
        shift
      )
      const availabilityRecord = availabilityByDateEmployee.value.get(
        `${selectedDay.value.date}_${selectedEmployee.value.id}`
      ) || null
      const splitProposal = candidate.competency >= 1
        ? getAvailabilityEdgeSplitProposal({
            shift,
            availabilityEntry: getEffectiveAvailability(availabilityRecord).entry
          })
        : null

      return { shift, candidate, splitProposal }
    })

  return sortEmployeeVacancyOptions(options, compareCandidates)
})
const extraShiftTemplates = computed(() => {
  if (!selectedDay.value) return []

  const workingShifts = selectedDay.value.workingShifts || []

  return workingShifts
    .filter(shift => !isExtraShift(shift) && shift.positionId)
    .map(shift => {
      const templateKey = `template_${shift.id}`
      const sourceEmployeeName = shift.employeeId
        ? resolveShiftEmployeeName(
            shift,
            employeesById.value.get(shift.employeeId)
          )
        : ''

      return {
        ...shift,
        id: templateKey,
        templateKey,
        sourceEmployeeName,
        employeeId: null,
        employeeNameSnapshot: null
      }
    })
    .sort((first, second) => (
      first.from.localeCompare(second.from) ||
      getPositionName(first).localeCompare(getPositionName(second), 'pl') ||
      first.templateKey.localeCompare(second.templateKey)
    ))
})
const saveStateLabel = computed(() => saveState.value === 'saving' ? 'Zapisywanie...' : saveState.value === 'error' ? 'Błąd zapisu' : 'Zapisano')

onMounted(async () => {
  isLoading.value = true
  try {
    const scheduleId = String(route.params.id || '')
    const loaded = await scheduleDraftsStore.fetchSchedule(scheduleId)
    if (!loaded) return
    await Promise.all([
      scheduleDraftsStore.fetchScheduleDays(scheduleId),
      scheduleDraftsStore.fetchPlanningContext(scheduleId)
    ])
  } catch (error) {
    console.error('Błąd pobierania edytora grafiku:', error)
    loadError.value = error?.message || 'Nie udało się pobrać grafiku.'
  } finally {
    isLoading.value = false
  }
})

onBeforeUnmount(() => {
  generatorRunner.cancel()
  generatorResult.value = null
  generatorInput.value = null
})

const cancelGeneration = () => {
  generatorRunner.cancel()
  isGenerating.value = false
}

const restorePreviewScrollPosition = async () => {
  await nextTick()
  matrixScroll.value?.scrollTo({
    left: previewScrollPosition.value.left,
    top: previewScrollPosition.value.top
  })
}

const closeGeneratorPreview = async () => {
  generatorResult.value = null
  generatorInput.value = null
  previewDetailsSection.value = ''
  await restorePreviewScrollPosition()
}

const openPreviewDetails = section => {
  previewDetailsSection.value = section
}

const generatePreview = async () => {
  if (!canGenerateSchedule.value || isGenerating.value) return

  generatorError.value = ''
  if (!isGeneratorPreview.value) {
    previewScrollPosition.value = {
      left: matrixScroll.value?.scrollLeft || 0,
      top: matrixScroll.value?.scrollTop || 0
    }
  }
  generatorResult.value = null
  generatorInput.value = null
  previewDetailsSection.value = ''
  isGenerating.value = true

  try {
    const input = buildScheduleGeneratorPreviewInput({
      schedule: schedule.value,
      days: days.value,
      planningContext: scheduleDraftsStore.currentPlanningContext
    })
    const result = await generatorRunner.run(input)
    generatorInput.value = input
    generatorResult.value = result
    await restorePreviewScrollPosition()
  } catch (error) {
    if (error?.code !== SCHEDULE_GENERATOR_CANCELLED) {
      console.error('Błąd generatora grafiku:', error)
      generatorError.value = error?.message ||
        'Nie udało się przygotować propozycji grafiku.'
    }
  } finally {
    isGenerating.value = false
  }
}

const closeGeneratorApplyModal = () => {
  if (isApplyingGenerator.value) return
  showGeneratorApplyModal.value = false
}

const openGeneratorApplyModal = () => {
  if (!canGenerateSchedule.value || !generatorApplicationPlan.value) return
  if (!generatorApplicationPlan.value.hasChanges) {
    generatorActionTitle.value = 'Brak zmian do zapisania'
    generatorActionMessage.value = 'Propozycja jest już zgodna z wersją roboczą grafiku.'
    return
  }
  showGeneratorApplyModal.value = true
}

const confirmGeneratorApplication = async () => {
  if (
    isApplyingGenerator.value ||
    !schedule.value ||
    !generatorInput.value ||
    !generatorResult.value ||
    !generatorPreviewModel.value
  ) return

  isApplyingGenerator.value = true
  try {
    await scheduleDraftsStore.applyGeneratorProposal({
      scheduleId: schedule.value.id,
      sourceScheduleId: generatorResult.value.sourceScheduleId,
      expectedScheduleRevision: generatorResult.value.sourceWorkingRevision,
      expectedDayRevisions: Object.fromEntries(
        generatorInput.value.days.map(day => [day.date, day.workingRevision])
      ),
      proposalDays: generatorPreviewModel.value.workspaceDays
    })
    showGeneratorApplyModal.value = false
    await closeGeneratorPreview()
    generatorActionTitle.value = 'Propozycja zastosowana'
    generatorActionMessage.value = 'Automatyczne przydziały zapisano w wersji roboczej. Grafik nie został opublikowany.'
  } catch (error) {
    console.error('Błąd zastosowania propozycji generatora:', error)
    showGeneratorApplyModal.value = false
    generatorActionTitle.value = 'Nie udało się zastosować propozycji'
    generatorActionMessage.value = getGeneratorApplicationErrorMessage(error)
  } finally {
    isApplyingGenerator.value = false
  }
}

const closeGeneratorUndoModal = () => {
  if (isUndoingGenerator.value) return
  showGeneratorUndoModal.value = false
}

const confirmGeneratorUndo = async () => {
  if (isUndoingGenerator.value || !schedule.value) return
  isUndoingGenerator.value = true
  try {
    await scheduleDraftsStore.undoLastGeneratorApplication({
      scheduleId: schedule.value.id
    })
    showGeneratorUndoModal.value = false
    generatorActionTitle.value = 'Generowanie cofnięte'
    generatorActionMessage.value = 'Przywrócono automatyczne przydziały sprzed ostatniego zastosowania. Opublikowany grafik pozostał bez zmian.'
  } catch (error) {
    console.error('Błąd cofania propozycji generatora:', error)
    showGeneratorUndoModal.value = false
    generatorActionTitle.value = 'Nie udało się cofnąć generowania'
    generatorActionMessage.value = getGeneratorApplicationErrorMessage(error)
  } finally {
    isUndoingGenerator.value = false
  }
}

const openPublishLatestChangesModal = () => {
  if (!canPublishLatestChanges.value || !schedule.value) return
  scheduleToPublishChanges.value = schedule.value
}

const closePublishLatestChangesModal = () => {
  scheduleToPublishChanges.value = null
}

const openPublicationModal = () => {
  if (!schedule.value || !canShowPublicationButton.value) return

  publicationError.value = ''
  publicationEndDate.value = getDefaultPublicationEndDate(
    schedule.value
  )
  showPublicationModal.value = true
}

const closePublicationModal = () => {
  if (isPublishing.value) return

  showPublicationModal.value = false
  publicationEndDate.value = ''
  publicationError.value = ''
}

const confirmPublication = async () => {
  if (
    isPublishing.value ||
    !schedule.value ||
    !isPublicationEndDateValid.value
  ) {
    return
  }

  publicationError.value = ''
  isPublishing.value = true

  try {
    const dateKeys = getPublicationDateKeys({
      schedule: schedule.value,
      publishUntil: publicationEndDate.value
    })
    const expectedDayRevisions = Object.fromEntries(
      days.value
        .filter(day => dateKeys.includes(day.date))
        .map(day => [day.date, day.workingRevision])
    )
    const publishedUntil = publicationEndDate.value

    await scheduleDraftsStore.publishSchedule({
      scheduleId: schedule.value.id,
      publishUntil: publishedUntil,
      expectedSchedule: {
        id: schedule.value.id,
        dateFrom: schedule.value.dateFrom,
        dateTo: schedule.value.dateTo,
        lifecycleStatus: schedule.value.lifecycleStatus,
        publicationStatus: schedule.value.publicationStatus,
        publishedUntil: schedule.value.publishedUntil || null,
        publishedRevision:
          Number(schedule.value.publishedRevision) || 0,
        notificationPublicationSequence:
          Number(schedule.value.notificationPublicationSequence) || 0
      },
      expectedDayRevisions
    })

    showPublicationModal.value = false
    publicationEndDate.value = ''
    publishedSuccessUntil.value = publishedUntil
  } catch (error) {
    console.error('Błąd publikowania grafiku:', error)
    publicationError.value = getSchedulePublicationErrorMessage(error)
  } finally {
    isPublishing.value = false
  }
}

const openUnpublicationModal = () => {
  if (!schedule.value || !canShowUnpublicationButton.value) return

  unpublicationError.value = ''
  showUnpublicationModal.value = true
}

const closeUnpublicationModal = () => {
  if (isUnpublishing.value) return

  showUnpublicationModal.value = false
  unpublicationError.value = ''
}

const confirmUnpublication = async () => {
  if (
    isUnpublishing.value ||
    !schedule.value ||
    !canShowUnpublicationButton.value
  ) {
    return
  }

  isUnpublishing.value = true
  unpublicationError.value = ''

  try {
    await scheduleDraftsStore.unpublishSchedule({
      scheduleId: schedule.value.id,
      expectedSchedule: {
        id: schedule.value.id,
        dateFrom: schedule.value.dateFrom,
        dateTo: schedule.value.dateTo,
        publicationStatus: schedule.value.publicationStatus,
        publishedUntil: schedule.value.publishedUntil ?? null,
        publishedRevision:
          Number(schedule.value.publishedRevision) || 0
      }
    })
    showUnpublicationModal.value = false
    showUnpublicationSuccess.value = true
  } catch (error) {
    console.error('Błąd wycofywania publikacji grafiku:', error)
    unpublicationError.value =
      'Nie udało się wycofać publikacji. Odśwież widok i spróbuj ponownie.'
  } finally {
    isUnpublishing.value = false
  }
}

const getEmployeeName = employee => (
  String(employee?.displayName || '').trim() ||
  String(employee?.fullNameSnapshot || '').trim() ||
  getEmployeeFullName(employee) ||
  'Pracownik bez nazwy'
)
const getShiftEmployeeName = shift => resolveShiftEmployeeName(
  shift,
  employeesById.value.get(shift?.employeeId)
)
const getPositionName = shift => {
  const position = positionsById.value.get(shift?.positionId)
  return position?.nazwa || position?.name || shift?.positionNameSnapshot || 'Nieznane stanowisko'
}
const getPositionColor = id => {
  const position = positionsById.value.get(id)
  return position?.kolor || position?.color || '#64748b'
}
const getShiftStyle = shift => ({ '--position-color': getPositionColor(shift.positionId) })
const getRequiredShifts = day => (day?.workingShifts || []).filter(
  shift => !isExtraShift(shift)
)
const getRequiredShiftGroups = day => getWorkingRequirementSummaries(
  day?.workingShifts || []
).map(requirement => {
  const segments = [...requirement.segments].sort((first, second) => (
    Number(first.segmentIndex || 1) - Number(second.segmentIndex || 1)
  ))
  const first = segments[0]
  const last = segments[segments.length - 1]
  return {
    ...requirement,
    segments,
    isSplit: segments.length > 1 && segments.every(isSplitShiftSegment),
    from: first?.requirementFrom || first?.from || '',
    to: first?.requirementTo || last?.to || ''
  }
})
const selectedEmployeeDayAvailability = computed(() => (
  selectedEmployee.value && selectedDay.value
    ? getEmployeeDayAvailability(selectedEmployee.value, selectedDay.value)
    : getAvailabilityPresentation(null)
))
const getUnfilledShifts = day => getRequiredShifts(day).filter(
  shift => !shift.employeeId
)
const hasUnfilledShifts = day => getWorkingShiftCounters(
  day?.workingShifts
).unfilledCount > 0
const getVacancyStatus = (shift, day) => getScheduleVacancyStatus(
  shift,
  day?.workingShifts || []
)
const getRequirementVacancyStatus = (requirement, day) => (
  getScheduleVacancyStatus(requirement.segments[0], day?.workingShifts || [])
)
const getSegmentVacancyStatus = shift => getScheduleVacancyStatus(shift, [shift])
const getVacancySummary = day => getScheduleDayVacancySummary(day)
const getVacancySummaryLabel = day => {
  const summary = getVacancySummary(day)
  return `Brak obsady: ${summary.unfilled}. Częściowo obsadzono: ${summary.partial}. Obsadzono z ostrzeżeniem: ${summary.warning}. Obsadzono prawidłowo: ${summary.filled}.`
}
const getEmployeeShifts = (day, employeeId) => (day?.workingShifts || []).filter(shift => shift.employeeId === employeeId)
const hasAssignableUnfilledShift = (employee, day) => (
  getUnfilledShifts(day).some(shift => (
    getCompetencyStars(employee, shift.positionId) >= 1
  ))
)
const canAssignEmployee = employee => Boolean(
  employee && employee.aktywny !== false && !employee.isDeleted
)
const shouldShowQuickAdd = (employee, day) => (
  canAssignEmployee(employee) &&
  shouldShowEmployeeDayQuickAdd({
    employeeShifts: getEmployeeShifts(day, employee.id),
    hasAssignableVacancy: hasAssignableUnfilledShift(employee, day)
  })
)
const getQuickAddClasses = (employee, day) => ({
  'quick-add-vacancy': hasAssignableUnfilledShift(employee, day),
  'quick-add-extra': !hasAssignableUnfilledShift(employee, day),
  [getEmployeeDayAvailability(employee, day).className]: true
})
const getEmployeeDayAvailability = (employee, day) => (
  getAvailabilityPresentation(
    availabilityByDateEmployee.value.get(`${day.date}_${employee.id}`) || null
  )
)
const getQuickAddActionLabel = (employee, day) => (
  hasAssignableUnfilledShift(employee, day)
    ? 'Obsadź pasujący wakat lub dodaj zmianę dodatkową'
    : 'Dodaj zmianę dodatkową'
)
const getQuickAddTitle = (employee, day) => {
  const availability = getEmployeeDayAvailability(employee, day)
  return `${getQuickAddActionLabel(employee, day)}. Dyspozycja: ${availability.accessibleLabel}`
}
const getQuickAddAriaLabel = (employee, day) => {
  const availability = getEmployeeDayAvailability(employee, day)
  return `Dodaj zmianę: ${getEmployeeName(employee)}, ${formatDateWithWeekday(day.date)}. Dyspozycja: ${availability.accessibleLabel}`
}
const getShiftClasses = shift => {
  if (isExtraShift(shift)) {
    return { extra: true }
  }

  const availabilityType = shift?.decision?.availabilityType

  return {
    automatic: isAutomaticAssignment(shift),
    'availability-unavailable': availabilityType === 'unavailable',
    'availability-preferred-off': availabilityType === 'preferred_off',
    'availability-partial': availabilityType === 'partial',
    'availability-full': ![
      'unavailable',
      'preferred_off',
      'partial'
    ].includes(availabilityType)
  }
}
const getAvailabilityMarkers = shift => {
  const availabilityType = shift?.decision?.availabilityType

  if (availabilityType === 'unavailable') {
    return [{
      className: 'unavailable',
      symbol: '!',
      label: 'Pracownik zaznaczył: nie mogę pracować'
    }]
  }

  if (availabilityType === 'preferred_off') {
    return [{
      className: 'preferred-off',
      symbol: '♥',
      label: 'Pracownik zgłosił prośbę o wolne'
    }]
  }

  if (availabilityType === 'partial') {
    const markers = [{
      className: 'partial',
      symbol: '',
      label: 'Pracownik podał dyspozycję w godzinach'
    }]

    if (hasAvailabilityRangeWarning(shift?.warnings)) {
      markers.push({
        className: 'partial-outside-range',
        symbol: '!',
        label: 'Zmiana wykracza poza godziny dyspozycji pracownika'
      })
    }

    return markers
  }

  return []
}

const getTimeMinutes = value => {
  if (!value) return null
  const [hours, minutes] = value.split(':').map(Number)
  return Number.isFinite(hours) && Number.isFinite(minutes) ? hours * 60 + minutes : null
}
const getTimeRange = (from, to) => {
  const start = getTimeMinutes(from)
  let end = getTimeMinutes(to)
  if (start === null || end === null || start === end) return null
  if (end < start) end += 1440
  return { start, end }
}
const getShiftMinutes = shift => {
  const range = getTimeRange(shift?.from, shift?.to)
  return range ? range.end - range.start : 0
}
const getEmployeeMinutes = id => workspaceDays.value.reduce((total, day) => total + getEmployeeShifts(day, id).reduce((sum, shift) => sum + getShiftMinutes(shift), 0), 0)
const formatMinutes = minutes => `${String(Math.round((minutes / 60) * 10) / 10).replace('.', ',')} h`
const rangesOverlap = (a, b) => {
  const first = getTimeRange(a?.from, a?.to)
  const second = getTimeRange(b?.from, b?.to)
  return Boolean(first && second && first.start < second.end && second.start < first.end)
}

const getEffectiveAvailability = record => {
  if (record?.managerEntry) return { entry: record.managerEntry, source: 'manager' }
  if (record?.employeeEntry) return { entry: record.employeeEntry, source: 'employee' }
  if (record?.type) return { entry: record, source: 'employee' }
  return { entry: { type: 'full' }, source: 'default' }
}
const getAvailabilityInfo = (employee, day, shift) => {
  const record = availabilityByDateEmployee.value.get(`${day.date}_${employee.id}`) || null
  const effective = getEffectiveAvailability(record)
  const type = effective.entry?.type || 'full'
  const warnings = []
  let statusLabel = 'Dostępny'
  let statusClass = 'available'
  let rank = 0

  if (type === 'unavailable') {
    statusLabel = 'Nie może pracować'; statusClass = 'blocked'; rank = 4
    warnings.push('Pracownik oznaczył, że nie może pracować.')
  } else if (type === 'preferred_off') {
    statusLabel = 'Prośba o wolne'; statusClass = 'preferred'; rank = 2
    warnings.push('Pracownik poprosił o wolne.')
  } else if (type === 'partial') {
    const from = effective.entry?.timeFrom || '--:--'
    const to = effective.entry?.timeTo || '--:--'
    const availabilityRange = getTimeRange(from, to)
    const shiftRange = getTimeRange(shift.from, shift.to)
    const covers = Boolean(availabilityRange && shiftRange && availabilityRange.start <= shiftRange.start && availabilityRange.end >= shiftRange.end)
    statusLabel = `Dostępny ${from}–${to}`; statusClass = covers ? 'partial' : 'blocked'; rank = covers ? 1 : 3
    if (!covers) warnings.push(`Dyspozycja ${from}–${to} nie obejmuje całej zmiany.`)
  }
  if (effective.source === 'manager') statusLabel += ' · poprawka managera'
  return { type, source: effective.source, statusLabel, statusClass, rank, warnings }
}
const getCandidateInfo = (
  employee,
  day,
  shift,
  scheduleDays = days.value
) => {
  const availability = getAvailabilityInfo(employee, day, shift)
  const otherShifts = getEmployeeShifts(day, employee.id).filter(item => item.id !== shift.id)
  const warnings = [...availability.warnings]
  let otherShiftLabel = ''
  let rank = availability.rank
  let statusClass = availability.statusClass
  const competency = getCompetencyStars(employee, shift.positionId)
  warnings.push(...getEmploymentRuleWarnings({
    employee,
    profile: employmentProfilesById.value.get(employee.employmentProfileId),
    days: scheduleDays,
    day,
    shift
  }))

  if (shift.positionId && competency < 1) {
    warnings.push('Pracownik nie ma przypisanego tego stanowiska.')
    rank = 5
    statusClass = 'blocked'
  }

  if (otherShifts.length) {
    const hasOverlap = otherShifts.some(item => rangesOverlap(item, shift))

    otherShiftLabel = otherShifts
      .map(item => {
        const typeLabel = isExtraShift(item)
          ? 'Ma już zmianę dodatkową'
          : 'Ma już zmianę'

        return `${typeLabel} ${item.from}–${item.to}`
      })
      .join('. ')

    warnings.push(
      hasOverlap
        ? 'Pracownik ma już inną zmianę w tych godzinach.'
        : 'Pracownik ma już zmianę w tym dniu.'
    )
    rank = 5
    statusClass = 'blocked'
  }
  return {
    employee,
    competency,
    availabilityType: availability.type,
    availabilitySource: availability.source,
    statusLabel: availability.statusLabel,
    statusClass,
    rank,
    warnings,
    otherShiftLabel
  }
}
const splitCopyPreview = computed(() => {
  const sourceRequirement = selectedCopySourceRequirement.value
  const selectedTargets = selectedSplitCopyTargets.value
  if (!sourceRequirement || !selectedTargets.length) {
    return { rows: [], warnings: [], targets: [], error: '' }
  }

  try {
    const sourceAssignments = (sourceRequirement.segments || [])
      .filter(segment => segment.employeeId)
      .map(segment => ({
        segmentIndex: Number(segment.segmentIndex),
        employeeId: segment.employeeId,
        employeeNameSnapshot: getShiftEmployeeName(segment),
        warnings: [],
        decision: null
      }))
    if (
      includeSplitCopyAssignments.value &&
      sourceAssignments.some(assignment => (
        !employeesById.value.has(assignment.employeeId)
      ))
    ) {
      throw new Error(
        'Nie można dołączyć obsady, ponieważ jeden z pracowników nie występuje już w snapshotcie grafiku.'
      )
    }

    const previewDays = days.value.map(day => ({
      ...day,
      workingShifts: (day.workingShifts || []).map(shift => ({ ...shift }))
    }))
    const previewDaysById = new Map(previewDays.map(day => [day.id, day]))

    selectedTargets.forEach(target => {
      const currentDay = previewDaysById.get(target.dayId)
      const copied = copySplitRequirementToDay({
        day: currentDay,
        targetShiftId: target.shiftId,
        sourceRequirement,
        includeAssignments: includeSplitCopyAssignments.value,
        assignments: includeSplitCopyAssignments.value
          ? sourceAssignments
          : []
      })
      previewDaysById.set(target.dayId, copied.day)
      const dayIndex = previewDays.findIndex(day => day.id === target.dayId)
      previewDays[dayIndex] = copied.day
    })

    const warnings = []
    const rows = []
    const targets = selectedTargets.map(target => {
      let targetDay = previewDaysById.get(target.dayId)
      let copiedSegments = (targetDay.workingShifts || [])
        .filter(shift => shift.requirementId === target.shiftId)
        .sort((first, second) => (
          Number(first.segmentIndex) - Number(second.segmentIndex)
        ))

      if (includeSplitCopyAssignments.value) {
        const replacements = new Map()
        copiedSegments.forEach(segment => {
          if (!segment.employeeId) return
          const employee = employeesById.value.get(segment.employeeId)
          if (!employee) return
          const candidate = getCandidateInfo(
            employee,
            targetDay,
            segment,
            previewDays
          )
          const assigned = assignShiftManually(segment, {
            employeeId: employee.id,
            employeeNameSnapshot: getEmployeeName(employee),
            warnings: candidate.warnings,
            decision: {
              competency: candidate.competency,
              availabilityType: candidate.availabilityType,
              availabilitySource: candidate.availabilitySource,
              availabilityLabel: candidate.statusLabel
            }
          })
          replacements.set(segment.id, assigned)
          if (candidate.warnings.length) {
            warnings.push({
              id: `${target.id}:${segment.segmentIndex}:${employee.id}`,
              targetId: target.id,
              dayId: target.dayId,
              date: target.date,
              employeeId: employee.id,
              employeeName: getEmployeeName(employee),
              from: segment.from,
              to: segment.to,
              messages: candidate.warnings
            })
          }
        })
        targetDay = {
          ...targetDay,
          workingShifts: targetDay.workingShifts.map(shift => (
            replacements.get(shift.id) || shift
          ))
        }
        previewDaysById.set(target.dayId, targetDay)
        const dayIndex = previewDays.findIndex(day => day.id === target.dayId)
        previewDays[dayIndex] = targetDay
        copiedSegments = copiedSegments.map(segment => (
          replacements.get(segment.id) || segment
        ))
      }

      rows.push({
        ...target,
        segments: copiedSegments.map(segment => ({
          id: segment.id,
          from: segment.from,
          to: segment.to,
          employeeName: segment.employeeId
            ? getShiftEmployeeName(segment)
            : 'Wolna część'
        }))
      })

      return {
        dayId: target.dayId,
        shiftId: target.shiftId,
        expectedDayRevision: target.expectedDayRevision,
        assignments: copiedSegments
          .filter(segment => segment.employeeId)
          .map(segment => ({
            segmentIndex: Number(segment.segmentIndex),
            employeeId: segment.employeeId,
            employeeNameSnapshot: getShiftEmployeeName(segment),
            warnings: segment.warnings || [],
            decision: segment.decision || null
          }))
      }
    })

    return { rows, warnings, targets, error: '' }
  } catch (error) {
    return {
      rows: [],
      warnings: [],
      targets: [],
      error: error?.message || 'Nie udało się przygotować podglądu kopiowania.'
    }
  }
})
const splitCopyWarningTargetIds = computed(() => (
  getSplitCopyWarningTargetIds(splitCopyPreview.value.warnings)
))
const reevaluateEmployeeAssignments = async employeeIds => {
  const affectedEmployeeIds = new Set(
    (Array.isArray(employeeIds) ? employeeIds : [])
      .filter(Boolean)
  )

  if (!affectedEmployeeIds.size || !schedule.value) return

  const assessments = []

  days.value.forEach(day => {
    const workingShifts = day.workingShifts || []

    workingShifts.forEach(shift => {
      if (!affectedEmployeeIds.has(shift.employeeId)) return

      const employee = employeesById.value.get(shift.employeeId)
      if (!employee) return

      const candidate = getCandidateInfo(employee, day, shift)
      assessments.push({
        dayId: day.id,
        shiftId: shift.id,
        employeeId: employee.id,
        warnings: candidate.warnings
      })
    })
  })

  try {
    await scheduleDraftsStore.updateWorkingShiftAssessments({
      scheduleId: schedule.value.id,
      assessments
    })
  } catch (error) {
    console.error(
      'Błąd ponownej oceny zmian pracownika:',
      error
    )
    throw new Error(
      'Zmiana została zapisana, ale nie udało się odświeżyć oznaczeń ograniczeń. Odśwież widok i spróbuj ponownie.'
    )
  }
}
const compareCandidates = (a, b) => a.rank - b.rank || b.competency - a.competency || getEmployeeName(a.employee).localeCompare(getEmployeeName(b.employee), 'pl')
const formatStars = value => {
  const stars = Math.max(1, Math.min(5, Math.round(Number(value) || 1)))
  return `${'★'.repeat(stars)}${'☆'.repeat(5 - stars)}`
}

const openShift = (day, shift) => {
  editorError.value = ''; selectedDay.value = day; selectedShift.value = shift
  selectedEmployee.value = shift.employeeId
    ? employeesById.value.get(shift.employeeId) || null
    : null
  showCandidates.value = !shift.employeeId; editorMode.value = 'shift'
}
const timeToMinutes = value => {
  const [hour, minute] = String(value || '').split(':').map(Number)
  return (hour * 60) + minute
}
const minutesToTime = value => {
  const normalized = ((value % 1440) + 1440) % 1440
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`
}
const normalizeTimeEntry = value => {
  const match = /^(\d{1,2}):(\d{1,2})$/.exec(String(value || '').trim())
  if (!match) return null
  const hour = Number(match[1])
  const minute = Number(match[2])
  if (hour > 23 || minute > 59) return null
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`
}
const setExtraTime = (field, value) => {
  if (field === 'from') extraTimeFrom.value = value
  else extraTimeTo.value = value
}
const getExtraTime = field => (
  field === 'from' ? extraTimeFrom.value : extraTimeTo.value
)
const handleExtraTimeInput = (field, event) => {
  const formatted = formatSplitBoundaryInput(event?.target?.value)
  setExtraTime(field, formatted)
  if (event?.target && event.target.value !== formatted) {
    event.target.value = formatted
  }
  editorError.value = ''
  pendingAssignment.value = null
}
const normalizeExtraTime = field => {
  const normalized = normalizeTimeEntry(getExtraTime(field))
  if (normalized) {
    setExtraTime(field, normalized)
    editorError.value = ''
  }
}
const getNormalizedExtraTimes = () => {
  const from = normalizeTimeEntry(extraTimeFrom.value)
  const to = normalizeTimeEntry(extraTimeTo.value)

  if (!from || !to) {
    editorError.value =
      'Wpisz pełne, prawidłowe godziny rozpoczęcia i zakończenia.'
    return null
  }
  if (from === to) {
    editorError.value =
      'Godzina rozpoczęcia i zakończenia muszą być różne.'
    return null
  }

  extraTimeFrom.value = from
  extraTimeTo.value = to
  return { from, to }
}
const normalizeSplitBoundary = index => {
  const normalized = normalizeTimeEntry(splitBoundaryTimes.value[index])
  if (normalized) splitBoundaryTimes.value[index] = normalized
  splitError.value = ''
}
const handleSplitBoundaryInput = (index, event) => {
  const formatted = formatSplitBoundaryInput(event?.target?.value)
  splitBoundaryTimes.value[index] = formatted
  if (event?.target && event.target.value !== formatted) {
    event.target.value = formatted
  }
  splitError.value = ''
}
const keepSplitFieldVisible = async event => {
  const field = event?.currentTarget
  await nextTick()
  field?.scrollIntoView?.({ block: 'center', behavior: 'smooth' })
}
const resetSplitBoundaries = () => {
  if (!selectedShift.value) return
  const start = timeToMinutes(selectedShift.value.from)
  let end = timeToMinutes(selectedShift.value.to)
  if (end <= start) end += 1440
  splitBoundaryTimes.value = Array.from(
    { length: splitPartCount.value - 1 },
    (_, index) => {
      const raw = start + ((end - start) * (index + 1) / splitPartCount.value)
      return minutesToTime(Math.round(raw))
    }
  )
  splitError.value = ''
}
const openSplitShiftModal = () => {
  pendingSplitAssignment.value = null
  splitPartCount.value = 2
  resetSplitBoundaries()
  showSplitShiftModal.value = true
}
const openSplitAndAssign = item => {
  if (
    isSaving.value ||
    !item?.splitProposal ||
    !selectedEmployee.value ||
    !selectedDay.value
  ) return

  selectedShift.value = item.shift
  pendingSplitAssignment.value = {
    candidate: item.candidate,
    day: selectedDay.value,
    shift: item.shift,
    assignedPart: item.splitProposal.assignedPart
  }
  splitPartCount.value = 2
  splitBoundaryTimes.value = [item.splitProposal.boundaryTime]
  splitError.value = ''
  showSplitShiftModal.value = true
}
const closeSplitShiftModal = () => {
  if (isSaving.value) return
  showSplitShiftModal.value = false
  splitError.value = ''
  pendingSplitAssignment.value = null
}
const openSplitBoundaryPicker = async (index, event) => {
  splitError.value = ''
  await splitTimePickerInteraction.open(index, event?.currentTarget || null)
}
const confirmSplitShift = async () => {
  if (pendingSplitAssignment.value) {
    await confirmSplitAndAssign()
    return
  }
  if (
    isSaving.value ||
    !schedule.value ||
    !selectedDay.value ||
    !selectedShift.value
  ) return
  isSaving.value = true
  splitError.value = ''
  setSaveState('saving')
  try {
    await scheduleDraftsStore.splitWorkingShift({
      scheduleId: schedule.value.id,
      dayId: selectedDay.value.id,
      shiftId: selectedShift.value.id,
      boundaryTimes: [...splitBoundaryTimes.value],
      expectedScheduleRevision: schedule.value.workingRevision,
      expectedDayRevision: selectedDay.value.workingRevision
    })
    showSplitShiftModal.value = false
    closeEditorModalAfterSave()
    setSaveState('saved')
  } catch (error) {
    console.error('Błąd podziału wakatu:', error)
    splitError.value = error?.message || 'Nie udało się podzielić wakatu.'
    setSaveState('error')
  } finally {
    isSaving.value = false
  }
}
const confirmSplitAndAssign = async () => {
  if (
    isSaving.value ||
    !schedule.value ||
    !selectedDay.value ||
    !selectedShift.value ||
    !pendingSplitAssignment.value ||
    !splitAssignmentPreview.value.employeeSegment ||
    !splitAssignmentPreview.value.candidate
  ) return

  const operation = pendingSplitAssignment.value
  const candidate = splitAssignmentPreview.value.candidate
  isSaving.value = true
  splitError.value = ''
  setSaveState('saving')
  try {
    await scheduleDraftsStore.splitAndAssignWorkingShift({
      scheduleId: schedule.value.id,
      dayId: selectedDay.value.id,
      shiftId: selectedShift.value.id,
      boundaryTime: splitBoundaryTimes.value[0],
      assignedPart: operation.assignedPart,
      employeeId: candidate.employee.id,
      employeeNameSnapshot: getEmployeeName(candidate.employee),
      warnings: candidate.warnings,
      decision: {
        competency: candidate.competency,
        availabilityType: candidate.availabilityType,
        availabilitySource: candidate.availabilitySource,
        availabilityLabel: candidate.statusLabel
      },
      expectedScheduleRevision: schedule.value.workingRevision,
      expectedDayRevision: selectedDay.value.workingRevision
    })
    await reevaluateEmployeeAssignments([candidate.employee.id])
    showSplitShiftModal.value = false
    pendingSplitAssignment.value = null
    closeEditorModalAfterSave()
    setSaveState('saved')
  } catch (error) {
    console.error('Błąd podziału i przypisania wakatu:', error)
    splitError.value = error?.message ||
      'Nie udało się podzielić zmiany i przypisać pracownika.'
    setSaveState('error')
  } finally {
    isSaving.value = false
  }
}
const openRestoreSplitModal = (day, requirement) => {
  selectedSplitDay.value = day
  selectedSplitRequirement.value = requirement
  restoreSplitError.value = ''
  showRestoreSplitModal.value = true
}
const openCopySplitModal = (day, requirement) => {
  selectedCopySourceDay.value = day
  selectedCopySourceRequirement.value = requirement
  selectedSplitCopyTargetIds.value = []
  includeSplitCopyAssignments.value = false
  splitCopyError.value = ''
  showCopySplitOverrideConfirm.value = false
  showCopySplitModal.value = true
}
const resetCopySplitModal = () => {
  showCopySplitModal.value = false
  showCopySplitOverrideConfirm.value = false
  selectedCopySourceDay.value = null
  selectedCopySourceRequirement.value = null
  selectedSplitCopyTargetIds.value = []
  includeSplitCopyAssignments.value = false
  splitCopyError.value = ''
}
const closeCopySplitModal = () => {
  if (isSaving.value) return
  resetCopySplitModal()
}
const toggleSplitCopyTarget = targetId => {
  const selected = new Set(selectedSplitCopyTargetIds.value)
  if (selected.has(targetId)) selected.delete(targetId)
  else selected.add(targetId)
  selectedSplitCopyTargetIds.value = [...selected]
  splitCopyError.value = ''
}
const requestSplitCopy = () => {
  splitCopyError.value = splitCopyPreview.value.error
  if (splitCopyError.value || !splitCopyPreview.value.targets.length) {
    if (!splitCopyError.value) {
      splitCopyError.value = 'Wybierz co najmniej jeden wakat docelowy.'
    }
    return
  }
  if (splitCopyPreview.value.warnings.length) {
    showCopySplitOverrideConfirm.value = true
    return
  }
  saveSplitCopy()
}
const saveSplitCopy = async () => {
  if (
    isSaving.value ||
    !schedule.value ||
    !selectedCopySourceDay.value ||
    !selectedCopySourceRequirement.value ||
    !splitCopyPreview.value.targets.length
  ) return

  isSaving.value = true
  splitCopyError.value = ''
  showCopySplitOverrideConfirm.value = false
  setSaveState('saving')
  try {
    await scheduleDraftsStore.copySplitWorkingShift({
      scheduleId: schedule.value.id,
      sourceDayId: selectedCopySourceDay.value.id,
      sourceRequirementId:
        selectedCopySourceRequirement.value.requirementId,
      targets: splitCopyPreview.value.targets,
      includeAssignments: includeSplitCopyAssignments.value,
      expectedScheduleRevision: schedule.value.workingRevision,
      expectedSourceDayRevision:
        selectedCopySourceDay.value.workingRevision
    })
    resetCopySplitModal()
    setSaveState('saved')
  } catch (error) {
    console.error('Błąd kopiowania podziału:', error)
    splitCopyError.value =
      error?.message || 'Nie udało się skopiować podziału.'
    setSaveState('error')
  } finally {
    isSaving.value = false
  }
}
const closeRestoreSplitModal = () => {
  if (isSaving.value) return
  showRestoreSplitModal.value = false
  selectedSplitDay.value = null
  selectedSplitRequirement.value = null
  restoreSplitError.value = ''
}
const confirmRestoreSplit = async () => {
  if (
    isSaving.value ||
    !canRestoreSelectedSplit.value ||
    !schedule.value ||
    !selectedSplitDay.value ||
    !selectedSplitRequirement.value
  ) return

  isSaving.value = true
  restoreSplitError.value = ''
  setSaveState('saving')
  try {
    await scheduleDraftsStore.restoreSplitWorkingShift({
      scheduleId: schedule.value.id,
      dayId: selectedSplitDay.value.id,
      requirementId: selectedSplitRequirement.value.requirementId,
      expectedScheduleRevision: schedule.value.workingRevision,
      expectedDayRevision: selectedSplitDay.value.workingRevision
    })
    showRestoreSplitModal.value = false
    selectedSplitDay.value = null
    selectedSplitRequirement.value = null
    setSaveState('saved')
  } catch (error) {
    console.error('Błąd cofania podziału wakatu:', error)
    restoreSplitError.value = error?.message || 'Nie udało się cofnąć podziału wakatu.'
    setSaveState('error')
  } finally {
    isSaving.value = false
  }
}
const openEmployeeDay = (employee, day) => {
  editorError.value = ''; selectedEmployee.value = employee; selectedDay.value = day; selectedShift.value = null
  showCandidates.value = false; editorMode.value = 'employeeDay'
}
const openExtraShift = (employee, day) => {
  editorError.value = ''
  selectedEmployee.value = employee
  selectedDay.value = day
  selectedShift.value = null
  showCandidates.value = false
  extraMode.value = 'template'
  selectedExtraTemplate.value = null
  extraTimeFrom.value = '00:00'
  extraTimeTo.value = '00:00'
  editorMode.value = 'extra'
}
const setExtraMode = mode => {
  if (isSaving.value || !['template', 'custom'].includes(mode)) return
  extraMode.value = mode
  editorError.value = ''
  pendingAssignment.value = null
  showOverrideConfirm.value = false
  if (mode === 'custom') selectedExtraTemplate.value = null
}
const selectExtraTemplate = templateShift => {
  if (isSaving.value || !templateShift) return
  selectedExtraTemplate.value = templateShift
  extraTimeFrom.value = templateShift.from
  extraTimeTo.value = templateShift.to
  editorError.value = ''
  pendingAssignment.value = null
  showOverrideConfirm.value = false
}
const closeEditorModal = () => {
  if (isSaving.value) return
  showSplitShiftModal.value = false; splitError.value = ''
  editorMode.value = null; selectedDay.value = null; selectedShift.value = null; selectedEmployee.value = null
  showCandidates.value = false; editorError.value = ''; extraMode.value = 'template'
  selectedExtraTemplate.value = null
  showTimePickerModal.value = false; activeTimeField.value = null
  pendingSplitAssignment.value = null
}
const closeEditorModalAfterSave = () => {
  showSplitShiftModal.value = false; splitError.value = ''
  editorMode.value = null; selectedDay.value = null; selectedShift.value = null; selectedEmployee.value = null
  showCandidates.value = false; editorError.value = ''; extraMode.value = 'template'
  selectedExtraTemplate.value = null
  showTimePickerModal.value = false; activeTimeField.value = null
  pendingSplitAssignment.value = null
}
const attemptAssignment = (candidate, day, shift) => {
  pendingAssignment.value = {
    operation: 'assign',
    candidate,
    day,
    shift
  }
  if (candidate.warnings.length) showOverrideConfirm.value = true
  else saveAssignment(pendingAssignment.value)
}
const attemptExtraTemplate = () => {
  if (
    isSaving.value ||
    !selectedEmployee.value ||
    !selectedDay.value ||
    !selectedExtraTemplate.value
  ) return

  const normalizedTimes = getNormalizedExtraTimes()
  if (!normalizedTimes) return

  const templateShift = selectedExtraTemplate.value
  const virtualShift = {
    ...templateShift,
    from: normalizedTimes.from,
    to: normalizedTimes.to,
    employeeId: null,
    employeeNameSnapshot: null
  }

  const candidate = getCandidateInfo(
    selectedEmployee.value,
    selectedDay.value,
    virtualShift
  )
  const operation = {
    operation: 'extra',
    candidate,
    day: selectedDay.value,
    shift: virtualShift,
    extraData: {
      positionId: templateShift.positionId,
      positionNameSnapshot: getPositionName(templateShift),
      positionColorSnapshot:
        templateShift.positionColorSnapshot ?? null,
      from: normalizedTimes.from,
      to: normalizedTimes.to
    }
  }

  pendingAssignment.value = operation

  if (candidate.warnings.length) {
    showOverrideConfirm.value = true
  } else {
    saveExtraAssignment(operation)
  }
}
const attemptCustomExtra = () => {
  if (isSaving.value || !selectedEmployee.value || !selectedDay.value) return

  const normalizedTimes = getNormalizedExtraTimes()
  if (!normalizedTimes) return

  const virtualShift = {
    id: 'custom-extra-preview',
    positionId: null,
    positionNameSnapshot: 'Bez stanowiska',
    from: normalizedTimes.from,
    to: normalizedTimes.to,
    employeeId: null
  }
  const candidate = getCandidateInfo(
    selectedEmployee.value,
    selectedDay.value,
    virtualShift
  )
  const operation = {
    operation: 'extra',
    candidate,
    day: selectedDay.value,
    shift: virtualShift,
    extraData: {
      positionId: null,
      positionNameSnapshot: 'Bez stanowiska',
      from: normalizedTimes.from,
      to: normalizedTimes.to
    }
  }

  pendingAssignment.value = operation

  if (candidate.warnings.length) {
    showOverrideConfirm.value = true
  } else {
    saveExtraAssignment(operation)
  }
}
const cancelOverride = () => {
  if (!isSaving.value) { showOverrideConfirm.value = false; pendingAssignment.value = null }
}
const confirmOverride = async () => {
  if (!pendingAssignment.value) return
  showOverrideConfirm.value = false

  if (pendingAssignment.value.operation === 'extra') {
    await saveExtraAssignment(pendingAssignment.value)
  } else {
    await saveAssignment(pendingAssignment.value)
  }
}
const saveAssignment = async payload => {
  if (isSaving.value || !schedule.value) return
  isSaving.value = true; editorError.value = ''; setSaveState('saving')
  try {
    const previousEmployeeId = payload.shift.employeeId || null

    await scheduleDraftsStore.updateWorkingShift({
      scheduleId: schedule.value.id,
      dayId: payload.day.id,
      shiftId: payload.shift.id,
      employeeId: payload.candidate.employee.id,
      employeeNameSnapshot: getEmployeeName(
        payload.candidate.employee
      ),
      warnings: payload.candidate.warnings,
      decision: {
        competency: payload.candidate.competency,
        availabilityType: payload.candidate.availabilityType,
        availabilitySource: payload.candidate.availabilitySource,
        availabilityLabel: payload.candidate.statusLabel
      }
    })
    await reevaluateEmployeeAssignments([
      previousEmployeeId,
      payload.candidate.employee.id
    ])
    pendingAssignment.value = null; showOverrideConfirm.value = false; closeEditorModalAfterSave(); setSaveState('saved')
  } catch (error) {
    console.error('Błąd przypisywania pracownika:', error)
    editorError.value = error?.message || 'Nie udało się przypisać pracownika.'; setSaveState('error')
  } finally { isSaving.value = false }
}
const saveExtraAssignment = async payload => {
  if (isSaving.value || !schedule.value) return

  isSaving.value = true
  editorError.value = ''
  setSaveState('saving')

  try {
    await scheduleDraftsStore.addExtraShift({
      scheduleId: schedule.value.id,
      dayId: payload.day.id,
      employeeId: payload.candidate.employee.id,
      employeeNameSnapshot: getEmployeeName(
        payload.candidate.employee
      ),
      positionId: payload.extraData.positionId,
      positionNameSnapshot:
        payload.extraData.positionNameSnapshot,
      positionColorSnapshot:
        payload.extraData.positionColorSnapshot,
      from: payload.extraData.from,
      to: payload.extraData.to,
      warnings: payload.candidate.warnings,
      decision: {
        competency: payload.candidate.competency,
        availabilityType: payload.candidate.availabilityType,
        availabilitySource: payload.candidate.availabilitySource,
        availabilityLabel: payload.candidate.statusLabel
      }
    })
    await reevaluateEmployeeAssignments([
      payload.candidate.employee.id
    ])

    pendingAssignment.value = null
    showOverrideConfirm.value = false
    closeEditorModalAfterSave()
    setSaveState('saved')
  } catch (error) {
    console.error('Błąd dodawania zmiany dodatkowej:', error)
    editorError.value =
      error?.message || 'Nie udało się dodać zmiany dodatkowej.'
    setSaveState('error')
  } finally {
    isSaving.value = false
  }
}
const removeSelectedAssignment = async () => {
  if (isSaving.value || !schedule.value || !selectedDay.value || !selectedShift.value) return
  isSaving.value = true; editorError.value = ''; setSaveState('saving')
  try {
    const removedEmployeeId = selectedShift.value.employeeId || null

    if (isExtraShift(selectedShift.value)) {
      await scheduleDraftsStore.removeExtraShift({
        scheduleId: schedule.value.id,
        dayId: selectedDay.value.id,
        shiftId: selectedShift.value.id
      })
    } else {
      await scheduleDraftsStore.updateWorkingShift({
        scheduleId: schedule.value.id,
        dayId: selectedDay.value.id,
        shiftId: selectedShift.value.id,
        employeeId: null
      })
    }
    await reevaluateEmployeeAssignments([removedEmployeeId])
    showRemoveConfirm.value = false; closeEditorModalAfterSave(); setSaveState('saved')
  } catch (error) {
    console.error('Błąd usuwania pracownika:', error)
    showRemoveConfirm.value = false; editorError.value = error?.message || 'Nie udało się usunąć pracownika.'; setSaveState('error')
  } finally { isSaving.value = false }
}
const setSaveState = state => {
  saveState.value = state
  if (saveStateTimer) clearTimeout(saveStateTimer)
  if (state !== 'saving') saveStateTimer = setTimeout(() => { saveState.value = '' }, 2600)
}
const moveEmployeeRow = async (employeeId, direction) => {
  if (
    isSaving.value ||
    !canShowEmployeeOrderControls.value ||
    !schedule.value
  ) return

  const currentOrder = workspaceEmployees.value.map(employee => employee.id)
  const nextOrder = moveScheduleEmployee({
    employeeOrder: currentOrder,
    employeeId,
    direction
  })
  if (nextOrder.join('::') === currentOrder.join('::')) return

  isSaving.value = true
  editorError.value = ''
  setSaveState('saving')
  try {
    await scheduleDraftsStore.saveEmployeeOrder({
      scheduleId: schedule.value.id,
      employeeOrder: nextOrder
    })
    setSaveState('saved')
  } catch (error) {
    console.error('Błąd zapisu kolejności pracowników:', error)
    editorError.value = error?.message ||
      'Nie udało się zapisać kolejności pracowników.'
    setSaveState('error')
  } finally {
    isSaving.value = false
  }
}
const getAssignmentSourceLabel = shift => {
  if (isAutomaticAssignment(shift)) {
    return 'Przydział generatora'
  }

  return shouldShowGeneralOverride(shift)
    ? 'Z pominięciem ograniczeń'
    : 'Ręczne przypisanie managera'
}
const openExtraTimePicker = field => {
  activeTimeField.value = field

  const currentValue = field === 'from'
    ? extraTimeFrom.value
    : extraTimeTo.value
  const [hour = '00', minute = '00'] = currentValue.split(':')

  selectedHour.value = hour
  selectedMinute.value = minutes.includes(minute) ? minute : '00'
  showTimePickerModal.value = true
}
const closeTimePicker = async () => {
  if (String(activeTimeField.value || '').startsWith('split:')) {
    await splitTimePickerInteraction.close()
    return
  }
  showTimePickerModal.value = false
  activeTimeField.value = null
}
const applySelectedTime = async () => {
  if (!activeTimeField.value) return

  const value = `${selectedHour.value}:${selectedMinute.value}`

  if (activeTimeField.value.startsWith('split:')) {
    await splitTimePickerInteraction.apply()
    splitError.value = ''
    return
  } else if (activeTimeField.value === 'from') {
    extraTimeFrom.value = value
  } else {
    extraTimeTo.value = value
  }

  await closeTimePicker()
}
const handleTimePickerKeydown = async event => {
  if (String(activeTimeField.value || '').startsWith('split:')) {
    await splitTimePickerInteraction.handleKeydown(event)
    return
  }
  await closeTimePicker()
}

const getDateFromKey = key => {
  if (!key) return null
  const [year, month, day] = key.split('-').map(Number)
  return new Date(year, month - 1, day)
}
const formatDate = key => {
  const date = getDateFromKey(key)
  return date ? new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit', year: 'numeric' }).format(date) : 'Brak daty'
}
const formatDateWithWeekday = key => {
  const date = getDateFromKey(key)
  if (!date) return key
  const value = new Intl.DateTimeFormat('pl-PL', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' }).format(date)
  return value.charAt(0).toUpperCase() + value.slice(1)
}
const formatWeekday = key => {
  const date = getDateFromKey(key)
  const weekdayLabels = ['nd.', 'pn.', 'wt.', 'śr.', 'czw.', 'pt.', 'sb.']
  return date ? weekdayLabels[date.getDay()] : ''
}
const formatDayMonth = key => {
  const date = getDateFromKey(key)
  return date ? new Intl.DateTimeFormat('pl-PL', { day: '2-digit', month: '2-digit' }).format(date) : key
}
</script>

<style scoped>
.editor-page{padding-top:4px}.editor-header,.matrix-card,.editor-state{width:100%;max-width:1180px;margin-right:auto;margin-left:auto;box-sizing:border-box}.editor-header,.matrix-card{border:1px solid #e2e8f0;border-radius:22px;background:#fff;box-shadow:0 10px 30px rgba(15,23,42,.07)}.editor-header{padding:20px}.heading-row{display:flex;align-items:flex-start;justify-content:space-between;gap:14px}.kicker,.modal-kicker{margin-bottom:6px;color:#1d4ed8;font-size:12px;font-weight:900;letter-spacing:.08em;text-transform:uppercase}.heading-row h3{margin:0 0 5px;color:#111827;font-size:23px}.heading-row p{margin:0;color:#64748b;font-size:14px;font-weight:650}.status-badge{flex:0 0 auto;padding:6px 10px;border-radius:999px;color:#1d4ed8;background:#dbeafe;font-size:11px;font-weight:900;text-transform:uppercase}.summary-grid{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));gap:10px;margin-top:16px}.summary-grid div{display:flex;align-items:center;flex-direction:column;padding:11px 8px;border-radius:13px;background:#f8fafc}.summary-grid strong{color:#111827;font-size:20px}.summary-grid span{margin-top:3px;color:#64748b;font-size:11px;font-weight:700}.matrix-card{margin-top:14px;overflow:hidden}.matrix-toolbar{display:flex;align-items:center;justify-content:space-between;gap:14px;padding:15px 17px;border-bottom:1px solid #e2e8f0}.matrix-toolbar>div:first-child{display:flex;flex-direction:column;gap:3px}.matrix-toolbar strong{color:#111827;font-size:15px}.matrix-toolbar span{color:#64748b;font-size:12px}.toolbar-actions{display:flex;align-items:center;gap:7px;flex-wrap:wrap}.toolbar-actions button{min-height:35px;padding:0 10px;border:1px solid #cbd5e1;border-radius:10px;color:#334155;background:#fff;font-size:12px;font-weight:750}.save-state{padding:5px 8px;border-radius:9px;font-weight:800}.save-state.saving{color:#854d0e;background:#fef3c7}.save-state.saved{color:#166534;background:#dcfce7}.save-state.error{color:#b91c1c;background:#fee2e2}.extra-legend{display:flex;align-items:center;gap:5px;color:#1d4ed8!important;font-weight:800}.extra-legend b{display:inline-flex;width:22px;height:22px;align-items:center;justify-content:center;border-radius:7px;color:#fff;background:#2563eb;font-size:16px}.matrix-scroll{max-height:calc(100dvh - 285px);overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch}.matrix-table{width:max-content;min-width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed}.matrix-table th,.matrix-table td{box-sizing:border-box;border-right:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb}.matrix-table thead th{position:sticky;z-index:4;top:0;height:54px;background:#f8fafc}.day-head{width:132px;min-width:132px;padding:7px 6px;color:#475569;text-align:center}.day-head span,.day-head strong{display:block}.day-head span{font-size:11px;text-transform:uppercase}.day-head strong{margin-top:2px;color:#111827;font-size:13px}.person-cell{position:sticky;z-index:3;left:0;width:154px;min-width:154px;max-width:154px;padding:10px;background:#fff;text-align:left}.corner{z-index:6!important;background:#f8fafc!important;color:#475569;font-size:12px;text-transform:uppercase}.person-cell strong,.person-cell span{display:block}.person-cell strong{color:#111827;font-size:12px;line-height:1.3}.person-cell span{margin-top:3px;color:#64748b;font-size:11px}.employee-row-heading{display:flex;align-items:center;justify-content:space-between;gap:5px}.employee-row-heading>div:first-child{min-width:0}.employee-row-heading strong{overflow:hidden;text-overflow:ellipsis}.employee-order-actions{display:flex;flex:0 0 auto;gap:3px}.employee-order-actions button{display:grid;width:24px;height:28px;place-items:center;padding:0;border:1px solid #cbd5e1;border-radius:7px;color:#1d4ed8;background:#eff6ff;font-size:14px;font-weight:900}.employee-order-actions button:disabled{color:#94a3b8;background:#f8fafc;opacity:.55}.matrix-table td{width:132px;min-width:132px;height:74px;padding:5px;vertical-align:top;background:#fff}.unfilled-row td,.unfilled-row .person-cell{background:#fff8f8}.matrix-cell-content{display:flex;min-height:62px;flex-direction:column;gap:5px}.shift-pill{width:100%;padding:7px 7px 7px 9px;border:0;border-left:4px solid var(--position-color);border-radius:10px;color:#1f2937;background:color-mix(in srgb,var(--position-color) 15%,white);text-align:left}.shift-pill:active{transform:scale(.98)}.shift-pill strong,.shift-pill span,.shift-pill em{display:block}.shift-pill strong{font-size:11px}.shift-pill span{margin-top:2px;overflow:hidden;font-size:10px;font-weight:700;text-overflow:ellipsis;white-space:nowrap}.shift-pill em{margin-top:3px;color:#b91c1c;font-size:9px;font-style:normal;font-weight:800}.shift-pill .override-icon{display:inline;color:#d97706}.shift-pill.extra .override-message{color:#b91c1c}.shift-pill.unfilled{border-top:1px solid #fecaca;border-right:1px solid #fecaca;border-bottom:1px solid #fecaca;background:#fff1f2}.shift-pill.extra{border:1px solid #60a5fa;border-left:4px solid #2563eb;color:#1e3a8a;background:#dbeafe}.shift-pill.extra em{color:#1d4ed8}.cell-add-actions{display:flex;justify-content:center;gap:6px;margin-top:auto}.add-button{width:28px;min-height:26px;border:0;border-radius:9px;color:#fff;font-size:18px;font-weight:700}.empty-mark{margin:auto;color:#cbd5e1;font-size:16px}.editor-state{padding:28px 20px;border:1px solid #e2e8f0;border-radius:20px;color:#64748b;background:#fff;text-align:center}.editor-state.error{color:#b91c1c;background:#fff7f7}.editor-modal-overlay{z-index:3000}.editor-modal{width:min(94vw,560px);max-height:min(86dvh,760px);overflow-y:auto;text-align:left}.modal-close-button{position:sticky;z-index:8;top:0;display:grid;width:40px;height:40px;margin:-8px -4px 5px auto;padding:0;place-items:center;border:1px solid #fecaca;border-radius:50%;color:#dc2626;background:#fff1f2;box-shadow:0 5px 14px rgba(220,38,38,.14);font-size:27px;font-weight:500;line-height:1}.modal-close-button:active{transform:scale(.94);background:#fee2e2}.modal-close-button:disabled{cursor:not-allowed;opacity:.45}.modal-title{margin-bottom:2px;text-align:left}.modal-time,.extra-employee-name{color:#475569;font-size:16px;font-weight:800}.current-assignment{display:flex;flex-direction:column;gap:4px;margin-top:17px;padding:14px;border-radius:15px;background:#f1f5f9}.current-assignment span,.current-assignment small{color:#64748b;font-size:11px;font-weight:700}.current-assignment strong{color:#111827;font-size:17px}.assignment-warnings,.warning-list{display:flex;flex-direction:column;gap:5px;margin-top:11px;padding:12px;border:1px solid #fed7aa;border-radius:13px;color:#9a3412;background:#fff7ed;font-size:12px}.main-actions{display:grid;grid-template-columns:1fr 1fr;gap:9px;margin-top:15px}.main-actions button,.candidate-card>button,.employee-shift-card>button,.create-extra-button{min-height:42px;border:0;border-radius:12px;font-size:13px;font-weight:800}.change-button,.candidate-card>button,.employee-shift-card>button,.create-extra-button{color:#fff;background:#2563eb}.remove-button{color:#b91c1c;background:#fee2e2}.section-title{margin:18px 0 9px;color:#334155;font-size:13px;font-weight:900;text-transform:uppercase}.candidate-list,.employee-shift-list{display:grid;gap:9px}.candidate-card,.employee-shift-card{padding:12px;border:1px solid #e2e8f0;border-radius:15px;background:#fff}.candidate-main{display:flex;align-items:flex-start;justify-content:space-between;gap:10px}.candidate-main>div,.employee-shift-card>div{display:flex;flex-direction:column;gap:3px}.candidate-main strong,.employee-shift-card strong{color:#111827;font-size:14px}.candidate-main>div>span{color:#d97706;font-size:13px}.candidate-status{display:inline-block;padding:5px 7px;border-radius:8px;font-size:10px;font-weight:850;line-height:1.25;text-align:center}.candidate-status.available{color:#166534;background:#dcfce7}.candidate-status.partial{color:#1d4ed8;background:#dbeafe}.candidate-status.preferred{color:#92400e;background:#fef3c7}.candidate-status.blocked{color:#b91c1c;background:#fee2e2}.other-shift{margin-top:8px;padding:7px 9px;border-radius:9px;color:#b91c1c;background:#fef2f2;font-size:11px;font-weight:800}.candidate-card>button,.employee-shift-card>button{width:100%;margin-top:10px}.employee-shift-card{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px}.employee-shift-card>div>span{color:#64748b;font-size:12px}.employee-shift-card>button{grid-column:1/-1}.extra-mode-buttons{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:16px}.extra-mode-buttons button{min-height:44px;border:1px solid #cbd5e1;border-radius:12px;color:#475569;background:#fff;font-size:12px;font-weight:800}.extra-mode-buttons button.active{border-color:#2563eb;color:#1d4ed8;background:#dbeafe}.custom-time-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}.custom-time-grid>div{display:flex;flex-direction:column;gap:6px}.custom-time-grid span{color:#64748b;font-size:11px;font-weight:900;text-transform:uppercase}.custom-time-grid button{min-height:48px;border:1.5px solid #93c5fd;border-radius:13px;color:#1d4ed8;background:#eff6ff;font-size:20px;font-weight:850}.create-extra-button{width:100%;margin-top:14px}.empty-list{padding:18px 14px;border-radius:13px;color:#64748b;background:#f8fafc;font-size:13px;line-height:1.45;text-align:center}.modal-error{margin-top:12px;padding:10px 12px;border-radius:11px;color:#b91c1c;background:#fee2e2;font-size:12px;font-weight:700}.confirm-overlay{z-index:4000}.confirm-dialog{width:min(92vw,430px)}.warning-icon{color:#fff;background:#d97706}.remove-icon{color:#fff;background:#ef4444}.confirm-button{color:#fff;background:#d97706}.time-picker-overlay{z-index:4100}@media(max-width:660px){.summary-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.matrix-toolbar{align-items:stretch;flex-direction:column}.toolbar-actions{justify-content:flex-start}.save-state{margin-right:auto}.matrix-scroll{max-height:calc(100dvh - 330px)}.person-cell{width:138px;min-width:138px;max-width:138px}.day-head,.matrix-table td{width:122px;min-width:122px}.main-actions{grid-template-columns:1fr}}
.day-head.day-incomplete {
  color: #b91c1c;
  background: #fff1f2;
  box-shadow:
    inset 2px 0 #ef4444,
    inset -2px 0 #ef4444,
    inset 0 2px #ef4444;
}

.schedule-workspace-screen .day-head.day-closed {
  border-color: #fca5a5;
  background: #fff1f2;
}

.schedule-workspace-screen .day-head .closed-day-label {
  margin-top: 4px;
  color: #991b1b;
  font-size: 9px;
  font-weight: 900;
  line-height: 1.15;
  text-transform: none;
}

.closed-day-cell-label {
  display: grid;
  min-height: 62px;
  place-items: center;
  padding: 6px;
  border-radius: 9px;
  border: 1px solid #fecaca;
  color: #991b1b;
  background: #fff1f2;
  font-size: 10px;
  font-weight: 900;
  line-height: 1.25;
  text-align: center;
}

.schedule-workspace-screen td.day-closed-cell {
  background: #fff7f7;
}

.day-head.day-incomplete strong {
  color: #b91c1c;
}

.day-incomplete-cell {
  box-shadow:
    inset 2px 0 #fecaca,
    inset -2px 0 #fecaca;
}

.matrix-table tbody tr:last-child .day-incomplete-cell {
  box-shadow:
    inset 2px 0 #fecaca,
    inset -2px 0 #fecaca,
    inset 0 -2px #ef4444;
}

.shift-pill.availability-full {
  border-color: #22c55e;
  color: #14532d;
  background: #dcfce7;
}

.shift-pill.availability-full em {
  color: #166534;
}

.shift-pill.availability-unavailable {
  border-color: #ef4444;
  color: #7f1d1d;
  background: #fee2e2;
}

.shift-pill.availability-unavailable em {
  color: #b91c1c;
}

.shift-pill.availability-preferred-off {
  border-color: #d4a72c;
  color: #713f12;
  background: #fef3c7;
}

.shift-pill.availability-preferred-off em {
  color: #92400e;
}

.shift-pill.availability-partial {
  border-color: #3b82f6;
  color: #1e3a8a;
  background: #dbeafe;
}

.shift-pill.availability-partial em {
  color: #1d4ed8;
}

.shift-pill.extra {
  border: 1px solid #c084fc;
  border-left: 4px solid #9333ea;
  padding-right: 28px;
  color: #581c87;
  background: #f3e8ff;
}

.shift-pill.extra em {
  color: #7e22ce;
}

.candidate-card > button.override-action,
.employee-shift-card > button.override-action,
.employee-shift-actions button.override-action {
  color: #fecaca;
}

.shift-pill {
  position: relative;
}

.shift-pill.has-availability-marker {
  padding-right: 28px;
}

.shift-pill.has-multiple-availability-markers {
  min-height: 49px;
}

.shift-pill .shift-availability-markers {
  position: absolute;
  z-index: 2;
  top: 5px;
  right: 5px;
  display: flex;
  width: 18px;
  flex-direction: column;
  gap: 3px;
  margin: 0;
  overflow: visible;
  font-size: inherit;
  font-weight: inherit;
  line-height: normal;
  text-overflow: clip;
  white-space: normal;
  pointer-events: none;
}

.shift-availability-marker {
  position: relative;
  display: inline-flex;
  flex: 0 0 18px;
  width: 18px;
  height: 18px;
  align-items: center;
  justify-content: center;
  border: 2px solid #ffffff;
  border-radius: 999px;
  color: #ffffff;
  font-size: 11px;
  font-style: normal;
  font-weight: 950;
  line-height: 1;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.18);
}

.shift-availability-marker.unavailable {
  background: #ef4444;
}

.shift-availability-marker.partial-outside-range {
  background: #ef4444;
}

.shift-availability-marker.preferred-off {
  color: #ffffff;
  background: #facc15;
  font-size: 10px;
  text-shadow: 0 1px 2px rgba(113, 63, 18, 0.35);
}

.shift-availability-marker.partial {
  background: #3b82f6;
}

.shift-availability-marker.partial::before,
.shift-availability-marker.partial::after {
  position: absolute;
  content: '';
  border-radius: 999px;
  background: #ffffff;
}

.shift-availability-marker.partial::before {
  top: 3px;
  left: 8px;
  width: 2px;
  height: 6px;
}

.shift-availability-marker.partial::after {
  top: 8px;
  left: 8px;
  width: 6px;
  height: 2px;
  transform: rotate(35deg);
  transform-origin: left center;
}

/* Modal po kliknięciu neutralnego plusa:
   status ma własny wiersz, aby długi komunikat nie nachodził na zmianę. */
.employee-shift-card {
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}

.employee-shift-card > div {
  min-width: 0;
}

.employee-shift-card > .candidate-status {
  max-width: 100%;
  justify-self: start;
  white-space: normal;
  text-align: left;
}

.employee-shift-card > button {
  grid-column: 1;
}

.employee-shift-actions {
  display: grid !important;
  grid-column: 1;
  grid-template-columns: 1fr;
  gap: 8px !important;
  margin-top: 4px;
}

.employee-shift-actions button {
  width: 100%;
  min-height: 42px;
  border: 0;
  border-radius: 12px;
  color: #ffffff;
  background: #2563eb;
  font-size: 13px;
  font-weight: 800;
}

.employee-shift-actions .split-and-assign-action {
  border: 1px solid #93c5fd;
  color: #1d4ed8;
  background: #eff6ff;
}

.split-assignment-preview {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 8px;
}

.split-assignment-part {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 4px;
  padding: 10px;
  border: 1px solid #cbd5e1;
  border-radius: 11px;
  background: #ffffff;
}

.split-assignment-part span {
  color: #64748b;
  font-size: 10px;
  font-weight: 800;
}

.split-assignment-part strong {
  color: #111827;
  font-size: 14px;
  white-space: nowrap;
}

.split-assignment-part.employee-part {
  border-color: #86efac;
  background: #f0fdf4;
}

.split-assignment-part.vacancy-part {
  border-color: #fecaca;
  background: #fff7f7;
}

@media (max-width: 430px) {
  .split-assignment-preview {
    grid-template-columns: 1fr;
  }
}

.cell-add-actions {
  min-height: 44px;
  flex: 1;
  align-items: center;
  justify-content: center;
  margin-top: 0;
}

.add-button.quick-add {
  --availability-accent: #15803d;
  --availability-light: #dcfce7;
  width: 44px;
  height: 44px;
  min-height: 44px;
  border: 1px solid #cbd5e1;
  border-radius: 50%;
  color: #475569;
  background: #f8fafc;
  box-shadow: 0 2px 7px rgba(15, 23, 42, 0.08);
  font-size: 23px;
  line-height: 1;
}

.add-button.quick-add:hover,
.add-button.quick-add:focus-visible {
  border-color: #94a3b8;
  color: #1f2937;
  background: #f1f5f9;
}

.add-button.quick-add.availability-full {
  --availability-accent: #15803d;
  --availability-light: #dcfce7;
}

.add-button.quick-add.availability-partial {
  --availability-accent: #2563eb;
  --availability-light: #dbeafe;
}

.add-button.quick-add.availability-preferred-off {
  --availability-accent: #ca8a04;
  --availability-light: #fef3c7;
}

.add-button.quick-add.availability-unavailable {
  --availability-accent: #dc2626;
  --availability-light: #fee2e2;
}

.add-button.quick-add.quick-add-vacancy {
  border-color: var(--availability-accent);
  color: var(--availability-accent);
  background: var(--availability-light);
}

.add-button.quick-add.quick-add-vacancy:hover,
.add-button.quick-add.quick-add-vacancy:focus-visible {
  border-color: var(--availability-accent);
  color: var(--availability-accent);
  background: color-mix(in srgb, var(--availability-light) 82%, white);
}

.add-button.quick-add.quick-add-extra {
  border-color: var(--availability-accent);
  color: var(--availability-accent);
  background: #eadcff;
}

.add-button.quick-add.quick-add-extra:hover,
.add-button.quick-add.quick-add-extra:focus-visible {
  border-color: var(--availability-accent);
  color: var(--availability-accent);
  background: #e4ccff;
}

.employee-day-availability {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-top: 12px;
  padding: 10px 12px;
  border: 1px solid currentColor;
  border-radius: 12px;
  background: var(--availability-light);
}

.employee-day-availability strong,
.employee-day-availability span,
.employee-day-availability small {
  color: inherit;
}

.employee-day-availability strong {
  font-size: 10px;
  text-transform: uppercase;
}

.employee-day-availability span {
  font-size: 13px;
  font-weight: 850;
}

.employee-day-availability small {
  font-size: 10px;
  font-weight: 700;
}

.employee-day-availability.availability-full {
  --availability-light: #dcfce7;
  color: #15803d;
}

.employee-day-availability.availability-partial {
  --availability-light: #dbeafe;
  color: #2563eb;
}

.employee-day-availability.availability-preferred-off {
  --availability-light: #fef3c7;
  color: #ca8a04;
}

.employee-day-availability.availability-unavailable {
  --availability-light: #fee2e2;
  color: #dc2626;
}

.modal-employee-action-row {
  display: flex;
  min-width: 0;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}

.modal-employee-action-row > strong,
.modal-employee-heading .modal-title {
  min-width: 0;
  flex: 1 1 180px;
}

.modal-employee-heading {
  margin-bottom: 2px;
}

.extra-shift-shortcut {
  min-height: 30px;
  flex: 0 0 auto;
  padding: 5px 9px;
  border: 1px solid #c084fc;
  border-radius: 9px;
  color: #6b21a8;
  background: #f3e8ff;
  font-size: 10px;
  font-weight: 850;
  line-height: 1.15;
}

.extra-shift-shortcut:active {
  transform: scale(0.97);
  background: #e9d5ff;
}

.template-assignment-status {
  color: #64748b;
  font-size: 10px;
  font-weight: 750;
}

.header-actions {
  display: flex;
  max-width: 340px;
  align-items: flex-end;
  flex-direction: column;
  gap: 9px;
}

.status-badge.partially_published {
  color: #92400e;
  background: #fef3c7;
  text-align: right;
  text-transform: none;
}

.status-badge.published {
  color: #166534;
  background: #dcfce7;
}

.publish-schedule-button {
  min-height: 40px;
  padding: 0 14px;
  border: 0;
  border-radius: 12px;
  color: #ffffff;
  background: #16a34a;
  box-shadow: 0 5px 14px rgba(22, 163, 74, 0.2);
  font-size: 12px;
  font-weight: 850;
}

.generate-schedule-button {
  min-height: 40px;
  padding: 0 14px;
  border: 0;
  border-radius: 12px;
  color: #ffffff;
  background: #4f46e5;
  box-shadow: 0 5px 14px rgba(79, 70, 229, 0.2);
  font-size: 12px;
  font-weight: 850;
}

.generate-schedule-button:disabled {
  cursor: wait;
  background: #a5b4fc;
}

.generator-loading-overlay,
.generator-error-overlay {
  z-index: 4550;
}

.generator-loading-card,
.generator-error-card {
  width: min(90vw, 420px);
}

.generator-spinner {
  width: 38px;
  height: 38px;
  margin: 0 auto 14px;
  border: 4px solid #e0e7ff;
  border-top-color: #4f46e5;
  border-radius: 50%;
  animation: generator-spin 0.85s linear infinite;
}

.generator-error-icon {
  color: #ffffff;
  background: #dc2626;
}

@keyframes generator-spin {
  to { transform: rotate(360deg); }
}

.unpublish-schedule-button {
  min-height: 40px;
  padding: 0 14px;
  border: 0;
  border-radius: 12px;
  color: #9a3412;
  background: #ffedd5;
  box-shadow: 0 5px 14px rgba(234, 88, 12, 0.16);
  font-size: 12px;
  font-weight: 850;
}

.unpublished-changes-notice {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-top: 14px;
  padding: 10px 12px;
  border: 1px solid #fed7aa;
  border-radius: 12px;
  color: #9a3412;
  background: #fff7ed;
  font-size: 12px;
  font-weight: 750;
  line-height: 1.4;
}

.publish-latest-changes-button {
  flex: 0 0 auto;
  min-height: 34px;
  padding: 0 12px;
  border: 0;
  border-radius: 10px;
  color: #ffffff;
  background: #0f766e;
  font-size: 11px;
  font-weight: 850;
}

.publication-overlay,
.publication-success-overlay {
  z-index: 4200;
}

.publication-overlay {
  padding-right: max(12px, env(safe-area-inset-right));
  padding-left: max(12px, env(safe-area-inset-left));
}

.publication-dialog {
  width: min(440px, 100%);
  inline-size: min(440px, 100%);
  max-width: 100%;
  min-width: 0;
  min-inline-size: 0;
  max-height: min(88dvh, 700px);
  box-sizing: border-box;
  overflow-y: auto;
  text-align: left;
}

.publication-dialog > * {
  min-width: 0;
  min-inline-size: 0;
  max-width: 100%;
  max-inline-size: 100%;
  box-sizing: border-box;
}

.publication-close-button {
  width: 42px;
  height: 42px;
  margin-right: 0;
  border: 0;
  color: #ffffff;
  background: #ef4444;
  box-shadow: 0 5px 14px rgba(220, 38, 38, .2);
  font-size: 25px;
}

.publication-close-button:active {
  background: #dc2626;
}

.publication-icon,
.publication-success-icon {
  color: #ffffff;
  background: #16a34a;
}

.unpublication-icon {
  color: #ffffff;
  background: #ea580c;
}

.publication-message {
  line-height: 1.5;
  overflow-wrap: anywhere;
}

.publication-date-field {
  display: flex;
  width: 230px;
  inline-size: 230px;
  max-width: calc(100% - 2px);
  max-inline-size: calc(100% - 2px);
  min-width: 0;
  min-inline-size: 0;
  margin-top: 17px;
  box-sizing: border-box;
  align-self: flex-start;
  flex-direction: column;
  gap: 7px;
}

.publication-date-field span {
  color: #475569;
  font-size: 12px;
  font-weight: 850;
  text-transform: uppercase;
}

label.publication-date-field > input[type="date"] {
  display: block;
  width: 230px;
  inline-size: 230px;
  max-width: 100%;
  max-inline-size: 100%;
  min-width: 0;
  min-inline-size: 0;
  -webkit-min-logical-width: 0;
  min-height: 52px;
  padding: 11px 14px;
  border: 1.5px solid #86efac;
  border-radius: 13px;
  box-sizing: border-box;
  color: #14532d;
  background: #f0fdf4;
  font: inherit;
  font-size: 18px;
  font-weight: 750;
  line-height: 1.25;
}

.publication-vacancies-info {
  margin-top: 13px;
  padding: 11px 12px;
  border: 1px solid #fde68a;
  border-radius: 12px;
  color: #854d0e;
  background: #fffbeb;
  font-size: 12px;
  font-weight: 700;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.publication-confirm-button {
  color: #ffffff;
  background: #16a34a;
}

.publication-confirm-button:disabled {
  background: #bbf7d0;
}

.unpublication-confirm-button {
  color: #ffffff;
  background: #dc2626;
}

.unpublication-confirm-button:disabled {
  background: #fecaca;
}

.publication-actions {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  margin-top: 24px;
}

.publication-actions .app-dialog-button {
  min-width: 0;
  overflow-wrap: anywhere;
}

@media (max-width: 360px) {
  .publication-actions {
    grid-template-columns: 1fr;
  }
}

@media (max-width: 420px) {
  .heading-row {
    flex-direction: column;
  }

  .header-actions,
  .publish-schedule-button,
  .generate-schedule-button,
  .unpublish-schedule-button {
    width: 100%;
    max-width: none;
  }

  .header-actions {
    align-items: stretch;
  }

  .unpublished-changes-notice {
    align-items: stretch;
    flex-direction: column;
  }

  .publish-latest-changes-button {
    width: 100%;
  }

  .status-badge.partially_published {
    text-align: center;
  }

  .modal-employee-action-row {
    align-items: flex-start;
  }
}

/* Obszar roboczy grafiku: jeden natywny kontener przewijania. */
.schedule-workspace-screen > .zamawiarka-menu-topbar {
  min-height: 38px;
  margin-bottom: 6px;
  padding-bottom: 6px;
}

.schedule-workspace-screen .zamawiarka-menu-title {
  font-size: 16px;
}

.schedule-workspace-screen .editor-page {
  display: flex;
  min-height: 0;
  padding: 2px 3px 0;
  flex-direction: column;
  overflow: hidden;
}

.schedule-workspace-screen .editor-header,
.schedule-workspace-screen .matrix-card,
.schedule-workspace-screen .editor-state {
  width: 100%;
  max-width: none;
  margin-right: 0;
  margin-left: 0;
}

.schedule-workspace-screen .editor-header {
  flex: 0 0 auto;
  padding: 8px 10px;
  border-radius: 12px;
}

.schedule-workspace-screen .heading-row {
  align-items: center;
}

.schedule-workspace-screen .editor-heading-summary {
  display: flex;
  min-width: 0;
  flex: 1 1 auto;
  align-items: center;
  gap: 12px;
}

.schedule-workspace-screen .editor-heading-title {
  min-width: 0;
  flex: 0 1 auto;
}

.schedule-workspace-screen .kicker {
  margin-bottom: 2px;
  font-size: 9px;
}

.schedule-workspace-screen .heading-row h3 {
  max-width: 320px;
  margin-bottom: 0;
  overflow: hidden;
  font-size: 17px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.schedule-workspace-screen .header-actions {
  max-width: none;
  align-items: center;
  flex-direction: row;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
}

.schedule-workspace-screen .header-actions button {
  min-height: 30px;
  padding: 5px 9px;
  box-sizing: border-box;
  border-radius: 9px;
  font-size: 10px;
  font-weight: 850;
  line-height: 1.15;
  text-decoration: none;
}

.schedule-workspace-screen .status-badge,
.schedule-workspace-screen .publish-schedule-button,
.schedule-workspace-screen .generate-schedule-button,
.schedule-workspace-screen .undo-generator-button,
.schedule-workspace-screen .return-without-changes,
.schedule-workspace-screen .apply-proposal-button,
.schedule-workspace-screen .unpublish-schedule-button {
  min-height: 30px;
  padding: 5px 9px;
  border-radius: 9px;
  font-size: 10px;
}

.schedule-workspace-screen .summary-grid {
  display: flex;
  margin-top: 0;
  padding: 4px 6px;
  border-radius: 9px;
  background: #f8fafc;
  flex-wrap: wrap;
  gap: 4px 18px;
}

.schedule-workspace-screen .summary-grid div {
  display: inline-flex;
  padding: 0;
  flex-direction: row;
  gap: 4px;
  background: transparent;
}

.schedule-workspace-screen .summary-grid strong {
  font-size: 12px;
}

.schedule-workspace-screen .summary-grid span {
  margin: 0;
  font-size: 10px;
}

.schedule-workspace-screen .unpublished-changes-notice {
  margin-top: 5px;
  padding: 5px 8px;
  border-radius: 8px;
  font-size: 10px;
}

.schedule-workspace-screen .unpublished-changes-notice .publish-latest-changes-button {
  min-height: 28px;
  padding: 4px 9px;
  border-radius: 8px;
  font-size: 10px;
}

.schedule-workspace-screen .matrix-card {
  display: flex;
  min-height: 0;
  margin-top: 6px;
  border-radius: 12px;
  flex: 1 1 auto;
  flex-direction: column;
}

.return-without-changes {
  border: 1px solid #fecaca;
  border-color: #fecaca !important;
  color: #b91c1c !important;
  background: #fff1f2 !important;
}

.apply-proposal-button {
  border: 1px solid #86efac;
  border-color: #86efac !important;
  color: #166534 !important;
  background: #dcfce7 !important;
  font-weight: 800;
}

.undo-generator-button {
  border: 1px solid #c7d2fe;
  color: #4338ca;
  background: #eef2ff;
}

.schedule-workspace-screen .matrix-scroll {
  min-height: 0;
  max-height: none;
  flex: 1 1 auto;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-color: auto;
  scrollbar-width: auto;
}

.schedule-workspace-screen .matrix-table thead th {
  top: 0;
  z-index: 5;
  height: 48px;
  background: #f8fafc;
}

.schedule-workspace-screen .person-cell {
  z-index: 4;
  width: 150px;
  min-width: 150px;
  max-width: 150px;
  background: #fff;
}

.schedule-workspace-screen .corner {
  z-index: 7 !important;
  background: #f8fafc !important;
}

.corner-vacancies-toggle {
  display: block;
  width: 100%;
  min-height: 26px;
  margin: 0 0 2px;
  padding: 3px 5px;
  border: 1px solid #cbd5e1;
  border-radius: 7px;
  color: #1e40af;
  background: #eff6ff;
  font-size: 9px;
  font-weight: 850;
  line-height: 1.1;
  text-transform: none;
}

.corner-vacancies-toggle:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: 1px;
}

.corner-label {
  margin-top: 0 !important;
  font-size: 9px !important;
  line-height: 1;
}

.schedule-workspace-screen .day-head,
.schedule-workspace-screen .matrix-table td {
  width: 136px;
  min-width: 136px;
}

.schedule-workspace-screen .day-head {
  padding: 3px 5px;
}

.schedule-workspace-screen .day-head span {
  font-size: 9px;
  line-height: 1;
}

.schedule-workspace-screen .day-head strong {
  margin-top: 1px;
  font-size: 12px;
  line-height: 1.05;
}

.schedule-workspace-screen .day-head small {
  margin-top: 2px;
}

.schedule-workspace-screen .day-head.day-incomplete {
  color: #991b1b;
  background: #fee2e2;
}

.schedule-workspace-screen .unfilled-row > th,
.schedule-workspace-screen .unfilled-row > td {
  background: #eef2ff;
}

.schedule-workspace-screen .unfilled-row > th {
  box-shadow: inset 0 3px #c7d2fe, inset 0 -3px #c7d2fe;
}

.schedule-workspace-screen .unfilled-row > td {
  border-top: 3px solid #c7d2fe;
  border-bottom: 3px solid #c7d2fe;
}

.day-head small {
  display: flex;
  margin-top: 3px;
  justify-content: center;
  gap: 3px;
}

.vacancy-dot {
  display: inline-flex;
  min-width: 16px;
  height: 14px;
  padding: 0 3px;
  align-items: center;
  justify-content: center;
  border-radius: 7px;
  color: #fff;
  font-size: 8px;
  font-style: normal;
  font-weight: 900;
  line-height: 1;
}

.vacancy-dot.unfilled,
.vacancy-pill.vacancy-unfilled {
  border-color: #fca5a5;
  color: #991b1b;
  background: #fee2e2;
}

.vacancy-dot.unfilled {
  color: #fff;
  background: #dc2626;
}

.vacancy-dot.warning,
.vacancy-pill.vacancy-warning {
  border-color: #fcd34d;
  color: #854d0e;
  background: #fef3c7;
}

.vacancy-dot.warning {
  color: #fff;
  background: #d97706;
}

.vacancy-pill.vacancy-partial {
  border-color: #93c5fd;
  color: #1e40af;
  background: #dbeafe;
}

.split-shift-button {
  width: 100%;
  min-height: 42px;
  margin-bottom: 10px;
  border: 1px solid #93c5fd;
  border-radius: 12px;
  color: #1d4ed8;
  background: #eff6ff;
  font-size: 13px;
  font-weight: 800;
}

.split-shift-dialog {
  width: min(92vw, 460px);
  max-height: min(92dvh, 760px);
  padding: 0;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  text-align: left;
}

.split-shift-overlay {
  z-index: 4000;
}

.split-shift-scroll {
  min-height: 0;
  padding: 20px 20px 10px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding-block: 16px 96px;
  -webkit-overflow-scrolling: touch;
}

.split-shift-actions {
  flex: 0 0 auto;
  margin: 0;
  padding: 12px 20px calc(14px + env(safe-area-inset-bottom));
  border-top: 1px solid #e2e8f0;
  background: rgba(255, 255, 255, .98);
  box-shadow: 0 -8px 20px rgba(15, 23, 42, .08);
}

.split-original-range {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 14px;
  padding: 10px 12px;
  border-radius: 12px;
  color: #475569;
  background: #f1f5f9;
  font-size: 12px;
  font-weight: 750;
}

.split-introduction {
  position: relative;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
  margin-top: 12px;
  color: #475569;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.45;
}

.split-introduction :deep(.app-info-popover) {
  position: static;
}

.split-introduction :deep(.app-info-popover-panel) {
  right: 4px;
  left: 4px;
  width: auto;
}

.split-original-range strong {
  color: #0f172a;
  font-size: 17px;
}

.split-parts-field,
.split-boundary-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
  color: #475569;
  font-size: 12px;
  font-weight: 800;
}

.split-parts-field {
  margin-top: 18px;
}

.split-parts-field select,
.split-time-entry input {
  min-height: 48px;
  box-sizing: border-box;
  padding: 9px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 12px;
  color: #111827;
  background: #fff;
  font-size: 17px;
}

.split-boundaries {
  display: grid;
  grid-template-columns: 1fr;
  gap: 8px;
  margin-top: 12px;
}

.split-time-entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 48px;
  gap: 7px;
}

.split-time-entry input {
  width: 100%;
  font-variant-numeric: tabular-nums;
  letter-spacing: .04em;
}

.split-time-entry button {
  display: grid;
  min-height: 48px;
  padding: 0;
  place-items: center;
  border: 1px solid #93c5fd;
  border-radius: 12px;
  color: #1d4ed8;
  background: #eff6ff;
  font-size: 19px;
}

.split-time-entry button svg {
  width: 21px;
  height: 21px;
}

.split-preview {
  margin-top: 14px;
  padding: 12px;
  border: 1px solid #bfdbfe;
  border-radius: 13px;
  color: #1e3a8a;
  background: #eff6ff;
  text-align: left;
}

.split-preview > strong {
  display: block;
  margin-bottom: 8px;
  font-size: 12px;
  text-transform: uppercase;
}

.split-preview-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.split-preview-list span {
  padding: 6px 9px;
  border-radius: 8px;
  color: #1d4ed8;
  background: #dbeafe;
  font-size: 13px;
  font-weight: 850;
  font-variant-numeric: tabular-nums;
}

.split-preview p {
  margin: 0;
  color: #64748b;
  font-size: 12px;
}

.split-vacancy-group {
  display: flex;
  flex-direction: column;
  gap: 5px;
  padding: 6px;
  border: 2px solid #60a5fa;
  border-radius: 13px;
  background: #eff6ff;
}

.split-vacancy-heading {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 5px;
}

.split-vacancy-heading > div {
  min-width: 0;
}

.split-vacancy-heading strong,
.split-vacancy-heading span {
  display: block;
}

.split-vacancy-heading strong {
  color: #1e3a8a;
  font-size: 10px;
}

.split-vacancy-heading span {
  margin-top: 2px;
  color: #1d4ed8;
  font-size: 10px;
  font-weight: 800;
}

.split-vacancy-actions {
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 4px;
}

.restore-split-button,
.copy-split-button {
  flex: 0 0 auto;
  padding: 4px 6px;
  border: 1px solid #93c5fd;
  border-radius: 7px;
  color: #1d4ed8;
  background: #fff;
  font-size: 8px;
  font-weight: 850;
}

.copy-split-button {
  color: #fff;
  background: #2563eb;
}

.split-vacancy-status {
  padding: 5px 6px;
  border-radius: 7px;
  font-size: 9px;
  font-weight: 850;
}

.split-vacancy-status.vacancy-unfilled {
  color: #991b1b;
  background: #fee2e2;
}

.split-vacancy-status.vacancy-partial {
  color: #1e40af;
  background: #dbeafe;
}

.split-vacancy-status.vacancy-warning {
  color: #854d0e;
  background: #fef3c7;
}

.split-vacancy-status.vacancy-filled {
  color: #166534;
  background: #dcfce7;
}

.split-vacancy-segment {
  box-shadow: 0 1px 2px rgba(15, 23, 42, .08);
}

.split-vacancy-segment strong,
.split-vacancy-segment span,
.split-vacancy-segment em {
  color: #1d4ed8;
}

.schedule-workspace-screen .time-picker-overlay .schedule-time-dialog {
  max-height: calc(100dvh - 24px);
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-padding-bottom: 88px;
  -webkit-overflow-scrolling: touch;
}

.schedule-workspace-screen .time-picker-overlay .app-dialog-actions {
  position: sticky;
  z-index: 3;
  bottom: 0;
  padding-top: 10px;
  padding-bottom: max(4px, env(safe-area-inset-bottom));
  background: #fff;
}

.copy-split-overlay {
  z-index: 4000;
}

.split-copy-confirm-overlay {
  z-index: 4200;
}

.copy-split-dialog {
  display: flex;
  width: min(94vw, 620px);
  max-width: 620px;
  max-height: min(92dvh, 820px);
  padding: 0;
  overflow: hidden;
  flex-direction: column;
  text-align: left;
}

.copy-split-scroll {
  min-height: 0;
  padding: 20px 20px 12px;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
}

.copy-split-dialog-actions {
  flex: 0 0 auto;
  margin: 0;
  padding: 12px 20px calc(14px + env(safe-area-inset-bottom));
  border-top: 1px solid #e2e8f0;
  background: #fff;
  box-shadow: 0 -8px 20px rgba(15, 23, 42, .08);
}

.copy-split-source {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 12px;
  color: #1e3a8a;
  background: #eff6ff;
}

.copy-split-source span {
  flex: 0 0 auto;
  font-size: 16px;
  font-weight: 850;
}

.copy-split-description {
  margin: 10px 0 14px;
  color: #64748b;
  font-size: 13px;
  line-height: 1.45;
}

.copy-split-assignments-option,
.copy-split-target {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 11px 12px;
  border: 1px solid #cbd5e1;
  border-radius: 12px;
  background: #fff;
}

.copy-split-assignments-option {
  margin-bottom: 16px;
  border-color: #93c5fd;
  background: #eff6ff;
}

.copy-split-assignments-option input,
.copy-split-target input {
  width: 20px;
  height: 20px;
  margin: 1px 0 0;
  flex: 0 0 auto;
  accent-color: #2563eb;
}

.copy-split-assignments-option span,
.copy-split-target span {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 3px;
}

.copy-split-assignments-option strong,
.copy-split-target strong {
  color: #0f172a;
  font-size: 13px;
}

.copy-split-assignments-option small,
.copy-split-target small {
  color: #64748b;
  font-size: 11px;
  line-height: 1.35;
}

.copy-split-targets {
  display: grid;
  gap: 7px;
}

.copy-split-target > span:not(.copy-split-warning-icon) {
  flex: 1;
}

.copy-split-target .copy-split-warning-icon {
  display: grid;
  width: 24px;
  height: 24px;
  flex: 0 0 24px;
  align-self: center;
  place-items: center;
}

.copy-split-warning-icon svg {
  width: 24px;
  height: 24px;
}

.copy-split-warning-icon svg path:first-child {
  fill: #facc15;
  stroke: #a16207;
  stroke-linejoin: round;
  stroke-width: 1.4;
}

.copy-split-warning-icon svg path:last-child {
  fill: none;
  stroke: #713f12;
  stroke-linecap: round;
  stroke-width: 2.1;
}

.copy-split-empty {
  margin: 0;
  padding: 14px 12px;
  border-radius: 11px;
  color: #64748b;
  background: #f8fafc;
  font-size: 13px;
  line-height: 1.45;
  text-align: center;
}

.copy-split-section-title {
  display: block;
  margin: 3px 0 7px;
  color: #334155;
  font-size: 12px;
  font-weight: 900;
  text-transform: uppercase;
}

.copy-split-preview,
.copy-split-warnings {
  display: grid;
  gap: 7px;
  margin-top: 16px;
}

.copy-split-preview article,
.copy-split-warnings article {
  display: flex;
  padding: 10px 12px;
  border-radius: 11px;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
}

.copy-split-preview article {
  color: #1e3a8a;
  background: #eff6ff;
}

.copy-split-warnings article {
  color: #9a3412;
  background: #fff7ed;
}

.split-copy-confirm-warnings {
  max-height: min(42dvh, 320px);
  overflow-y: auto;
  text-align: left;
}

.split-copy-confirm-warnings strong {
  margin-top: 5px;
  color: #7c2d12;
  font-size: 12px;
}

.extra-template-card.selected {
  border-color: #60a5fa;
  background: #eff6ff;
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.1);
}

.extra-template-card.selected > button {
  color: #1d4ed8;
  background: #dbeafe;
}

.extra-template-editor {
  grid-column: 1 / -1;
  width: 100%;
  box-sizing: border-box;
  margin-top: 14px;
  padding: 0 12px 13px;
  border: 1px solid #bfdbfe;
  border-radius: 14px;
  background: #f8fbff;
}

.extra-time-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.extra-time-field {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 6px;
}

.extra-time-field > label {
  color: #475569;
  font-size: 12px;
  font-weight: 850;
  text-transform: uppercase;
}

.extra-time-entry {
  display: grid;
  min-width: 0;
  grid-template-columns: minmax(0, 1fr) 48px;
  gap: 7px;
}

.extra-time-entry input,
.extra-time-entry button {
  min-width: 0;
  min-height: 48px;
  box-sizing: border-box;
  border: 1.5px solid #93c5fd;
  border-radius: 12px;
  color: #1d4ed8;
  background: #ffffff;
}

.extra-time-entry input {
  width: 100%;
  padding: 0 10px;
  font-size: 18px;
  font-weight: 850;
  text-align: center;
}

.extra-time-entry button {
  display: grid;
  width: 48px;
  padding: 0;
  place-items: center;
  background: #eff6ff;
}

.extra-time-entry button svg {
  width: 21px;
  height: 21px;
}

.extra-template-note {
  margin: 10px 0 0;
  color: #64748b;
  font-size: 11px;
  font-weight: 650;
  line-height: 1.4;
}

@media (max-width: 380px) {
  .extra-time-grid {
    grid-template-columns: 1fr;
  }
}

@media (max-height: 620px) {
  .split-shift-overlay,
  .time-picker-overlay {
    padding: 8px;
  }

  .split-shift-dialog {
    max-height: calc(100dvh - 16px);
  }

  .copy-split-dialog {
    max-height: calc(100dvh - 16px);
  }

  .copy-split-scroll {
    padding: 12px 14px 8px;
  }

  .copy-split-dialog-actions {
    padding-right: 14px;
    padding-left: 14px;
  }

  .split-shift-scroll {
    padding: 12px 14px 8px;
  }

  .split-shift-actions {
    padding-right: 14px;
    padding-left: 14px;
  }

  .schedule-workspace-screen .time-picker-overlay .schedule-time-dialog {
    max-height: calc(100dvh - 16px);
    padding: 14px;
  }

  .schedule-workspace-screen .time-picker-overlay .app-dialog-icon,
  .schedule-workspace-screen .time-picker-overlay .app-dialog-message {
    display: none;
  }

  .schedule-workspace-screen .time-picker-overlay .schedule-time-picker-grid {
    margin: 8px 0;
  }

  .schedule-workspace-screen .time-picker-overlay .schedule-time-wheel {
    height: min(190px, 31dvh);
    min-height: 112px;
  }
}

.vacancy-dot.filled,
.vacancy-pill.vacancy-filled {
  border-color: #86efac;
  color: #166534;
  background: #dcfce7;
}

.vacancy-dot.filled {
  color: #fff;
  background: #16a34a;
}

.vacancy-pill {
  border-top-width: 1px;
  border-right-width: 1px;
  border-bottom-width: 1px;
  border-style: solid;
}

.vacancy-pill em {
  color: inherit;
}

.shift-pill.automatic {
  outline: 1px dashed color-mix(in srgb, var(--position-color) 72%, #111827);
  outline-offset: -2px;
}

.shift-pill .automatic-label {
  color: #3730a3;
}

.preview-mode .shift-pill:disabled,
.preview-mode .vacancy-pill:disabled {
  cursor: default;
  opacity: 1;
}

@media (max-width: 760px) {
  .split-boundaries {
    grid-template-columns: 1fr;
  }
  .schedule-workspace-screen .editor-header {
    padding: 7px;
  }

  .schedule-workspace-screen .heading-row {
    align-items: stretch;
    flex-direction: column;
  }

  .schedule-workspace-screen .editor-heading-summary {
    align-items: flex-start;
    flex-direction: column;
    gap: 6px;
  }

  .schedule-workspace-screen .heading-row h3 {
    max-width: 100%;
  }

  .schedule-workspace-screen .header-actions {
    justify-content: flex-start;
  }

  .schedule-workspace-screen .person-cell {
    width: 124px;
    min-width: 124px;
    max-width: 124px;
  }

  .schedule-workspace-screen .day-head,
  .schedule-workspace-screen .matrix-table td {
    width: 126px;
    min-width: 126px;
  }
}
</style>
