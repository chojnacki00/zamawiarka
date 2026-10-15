<template>
  <section class="generator-preview-bar" aria-label="Podsumowanie propozycji generatora">
    <div class="preview-bar-heading">
      <strong>Podgląd propozycji — zmiany nie są zapisane</strong>
      <span v-if="showPublicationNotice">
        Analizujesz wersję roboczą. Grafik widoczny dla pracowników pozostaje bez zmian.
      </span>
    </div>
    <div class="preview-bar-content">
      <div class="preview-bar-stats" aria-label="Liczniki propozycji">
        <div><b>{{ summary.vacancies }}</b><span>Wakaty</span></div>
        <div><b>{{ summary.assigned }}</b><span>Obsadzono</span></div>
        <div><b>{{ summary.unfilled }}</b><span>Nieobsadzone</span></div>
        <div><b>{{ summary.manual }}</b><span>Ręczne</span></div>
        <div><b>{{ summary.automatic }}</b><span>Automatyczne</span></div>
      </div>
      <nav class="preview-report-actions" aria-label="Raport propozycji">
        <button type="button" @click="$emit('select', 'unfilled')">Nieobsadzone</button>
        <button type="button" @click="$emit('select', 'warnings')">
          Ostrzeżenia <span>({{ warningsLabel }})</span>
        </button>
        <button type="button" @click="$emit('select', 'employees')">Godziny pracowników</button>
      </nav>
    </div>
  </section>
</template>

<script setup>
defineProps({
  summary: { type: Object, required: true },
  warningsLabel: { type: String, required: true },
  showPublicationNotice: { type: Boolean, default: false }
})

defineEmits(['select'])
</script>

<style scoped>
.generator-preview-bar{display:flex;margin-top:7px;padding:8px;border:1px solid #c7d2fe;border-radius:10px;align-items:flex-start;justify-content:space-between;gap:12px;background:#eef2ff}.preview-bar-heading{display:flex;min-width:190px;flex-direction:column;gap:2px}.preview-bar-heading strong{color:#312e81;font-size:11px}.preview-bar-heading span{color:#6366f1;font-size:9px}.preview-bar-content{display:flex;align-items:flex-end;flex-direction:column;gap:7px}.preview-bar-stats{display:flex;align-items:center;flex-wrap:wrap;justify-content:flex-end;gap:4px 10px;color:#475569;font-size:10px;font-weight:750}.preview-bar-stats>div{display:inline-flex;min-height:24px;padding:3px 0;align-items:center;gap:3px}.preview-bar-stats span{color:#64748b}.preview-report-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:5px}.preview-report-actions button{min-height:32px;padding:4px 9px;border:1px solid #a5b4fc;border-radius:8px;color:#3730a3;background:#fff;font-size:10px;font-weight:800;cursor:pointer}.preview-report-actions button:hover,.preview-report-actions button:focus-visible{border-color:#6366f1;background:#eef2ff}.preview-report-actions span{font-weight:700}
@media(max-width:760px){.generator-preview-bar{align-items:stretch;flex-direction:column}.preview-bar-content{align-items:stretch}.preview-bar-stats,.preview-report-actions{justify-content:flex-start}}
</style>
