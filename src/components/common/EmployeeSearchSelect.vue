<template>
  <div ref="rootElement" class="employee-search-select">
    <div ref="controlElement" class="employee-search-select-control">
      <input
        ref="inputElement"
        class="employee-search-select-input"
        type="text"
        role="combobox"
        autocomplete="off"
        aria-autocomplete="list"
        :aria-label="ariaLabel"
        :aria-controls="listboxId"
        :aria-expanded="isOpen ? 'true' : 'false'"
        :aria-activedescendant="activeOptionIndex >= 0 ? getOptionId(activeOptionIndex) : undefined"
        :disabled="disabled"
        :placeholder="isSearching ? searchPlaceholder : placeholder"
        :value="inputValue"
        @focus="startSearch"
        @input="handleSearchInput"
        @keydown.down.prevent="moveActiveOption(1)"
        @keydown.up.prevent="moveActiveOption(-1)"
        @keydown.enter.prevent="selectActiveOption"
        @keydown.esc.prevent.stop="closeList({ restoreFocus: 'input' })"
      >
      <button
        ref="toggleElement"
        class="employee-search-select-toggle"
        type="button"
        :aria-label="isOpen ? 'Zamknij listę pracowników' : 'Rozwiń listę pracowników'"
        :aria-controls="listboxId"
        :aria-expanded="isOpen ? 'true' : 'false'"
        :disabled="disabled"
        @pointerdown.prevent
        @click="toggleFromArrow"
        @keydown.down.prevent="openFromArrow({ focusOption: true })"
        @keydown.up.prevent="openFromArrow({ focusOption: true, last: true })"
        @keydown.esc.prevent="closeList({ restoreFocus: 'toggle' })"
      >
        <svg
          class="employee-search-select-chevron"
          :class="{ open: isOpen }"
          viewBox="0 0 20 20"
          aria-hidden="true"
        >
          <path d="M5.5 7.5 10 12l4.5-4.5" />
        </svg>
      </button>
    </div>

    <Teleport to="body">
      <div
        v-if="isOpen"
        :id="listboxId"
        ref="listElement"
        class="employee-search-select-list"
        role="listbox"
        :aria-label="ariaLabel"
        :style="panelStyle"
        @keydown.esc.prevent.stop="closeList({ restoreFocus: 'input' })"
      >
        <button
          v-for="(option, optionIndex) in filteredOptions"
          :id="getOptionId(optionIndex)"
          :key="String(option.value)"
          :ref="element => setOptionElement(element, optionIndex)"
          class="employee-search-select-option"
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
          @keydown.tab="closeList()"
        >
          <span>{{ option.label }}</span>
          <svg
            v-if="option.value === modelValue"
            class="employee-search-select-check"
            viewBox="0 0 20 20"
            aria-hidden="true"
          >
            <path d="m4.5 10 3.4 3.4 7.6-7.6" />
          </svg>
        </button>
        <p v-if="!filteredOptions.length" class="employee-search-select-empty">
          Brak pasujących pracowników.
        </p>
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
import { filterEmployeeSelectOptions } from '../../utils/employeeSelect.js'

let employeeSelectSequence = 0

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
  placeholder: {
    type: String,
    default: 'Wybierz pracownika'
  },
  searchPlaceholder: {
    type: String,
    default: 'Wpisz imię lub nazwisko'
  }
})

const emit = defineEmits(['update:modelValue'])
const componentId = `employee-search-select-${++employeeSelectSequence}`
const listboxId = `${componentId}-listbox`
const rootElement = ref(null)
const controlElement = ref(null)
const inputElement = ref(null)
const toggleElement = ref(null)
const listElement = ref(null)
const optionElements = ref([])
const activeOptionIndex = ref(-1)
const isOpen = ref(false)
const isSearching = ref(false)
const searchQuery = ref('')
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
const filteredOptions = computed(() => filterEmployeeSelectOptions(
  props.options,
  isSearching.value ? searchQuery.value : ''
))
const inputValue = computed(() => (
  isSearching.value ? searchQuery.value : selectedOption.value?.label || ''
))
const panelStyle = computed(() => ({
  bottom: panelLayout.value.bottom === null
    ? 'auto'
    : `${panelLayout.value.bottom}px`,
  left: `${panelLayout.value.left}px`,
  maxHeight: `${panelLayout.value.maxHeight}px`,
  top: panelLayout.value.top === null
    ? 'auto'
    : `${panelLayout.value.top}px`,
  width: `${panelLayout.value.width}px`
}))

const getOptionId = optionIndex => `${componentId}-option-${optionIndex}`
const setOptionElement = (element, optionIndex) => {
  if (element) optionElements.value[optionIndex] = element
}

onBeforeUpdate(() => {
  optionElements.value = []
})

const updatePanelPosition = () => {
  if (!isOpen.value || !controlElement.value) return
  panelLayout.value = getDropdownPanelLayout({
    triggerRect: controlElement.value.getBoundingClientRect(),
    viewportWidth: document.documentElement.clientWidth,
    viewportHeight: window.innerHeight
  })
}

const getInitialOptionIndex = ({ last = false } = {}) => {
  const selectedIndex = filteredOptions.value.findIndex(
    option => option.value === props.modelValue && !option.disabled
  )
  if (selectedIndex >= 0) return selectedIndex
  return findEnabledOptionIndex({
    options: filteredOptions.value,
    currentIndex: last ? filteredOptions.value.length : -1,
    direction: last ? -1 : 1
  })
}

const focusOption = async optionIndex => {
  if (optionIndex < 0) return
  activeOptionIndex.value = optionIndex
  await nextTick()
  optionElements.value[optionIndex]?.focus?.({ preventScroll: true })
  optionElements.value[optionIndex]?.scrollIntoView?.({ block: 'nearest' })
}

