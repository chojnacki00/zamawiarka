<template>
  <aside class="generator-details-panel" aria-label="Szczegóły propozycji generatora">
    <header>
      <div><span>PROPONOWANY GRAFIK</span><strong>{{ sectionTitle }}</strong></div>
      <button type="button" aria-label="Zamknij szczegóły" @click="$emit('close')">×</button>
    </header>
    <nav aria-label="Sekcje szczegółów">
      <button
        v-for="section in sections"
        :key="section.id"
        type="button"
        :class="{ active: activeSection === section.id }"
        @click="$emit('select', section.id)"
      >{{ section.label }}</button>
    </nav>
    <div class="details-scroll">
      <section v-if="activeSection === 'unfilled'">
        <div v-if="!model.unfilled.length" class="details-empty">Wszystkie wymagane wakaty zostały obsadzone.</div>
        <details
          v-for="vacancy in model.unfilled"
          :key="`${vacancy.date}-${vacancy.shiftId}`"
          class="detail-card missing missing-vacancy"
          :open="model.unfilled.length === 1"
        >
          <summary class="missing-vacancy-summary">
            <strong>{{ formatDate(vacancy.date) }} — {{ vacancy.positionName }}</strong>
            <span>{{ vacancy.from }}–{{ vacancy.to }}</span>
          </summary>
          <div class="missing-vacancy-content">
            <p>{{ vacancy.explanation }}</p>
            <div v-if="vacancy.candidateFailures?.length" class="candidate-failures">
              <strong>Dlaczego pracownicy z kompetencją nie pasują do obecnej propozycji:</strong>
              <ul>
                <li v-for="candidate in vacancy.candidateFailures" :key="candidate.employeeId">
                  <b>{{ candidate.employeeName }}</b>
                  <span>{{ candidate.reasons.join(' ') }}</span>
                </li>
              </ul>
            </div>
            <p v-else-if="vacancy.candidateTechnicalFailures?.length" class="no-qualified-candidates">
              Żaden obecny pracownik nie ma kompetencji na tym stanowisku.
            </p>
            <details v-if="vacancy.candidateTechnicalFailures?.length" class="technical-candidates">
              <summary>Osoby bez kompetencji na tym stanowisku</summary>
              <ul>
                <li v-for="candidate in vacancy.candidateTechnicalFailures" :key="candidate.employeeId">
                  <b>{{ candidate.employeeName }}</b>
                  <span>{{ candidate.reasons.join(' ') }}</span>
                </li>
              </ul>
            </details>
            <details v-if="vacancy.reasonCode" class="technical-code">
              <summary>Szczegóły techniczne</summary><code>{{ vacancy.reasonCode }}</code>
            </details>
          </div>
        </details>
      </section>
      <section v-else-if="activeSection === 'warnings'">
        <div v-if="!model.warnings.length" class="details-empty">Propozycja nie zawiera ostrzeżeń.</div>
        <article v-for="warning in model.warnings" :key="`${warning.code}-${warning.message}`" class="detail-card warning">
          <span aria-hidden="true">⚠</span><p>{{ warning.message }}</p>
        </article>
      </section>
      <section v-else>
        <article v-for="employee in model.employees" :key="employee.employeeId" class="detail-card employee">
          <strong>{{ employee.employeeName }}</strong>
          <span>Zaplanowano: {{ employee.assignedHours }} godz.</span>
          <span v-if="employee.targetLabel">{{ employee.targetLabel }}</span>
          <span>Okres: {{ employee.settlementLabel }}</span>
          <span v-if="employee.suggestionCount">{{ getSuggestionViolationsLabel(employee.suggestionCount) }}</span>
          <details v-if="employee.suggestionWarnings?.length">
            <summary>Pokaż naruszone sugestie</summary>
            <ul class="suggestion-list">
              <li v-for="(warning, index) in employee.suggestionWarnings" :key="`${employee.employeeId}-${index}`">
                <strong>{{ warning.ruleLabel }}</strong>
                <span v-if="warning.dateLabel">{{ warning.dateLabel }}</span>
                <p>{{ warning.message }}</p>
              </li>
            </ul>
          </details>
        </article>
      </section>
    </div>
  </aside>
</template>

<script setup>
import { computed } from 'vue'
import { getSuggestionViolationsLabel } from '../../utils/scheduleGeneratorPreview.js'

const props = defineProps({
  model: { type: Object, required: true },
  activeSection: { type: String, default: 'unfilled' }
})

defineEmits(['close', 'select'])

const sections = [
  { id: 'unfilled', label: 'Braki' },
  { id: 'warnings', label: 'Ostrzeżenia' },
  { id: 'employees', label: 'Godziny pracowników' }
]

