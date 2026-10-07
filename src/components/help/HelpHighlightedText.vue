<template>
  <template v-for="(segment, index) in segments" :key="`${index}-${segment.text}`">
    <mark v-if="segment.highlighted">{{ segment.text }}</mark>
    <template v-else>{{ segment.text }}</template>
  </template>
</template>

<script setup>
import { computed } from 'vue'
import { highlightHelpText } from '../../utils/helpSystem.js'

const props = defineProps({
  text: {
    type: String,
    default: ''
  },
  query: {
    type: String,
    default: ''
  }
})

const segments = computed(() => highlightHelpText(props.text, props.query))
</script>

<style scoped>
mark {
  padding: 0 2px;
  border-radius: 4px;
  color: inherit;
  background: #fde68a;
}
</style>