const setActiveOption = optionIndex => {
  activeOptionIndex.value = optionIndex
  nextTick(() => {
    optionElements.value[optionIndex]?.scrollIntoView?.({ block: 'nearest' })
  })
}

const openList = async ({ focusOptionElement = false, last = false } = {}) => {
  if (props.disabled || !props.options.length) return
  isOpen.value = true
  await nextTick()
  updatePanelPosition()
  const optionIndex = getInitialOptionIndex({ last })
  if (focusOptionElement) await focusOption(optionIndex)
  else setActiveOption(optionIndex)
}

const resetSearch = () => {
  isSearching.value = false
  searchQuery.value = ''
}

const closeList = async ({ restoreFocus = '' } = {}) => {
  if (!isOpen.value && !isSearching.value) return
  isOpen.value = false
  activeOptionIndex.value = -1
  resetSearch()
  if (restoreFocus) {
    await nextTick()
    const target = restoreFocus === 'toggle'
      ? toggleElement.value
      : inputElement.value
    target?.focus?.({ preventScroll: true })
  }
}

const startSearch = async () => {
  if (props.disabled) return
  if (!isSearching.value) {
    isSearching.value = true
    searchQuery.value = ''
  }
  await openList()
}

const handleSearchInput = event => {
  if (!isSearching.value) isSearching.value = true
  searchQuery.value = String(event?.target?.value || '')
  if (!isOpen.value) openList()
  else activeOptionIndex.value = findEnabledOptionIndex({
    options: filteredOptions.value,
    currentIndex: -1,
    direction: 1
  })
}

const openFromArrow = ({ focusOption: shouldFocus = false, last = false } = {}) => {
  resetSearch()
  openList({ focusOptionElement: shouldFocus, last })
}

const toggleFromArrow = () => {
  if (isOpen.value) {
    closeList({ restoreFocus: 'toggle' })
    return
  }
  openFromArrow()
}

const selectOption = option => {
  if (option?.disabled) return
  emit('update:modelValue', option.value)
  closeList({ restoreFocus: 'toggle' })
}

const moveActiveOption = direction => {
  if (!isOpen.value) {
    openList()
    return
  }
  const optionIndex = findEnabledOptionIndex({
    options: filteredOptions.value,
    currentIndex: activeOptionIndex.value,
    direction
  })
  setActiveOption(optionIndex)
}

const selectActiveOption = () => {
  if (!isOpen.value) {
    startSearch()
    return
  }
  const option = filteredOptions.value[activeOptionIndex.value]
  if (option) selectOption(option)
}

const focusRelativeOption = direction => {
  const optionIndex = findEnabledOptionIndex({
    options: filteredOptions.value,
    currentIndex: activeOptionIndex.value,
    direction
  })
  focusOption(optionIndex)
}

const focusBoundaryOption = boundary => {
  const last = boundary === 'last'
  focusOption(findEnabledOptionIndex({
    options: filteredOptions.value,
    currentIndex: last ? filteredOptions.value.length : -1,
    direction: last ? -1 : 1
  }))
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
watch(filteredOptions, options => {
  if (!isOpen.value) return
  activeOptionIndex.value = findEnabledOptionIndex({
    options,
    currentIndex: -1,
    direction: 1
  })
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
.employee-search-select {
  width: 100%;
  min-width: 0;
}

.employee-search-select-control {
  display: grid;
  width: 100%;
  min-width: 0;
  min-height: 48px;
  box-sizing: border-box;
  grid-template-columns: minmax(0, 1fr) 48px;
  border: 1px solid #bfdbfe;
  border-radius: 14px;
  background: #eff6ff;
  box-shadow: 0 3px 10px rgba(30, 64, 175, .06);
}

.employee-search-select-input,
.employee-search-select-toggle {
  min-width: 0;
  min-height: 46px;
  border: 0;
  color: #1e3a8a;
  background: transparent;
}

.employee-search-select-input {
  width: 100%;
  padding: 0 4px 0 14px;
  box-sizing: border-box;
  font-size: 16px;
  font-weight: 750;
  text-overflow: ellipsis;
}

.employee-search-select-input::placeholder {
  color: #64748b;
  opacity: 1;
}

.employee-search-select-input:focus,
.employee-search-select-toggle:focus {
  outline: 0;
}

.employee-search-select-control:focus-within {
  outline: 3px solid rgba(37, 99, 235, .26);
  outline-offset: 2px;
}

.employee-search-select-toggle {
  display: grid;
  width: 48px;
  padding: 0;
  place-items: center;
  border-left: 1px solid #bfdbfe;
  border-radius: 0 13px 13px 0;
}

.employee-search-select-chevron,
.employee-search-select-check {
  width: 22px;
  height: 22px;
  color: #2563eb;
}

.employee-search-select-chevron {
  transition: transform .16s ease;
}

.employee-search-select-chevron.open {
  transform: rotate(180deg);
}

.employee-search-select-chevron path,
.employee-search-select-check path {
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 2;
}

.employee-search-select-list {
  position: fixed;
  z-index: 4600;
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

.employee-search-select-option {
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

.employee-search-select-option > span {
  overflow-wrap: anywhere;
}

.employee-search-select-option:hover,
.employee-search-select-option.active {
  color: #1e40af;
  background: #eff6ff;
}

.employee-search-select-option.selected {
  color: #1e3a8a;
  background: #dbeafe;
}

.employee-search-select-option:focus-visible {
  outline: 2px solid #2563eb;
  outline-offset: -2px;
}

.employee-search-select-empty {
  margin: 0;
  padding: 14px 10px;
  color: #64748b;
  font-size: 14px;
  font-weight: 700;
  text-align: center;
}
</style>