const sectionTitle = computed(() => (
  sections.find(section => section.id === props.activeSection)?.label || 'Szczegóły'
))

const formatDate = value => {
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('pl-PL', {
        day: '2-digit', month: '2-digit', year: 'numeric'
      }).format(date)
}
</script>

<style scoped>
.generator-details-panel{position:fixed;z-index:4700;top:20px;right:20px;bottom:20px;display:flex;width:min(390px,calc(100vw - 40px));border:1px solid #cbd5e1;border-radius:18px;flex-direction:column;background:#fff;box-shadow:0 18px 55px rgba(15,23,42,.24);overflow:hidden}
header{display:flex;padding:15px 16px 11px;align-items:flex-start;justify-content:space-between;gap:12px}header div{display:flex;flex-direction:column;gap:3px}header span{color:#4f46e5;font-size:9px;font-weight:900;letter-spacing:.08em}header strong{color:#172554;font-size:17px}header button{display:grid;width:38px;height:38px;padding:0;place-items:center;border:1px solid #fecaca;border-radius:50%;color:#dc2626;background:#fff1f2;font-size:25px}
nav{display:flex;padding:0 12px 10px;gap:5px;overflow-x:auto}nav button{min-height:34px;padding:0 9px;border:1px solid #cbd5e1;border-radius:10px;color:#475569;background:#f8fafc;font-size:10px;font-weight:800;white-space:nowrap}nav button.active{border-color:#818cf8;color:#3730a3;background:#eef2ff}
.details-scroll{min-height:0;padding:4px 12px 16px;flex:1;overflow-y:auto}.detail-card{margin-bottom:8px;padding:11px;border:1px solid #e2e8f0;border-radius:12px;background:#fff}.detail-card strong,.detail-card>span{display:block}.detail-card span{color:#64748b;font-size:11px}.detail-card p{margin:6px 0;color:#475569;font-size:11px;line-height:1.45}.detail-card code{font-size:10px}.detail-card.missing{border-color:#fecaca;background:#fff7f7}.detail-card.warning{display:flex;gap:8px;border-color:#fde68a;background:#fffbeb}.detail-card.warning>span{color:#d97706}.detail-card.employee{display:flex;flex-direction:column;gap:4px}.details-empty{padding:18px 12px;color:#64748b;font-size:12px;text-align:center}
.suggestion-list{display:flex;margin:8px 0 0;padding:0;flex-direction:column;gap:8px;list-style:none}.suggestion-list li{padding-top:8px;border-top:1px solid #e2e8f0}.suggestion-list strong{font-size:11px}.suggestion-list span{margin-top:2px}.suggestion-list p{margin:3px 0 0}
.candidate-failures{margin-top:9px;padding:9px;border-radius:10px;background:#fff}.candidate-failures>strong{font-size:11px}.candidate-failures ul{display:flex;margin:7px 0 0;padding:0;flex-direction:column;gap:7px;list-style:none}.candidate-failures li{display:flex;flex-direction:column;gap:2px}.candidate-failures b{font-size:11px}.candidate-failures span{color:#475569;font-size:10px;line-height:1.4}
.missing-vacancy{padding:0;overflow:hidden}.missing-vacancy-summary{display:flex;min-height:48px;padding:11px;align-items:center;justify-content:space-between;gap:10px;cursor:pointer;list-style:none}.missing-vacancy-summary::-webkit-details-marker{display:none}.missing-vacancy-summary::after{content:'⌄';color:#64748b;font-size:18px;line-height:1;transition:transform .15s ease}.missing-vacancy[open]>.missing-vacancy-summary::after{transform:rotate(180deg)}.missing-vacancy-summary strong{min-width:0;flex:1;color:#172554;font-size:11px}.missing-vacancy-summary span{flex:0 0 auto;color:#475569;font-size:11px}.missing-vacancy-content{padding:0 11px 11px;border-top:1px solid #fecaca}.no-qualified-candidates{font-weight:700}.technical-candidates,.technical-code{margin-top:9px}.technical-candidates summary,.technical-code summary{color:#475569;font-size:10px;font-weight:800;cursor:pointer}.technical-candidates ul{display:flex;margin:7px 0 0;padding:8px;flex-direction:column;gap:7px;border-radius:9px;background:#fff;list-style:none}.technical-candidates li{display:flex;flex-direction:column;gap:2px}.technical-candidates b{font-size:11px}.technical-candidates span{font-size:10px;line-height:1.4}
@media(max-width:540px){.generator-details-panel{top:0;right:0;bottom:0;left:0;width:100%;border:0;border-radius:0}}
</style>
