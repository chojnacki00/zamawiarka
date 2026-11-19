<template>
  <div class="password-requirements" aria-label="Wymagania hasła">
    <p>Hasło musi zawierać:</p>
    <ul>
      <li :class="{ met: state.minimumLength }">minimum 8 znaków</li>
      <li :class="{ met: state.lowercase }">małą literę</li>
      <li :class="{ met: state.uppercase }">wielką literę</li>
      <li :class="{ met: state.number }">cyfrę</li>
      <li :class="{ met: state.specialCharacter }">znak specjalny</li>
    </ul>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { getPasswordRequirementState } from '../../utils/passwordRequirements.js'

const props = defineProps({
  password: {
    type: String,
    default: ''
  }
})

const state = computed(() => getPasswordRequirementState(props.password))
</script>

<style scoped>
.password-requirements {
  display: grid;
  gap: 7px;
  padding: 12px 14px;
  border: 1px solid #dbe4f0;
  border-radius: 13px;
  color: #475569;
  background: #f8fafc;
  font-size: 13px;
  line-height: 1.35;
}
.password-requirements p { margin: 0; color: #334155; font-weight: 800; }
.password-requirements ul { display: grid; gap: 5px; margin: 0; padding: 0; list-style: none; }
.password-requirements li { position: relative; padding-left: 20px; }
.password-requirements li::before { position: absolute; left: 0; content: '○'; color: #64748b; font-weight: 900; }
.password-requirements li.met { color: #166534; }
.password-requirements li.met::before { content: '✓'; color: #15803d; }
</style>
