<template>
  <div ref="rootElement" class="app-select-dropdown">
    <button
      ref="triggerElement"
      class="app-select-dropdown-trigger"
      type="button"
      role="combobox"
      aria-haspopup="listbox"
      :aria-label="ariaLabel"
      :aria-controls="listboxId"
      :aria-expanded="isOpen ? 'true' : 'false'"
      :disabled="disabled"
      @click="toggleList"
      @keydown.down.prevent="openList('selected-or-first')"
      @keydown.up.prevent="openList('selected-or-last')"
      @keydown.esc.prevent="closeList({ restoreFocus: true })"
    >
      <span :class="{ placeholder: !selectedOption }">
        {{ selectedOption?.label || placeholder }}
      </span>
      <svg
        class="app-select-dropdown-chevron"
        :class="{ open: isOpen }"
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <path d="M5.5 7.5 10 12l4.5-4.5" />
      </svg>
    </button>

    <Teleport to="body">
      <div
        v-if="isOpen"
        :id="listboxId"
        ref="listElement"
        class="app-select-dropdown-list"
        role="listbox"
        :aria-label="ariaLabel"
        :style="panelStyle"
        @keydown.esc.prevent.stop="closeList({ restoreFocus: true })"
      >
        <button
          v-for="(option, optionIndex) in options"
          :id="getOptionId(optionIndex)"
          :key="String(option.value)"
          :ref="element => setOptionElement(element, optionIndex)"
          class="app-select-dropdown-option"
          :class="{
            active: optionIndex === activeOptionIndex,
            selected: option.value === modelValue
          }"
          type="button"
          role="option"
          tabindex="-1"
          :aria-selected="option.value === modelValue ? 'true' : 'false'"
          :disabled="option.disabled"
          @focus="activeOptionIndex = optionIndex"
          @click="selectOption(option)"
          @keydown.down.prevent="focusRelativeOption(1)"
          @keydown.up.prevent="focusRelativeOption(-1)"
          @keydown.home.prevent="focusBoundaryOption('first')"
          @keydown.end.prevent="focusBoundaryOption('last')"
          @keydown.enter.prevent="selectOption(option)"
          @keydown.space.prevent="selectOption(option)"
          @keydown.tab="handleOptionTab"
        >
          <span>{{ option.label }}</span>
          <svg
            v-if="option.value === modelValue"
            class="app-select-dropdown-check"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <path d="m4.5 10 3.4 3.4 7.6-7.6" />
          </svg>
        </button>
      </div>
    </Teleport>
  </div>
</template>

<script setup>
import {
  computed,
  nextTick,
  onBeforeUpdate,
  onMounted,
  onUnmounted,
  ref,
  watch
} from 'vue'
import {
  findEnabledOptionIndex,
  getDropdownPanelLayout
} from '../../utils/appSelectDropdown.js'

let dropdownSequence = 0

const props = defineProps({
  ariaLabel: {
    type: String,
    required: true
  },
  disabled: {
    type: Boolean,
    default: false
  },
  modelValue: {
    default: null
  },
  options: {
    type: Array,
    default: () => []
  },
  panelZIndex: {
    type: Number,
    default: 4600
  },
  placeholder: {
    type: String,
    default: 'Wybierz'
  }
})

const emit = defineEmits(['update:modelValue'])
const componentId = `app-select-dropdown-${++dropdownSequence}`
const listboxId = `${componentId}-listbox`
const rootElement = ref(null)
const triggerElement = ref(null)
const listElement = ref(null)
const optionElements = ref([])
const activeOptionIndex = ref(-1)
const isOpen = ref(false)
const panelLayout = ref({
  bottom: null,
  left: 8,
  maxHeight: 320,
  top: 0,
  width: 0
})

const selectedOption = computed(() => props.options.find(
  option => option.value === props.modelValue
) || null)

const panelStyle = computed(() => ({
  bottom: panelLayout.value.bottom === null
    ? 'auto'
    : `${panelLayout.value.bottom}px`,
  left: `${panelLayout.value.left}px`,
  maxHeight: `${panelLayout.value.maxHeight}px`,
  top: panelLayout.value.top === null
    ? 'auto'
    : `${panelLayout.value.top}px`,
  width: `${panelLayout.value.width}px`,
  zIndex: String(props.panelZIndex)
}))

const getOptionId = optionIndex => `${componentId}-option-${optionIndex}`

const setOptionElement = (element, optionIndex) => {
  if (element) optionElements.value[optionIndex] = element
}

onBeforeUpdate(() => {
  optionElements.value = []
})

const updatePanelPosition = () => {
  if (!isOpen.value || !triggerElement.value) return
  const triggerRect = triggerElement.value.getBoundingClientRect()
  panelLayout.value = getDropdownPanelLayout({
    triggerRect,
    viewportWidth: document.documentElement.clientWidth,
    viewportHeight: window.innerHeight
  })
}

const getSelectedOptionIndex = () => props.options.findIndex(
  option => option.value === props.modelValue && !option.disabled
)

const focusOption = async optionIndex => {
  if (optionIndex < 0) return
  activeOptionIndex.value = optionIndex
  await nextTick()
  optionElements.value[optionIndex]?.focus?.({ preventScroll: true })
  optionElements.value[optionIndex]?.scrollIntoView?.({ block: 'nearest' })
}

