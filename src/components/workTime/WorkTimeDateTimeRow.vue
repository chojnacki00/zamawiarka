<template>
  <div class="work-time-date-time-row">
    <label>
      <span>{{ dateLabel }}</span>
      <input v-model="dateModel" type="date" :disabled="disabled" />
    </label>
    <label>
      <span>{{ timeLabel }}</span>
      <input
        v-model="timeModel"
        type="text"
        inputmode="numeric"
        maxlength="5"
        :placeholder="timePlaceholder"
        :disabled="disabled"
        @blur="$emit('time-blur')"
      />
    </label>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  dateValue: { type: String, default: '' },
  timeValue: { type: String, default: '' },
  dateLabel: { type: String, required: true },
  timeLabel: { type: String, required: true },
  timePlaceholder: { type: String, default: '00:00' },
  disabled: { type: Boolean, default: false }
})

const emit = defineEmits(['update:dateValue', 'update:timeValue', 'time-blur'])

const dateModel = computed({
  get: () => props.dateValue,
  set: value => emit('update:dateValue', value)
})

const timeModel = computed({
  get: () => props.timeValue,
  set: value => emit('update:timeValue', value)
})
</script>

<style scoped>
.work-time-date-time-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 96px;
  column-gap: 10px;
  width: 100%;
  min-width: 0;
  min-inline-size: 0;
}

.work-time-date-time-row label {
  display: grid;
  grid-template-rows: 30px 46px;
  gap: 6px;
  min-width: 0;
  min-inline-size: 0;
  color: #334155;
  font-size: 12px;
  font-weight: 850;
}

.work-time-date-time-row label > span {
  display: flex;
  align-items: flex-end;
  min-width: 0;
  min-inline-size: 0;
  line-height: 1.2;
}

.work-time-date-time-row input {
  display: block;
  width: 100%;
  min-width: 0;
  min-inline-size: 0;
  max-width: 100%;
  height: 46px;
  min-height: 46px;
  box-sizing: border-box;
  padding: 10px;
  border: 1px solid #cbd5e1;
  border-radius: 11px;
  color: #111827;
  background: #fff;
  font: inherit;
  font-size: 16px;
  line-height: 1.25;
  -webkit-min-logical-width: 0;
}

.work-time-date-time-row input[type="date"] {
  -webkit-appearance: none;
  appearance: none;
}

.work-time-date-time-row input[type="date"]::-webkit-date-and-time-value {
  min-width: 0;
  text-align: left;
}

.work-time-date-time-row input:focus-visible {
  outline: 3px solid #93c5fd;
  outline-offset: 1px;
}

@media (max-width: 340px) {
  .work-time-date-time-row {
    grid-template-columns: minmax(0, 1fr) 92px;
    column-gap: 8px;
  }

  .work-time-date-time-row input {
    padding-right: 7px;
    padding-left: 7px;
  }
}
</style>
