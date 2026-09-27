<template>
  <span class="app-info-popover" @keydown.esc.stop.prevent="close">
    <button
      type="button"
      class="app-info-popover-trigger"
      :aria-label="label"
      :aria-expanded="isOpen ? 'true' : 'false'"
      :aria-controls="panelId"
      @click="toggle"
    >i</button>
    <span
      v-if="isOpen"
      :id="panelId"
      class="app-info-popover-panel"
      role="note"
    >
      <slot />
      <button type="button" class="app-info-popover-close" aria-label="Zamknij informację" @click="close">×</button>
    </span>
  </span>
</template>

<script setup>
import { ref, useId } from 'vue'

defineProps({
  label: {
    type: String,
    default: 'Więcej informacji'
  }
})

const isOpen = ref(false)
const panelId = `app-info-${useId()}`

const toggle = () => {
  isOpen.value = !isOpen.value
}

const close = () => {
  isOpen.value = false
}
</script>

<style scoped>
.app-info-popover {
  position: relative;
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
}

.app-info-popover-trigger {
  display: grid;
  width: 34px;
  height: 34px;
  padding: 0;
  place-items: center;
  border: 1px solid #93c5fd;
  border-radius: 50%;
  color: #1d4ed8;
  background: #eff6ff;
  font-size: 16px;
  font-weight: 900;
  cursor: pointer;
}

.app-info-popover-trigger:focus-visible,
.app-info-popover-close:focus-visible {
  outline: 3px solid rgba(37, 99, 235, .28);
  outline-offset: 2px;
}

.app-info-popover-panel {
  position: absolute;
  z-index: 2;
  top: calc(100% + 9px);
  right: 0;
  width: min(310px, calc(100vw - 64px));
  box-sizing: border-box;
  padding: 13px 38px 13px 14px;
  border: 1px solid #93c5fd;
  border-radius: 13px;
  color: #1e3a8a;
  background: #fff;
  box-shadow: 0 12px 30px rgba(30, 64, 175, .2);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.5;
}

.app-info-popover-panel::before {
  position: absolute;
  top: -6px;
  right: 11px;
  width: 10px;
  height: 10px;
  border-top: 1px solid #93c5fd;
  border-left: 1px solid #93c5fd;
  background: #fff;
  content: '';
  transform: rotate(45deg);
}

.app-info-popover-close {
  position: absolute;
  top: 6px;
  right: 6px;
  display: grid;
  width: 28px;
  height: 28px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: 50%;
  color: #475569;
  background: #f1f5f9;
  font-size: 19px;
  cursor: pointer;
}
</style>
