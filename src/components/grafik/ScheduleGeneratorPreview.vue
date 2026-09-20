<template>
  <div class="app-dialog-overlay generator-preview-overlay" @click.self="$emit('close')">
    <section class="app-dialog-card generator-preview" role="dialog" aria-modal="true" aria-labelledby="generator-preview-title">
      <button class="modal-close-button" type="button" aria-label="Zamknij" @click="$emit('close')">×</button>
      <div class="preview-kicker">GENERATOR AUTOMATYCZNY</div>
      <h3 id="generator-preview-title">Propozycja automatycznego grafiku</h3>
      <p class="preview-notice">To jest tylko podgląd. Żadne zmiany nie zostały jeszcze zapisane.</p>
      <p v-if="published" class="preview-published-note">Analizowana jest wersja robocza. Podgląd nie wpływa na grafik widoczny dla pracowników.</p>
      <p v-if="model.summary.searchLimitReached" class="preview-limit">Osiągnięto limit wyszukiwania. Pokazujemy najlepszy znaleziony wynik częściowy.</p>

      <div class="preview-summary">
        <div><strong>{{ model.summary.vacancies }}</strong><span>Wakaty</span></div>
        <div><strong>{{ model.summary.assigned }}</strong><span>Obsadzone</span></div>
        <div><strong>{{ model.summary.unfilled }}</strong><span>Nieobsadzone</span></div>
        <div><strong>{{ model.summary.manual }}</strong><span>Ręczne</span></div>
        <div><strong>{{ model.summary.automatic }}</strong><span>Automatyczne</span></div>
        <div><strong>{{ model.summary.warnings }}</strong><span>Ostrzeżenia</span></div>
      </div>

      <div class="preview-scroll">
        <section class="preview-section">
          <h4>Grafik według dni</h4>
          <div v-if="!model.days.length" class="preview-empty">Brak przydzielonych zmian.</div>
          <article v-for="day in model.days" :key="day.date" class="preview-day">
            <h5>{{ formatDate(day.date) }}</h5>
            <div v-for="assignment in day.assignments" :key="`${day.date}-${assignment.shiftId}`" class="preview-assignment">
              <div><strong>{{ assignment.from }}–{{ assignment.to }}</strong><span>{{ assignment.positionName }}</span></div>
              <div><span>{{ assignment.employeeName }}</span><em :class="assignment.mode">{{ assignment.mode === 'manual' ? 'Ręcznie' : 'Automatycznie' }}</em></div>
              <small v-for="warning in assignment.warnings" :key="warning">⚠ {{ warning }}</small>
            </div>
          </article>
        </section>

        <section v-if="model.unfilled.length" class="preview-section">
          <h4>Nieobsadzone wakaty</h4>
          <article v-for="vacancy in model.unfilled" :key="`${vacancy.date}-${vacancy.shiftId}`" class="preview-unfilled">
            <strong>{{ formatDate(vacancy.date) }}, {{ vacancy.from }}–{{ vacancy.to }}</strong>
            <span>{{ vacancy.positionName }}</span>
            <p>{{ vacancy.explanation }}</p>
            <details v-if="vacancy.reasonCode"><summary>Szczegóły techniczne</summary><code>{{ vacancy.reasonCode }}</code></details>
          </article>
        </section>

        <section v-if="model.warnings.length" class="preview-section">
          <h4>Ostrzeżenia</h4>
          <div v-for="warning in model.warnings" :key="`${warning.code}-${warning.message}`" class="preview-warning">
            <span>⚠</span><p>{{ warning.message }}</p>
          </div>
        </section>

        <details class="preview-employees">
          <summary>Podsumowanie pracowników</summary>
          <article v-for="employee in model.employees" :key="employee.employeeId">
            <strong>{{ employee.employeeName }}</strong>
            <span>Zaplanowano: {{ employee.assignedHours }} godz.</span>
            <span v-if="employee.targetHours">Cel: {{ employee.targetHours.amount }} godz. / {{ employee.targetHours.unit === 'week' ? 'tydzień' : employee.targetHours.unit }}</span>
            <span>Okres: {{ employee.settlementLabel }}</span>
            <span v-if="employee.suggestionPenalty">Ostrzeżenia: {{ employee.suggestionPenalty }} pkt</span>
          </article>
        </details>
      </div>

      <div class="app-dialog-actions preview-actions">
        <button class="app-dialog-button app-dialog-cancel" type="button" @click="$emit('close')">Zamknij</button>
        <button class="app-dialog-button preview-retry" type="button" @click="$emit('retry')">Generuj ponownie</button>
      </div>
    </section>
  </div>