const openList = async focusMode => {
  if (props.disabled || !props.options.length) return
  isOpen.value = true
  await nextTick()
  updatePanelPosition()

  const selectedIndex = getSelectedOptionIndex()
  const boundaryDirection = focusMode === 'selected-or-last' ? -1 : 1
  const boundaryStart = boundaryDirection > 0 ? -1 : props.options.length
  const optionIndex = selectedIndex >= 0
    ? selectedIndex
    : findEnabledOptionIndex({
        options: props.options,
        currentIndex: boundaryStart,
        direction: boundaryDirection
      })

  await focusOption(optionIndex)
}

const closeList = async ({ restoreFocus = false } = {}) => {
  if (!isOpen.value) return
  isOpen.value = false
  activeOptionIndex.value = -1
  if (restoreFocus) {
    await nextTick()
    triggerElement.value?.focus?.()
  }
}

const toggleList = () => {
  if (isOpen.value) {
    closeList({ restoreFocus: true })
    return
  }
  openList('selected-or-first')
}

const selectOption = option => {
  if (option?.disabled) return
  emit('update:modelValue', option.value)
  closeList({ restoreFocus: true })
}

const focusRelativeOption = direction => {
  const optionIndex = findEnabledOptionIndex({
    options: props.options,
    currentIndex: activeOptionIndex.value,
    direction
  })
  focusOption(optionIndex)
}

const focusBoundaryOption = boundary => {
  const direction = boundary === 'last' ? -1 : 1
  const currentIndex = direction > 0 ? -1 : props.options.length
  focusOption(findEnabledOptionIndex({
    options: props.options,
    currentIndex,
    direction
  }))
}

const handleOptionTab = () => {
  isOpen.value = false
  activeOptionIndex.value = -1
  triggerElement.value?.focus?.({ preventScroll: true })
}

const handleDocumentPointerDown = event => {
  if (!isOpen.value) return
  if (rootElement.value?.contains(event.target)) return
  if (listElement.value?.contains(event.target)) return
  closeList()
}

const handleViewportChange = () => {
  if (isOpen.value) updatePanelPosition()
}

watch(() => props.disabled, disabled => {
  if (disabled) closeList()
})

watch(() => props.options, () => {
  if (isOpen.value && !props.options.length) closeList()
})

onMounted(() => {
  document.addEventListener('pointerdown', handleDocumentPointerDown, true)
  window.addEventListener('resize', handleViewportChange)
  window.addEventListener('scroll', handleViewportChange, true)
})

onUnmounted(() => {
  document.removeEventListener('pointerdown', handleDocumentPointerDown, true)
  window.removeEventListener('resize', handleViewportChange)
  window.removeEventListener('scroll', handleViewportChange, true)
})
</script>

<style scoped>
.app-select-dropdown {
  width: 100%;
  min-width: 0;
}

.app-select-dropdown-trigger {
  display: grid;
  width: 100%;
  min-width: 0;
  min-height: 48px;
  padding: 0 12px 0 14px;
  box-sizing: border-box;
  grid-template-columns: minmax(0, 1fr) 24px;
  align-items: center;
  gap: 9px;
  border: 1px solid #bfdbfe;
  border-radius: 14px;
  color: #1e3a8a;
  background: #eff6ff;
  box-shadow: 0 3px 10px rgba(30, 64, 175, .06);
  font-size: 16px;
  font-weight: 750;
  text-align: left;
}

.app-select-dropdown-trigger > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.app-select-dropdown-trigger > span.placeholder {
  color: #64748b;
}

.app-select-dropdown-trigger:focus-visible {
  outline: 3px solid rgba(37, 99, 235, .26);
  outline-offset: 2px;
}

.app-select-dropdown-chevron {
  width: 22px;
  height: 22px;
  color: #2563eb;
  transition: transform .16s ease;
}

.app-select-dropdown-chevron.open {
  transform: rotate(180deg);
}

.app-select-dropdown-chevron path,
.app-select-dropdown-check path {
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 2;
}

.app-select-dropdown-list {
  position: fixed;
  box-sizing: border-box;
  padding: 6px;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;
  border: 1px solid #bfdbfe;
  border-radius: 14px;
  background: #ffffff;
  box-shadow: 0 16px 38px rgba(15, 23, 42, .22);
}

.app-select-dropdown-option {
  display: grid;
  width: 100%;
  min-width: 0;
  min-height: 44px;
  padding: 9px 10px;
  grid-template-columns: minmax(0, 1fr) 22px;
  align-items: center;
  gap: 8px;
  border: 0;
  border-radius: 10px;
  color: #334155;
  background: transparent;
  font-size: 15px;
  font-weight: 700;
  text-align: left;
}

.app-select-dropdown-option > span {
  overflow-wrap: anywhere;
}

.app-select-dropdown-option:hover,
.app-select-dropdown-option.active {
  color: #1e40af;
  background: #eff6ff;
}

.app-select-dropdown-option.selected {
  color: #1e3a8a;
  background: #dbeafe;
}

.app-select-dropdown-option:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: -2px;
}

.app-select-dropdown-option:disabled {
  color: #94a3b8;
  opacity: .65;
}

.app-select-dropdown-check {
  width: 20px;
  height: 20px;
  color: #2563eb;
}
</style>