</template>

<script setup>
defineProps({
  model: { type: Object, required: true },
  published: { type: Boolean, default: false }
})

defineEmits(['close', 'retry'])

const formatDate = value => {
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('pl-PL', {
        weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric'
      }).format(date)
}
</script>

<style scoped>
.generator-preview-overlay { z-index: 4600; }
.generator-preview { width: min(94vw, 760px); max-height: 92dvh; padding: 22px; text-align: left; }
.generator-preview h3 { margin: 4px 36px 8px 0; color: #172554; font-size: 22px; }
.preview-kicker { color: #4f46e5; font-size: 11px; font-weight: 900; letter-spacing: .08em; }
.preview-notice, .preview-published-note, .preview-limit { margin: 8px 0 0; padding: 10px 12px; border-radius: 12px; font-size: 12px; font-weight: 700; line-height: 1.45; }
.preview-notice { color: #166534; background: #ecfdf5; }
.preview-published-note { color: #1e40af; background: #eff6ff; }
.preview-limit { color: #92400e; background: #fffbeb; }
.preview-summary { display: grid; margin: 14px 0; grid-template-columns: repeat(3, 1fr); gap: 7px; }
.preview-summary div { display: flex; min-width: 0; padding: 9px 5px; border: 1px solid #e2e8f0; border-radius: 11px; align-items: center; flex-direction: column; background: #f8fafc; }
.preview-summary strong { color: #172554; font-size: 18px; }
.preview-summary span { color: #64748b; font-size: 9px; font-weight: 800; text-align: center; text-transform: uppercase; }
.preview-scroll { max-height: 52dvh; padding-right: 3px; overflow-y: auto; }
.preview-section { margin-top: 16px; }
.preview-section h4 { margin: 0 0 8px; color: #334155; font-size: 13px; text-transform: uppercase; }
.preview-day, .preview-unfilled, .preview-employees article { margin-bottom: 8px; padding: 10px; border: 1px solid #e2e8f0; border-radius: 12px; background: #fff; }
.preview-day h5 { margin: 0 0 7px; color: #1e3a8a; font-size: 12px; text-transform: capitalize; }
.preview-assignment { padding: 7px 0; border-top: 1px solid #f1f5f9; }
.preview-assignment:first-of-type { border-top: 0; }
.preview-assignment > div { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.preview-assignment span { color: #475569; font-size: 12px; }
.preview-assignment em { padding: 2px 6px; border-radius: 999px; font-size: 9px; font-style: normal; font-weight: 900; }
.preview-assignment em.manual { color: #1e40af; background: #dbeafe; }
.preview-assignment em.automatic { color: #6b21a8; background: #f3e8ff; }
.preview-assignment small { display: block; margin-top: 4px; color: #9a3412; font-size: 10px; }
.preview-unfilled strong, .preview-unfilled span, .preview-employees span { display: block; }
.preview-unfilled p { margin: 6px 0; color: #475569; font-size: 11px; }
.preview-unfilled code { font-size: 10px; }
.preview-warning { display: flex; margin-bottom: 6px; padding: 8px 10px; border-radius: 10px; gap: 7px; color: #92400e; background: #fffbeb; font-size: 11px; }
.preview-warning p { margin: 0; }
.preview-employees { margin-top: 16px; }
.preview-employees summary { color: #334155; cursor: pointer; font-size: 13px; font-weight: 850; }
.preview-employees article { margin-top: 8px; font-size: 11px; }
.preview-employees span { margin-top: 3px; color: #64748b; }
.preview-empty { color: #64748b; font-size: 12px; }
.preview-actions { position: sticky; bottom: -22px; margin: 14px -22px -22px; padding: 12px 22px calc(12px + env(safe-area-inset-bottom)); background: rgba(255,255,255,.97); }
.preview-retry { color: #fff; background: #4f46e5; }
@media (max-width: 480px) {
  .generator-preview { width: 100%; max-height: 94dvh; border-radius: 20px 20px 0 0; }
  .preview-summary { grid-template-columns: repeat(2, 1fr); }
  .preview-scroll { max-height: 55dvh; }
}
</style>
