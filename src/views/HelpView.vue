<template>
  <div ref="helpScrollContainer" class="help-page">
    <header class="help-topbar">
      <button
        class="help-back"
        type="button"
        aria-label="Wróć do menu głównego"
        @click="router.push('/')"
      >←</button>
      <h1>Pomoc</h1>
    </header>

    <main class="help-content">
      <label class="help-search">
        <span class="sr-only">Szukaj w pomocy</span>
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-4-4" />
        </svg>
        <input
          v-model="query"
          type="search"
          placeholder="Szukaj w pomocy…"
          autocomplete="off"
        >
        <button
          v-if="query"
          type="button"
          aria-label="Wyczyść wyszukiwanie"
          @click="clearQuery"
        >×</button>
      </label>

      <template v-if="query.trim()">
        <p class="help-result-count" aria-live="polite">
          {{ results.length
            ? `Znaleziono: ${results.length}`
            : 'Nie znaleziono pasujących tematów.' }}
        </p>
        <div v-if="results.length" class="help-result-list">
          <button
            v-for="result in results"
            :key="result.topic.id"
            class="help-result-card"
            type="button"
            @click="openTopic(result.topic.id)"
          >
            <span class="help-result-category">{{ result.topic.category }}</span>
            <strong>
              <HelpHighlightedText
                :text="result.topic.title"
                :query="query"
              />
            </strong>
            <span
              v-for="(snippet, index) in result.snippets"
              :key="index"
              class="help-result-snippet"
            >
              <HelpHighlightedText :text="snippet" :query="query" />
            </span>
            <span class="help-result-arrow" aria-hidden="true">›</span>
          </button>
        </div>
        <button v-else class="help-clear" type="button" @click="clearQuery">
          Wyczyść wyszukiwanie
        </button>
      </template>

      <div v-else class="help-groups">
        <section v-for="group in groups" :key="group.category">
          <h2>{{ group.category }}</h2>
          <div class="help-topic-list">
            <button
              v-for="topic in group.topics"
              :key="topic.id"
              type="button"
              @click="openTopic(topic.id)"
            >
              <span>{{ topic.title }}</span>
              <span aria-hidden="true">›</span>
            </button>
          </div>
        </section>
      </div>
    </main>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HelpHighlightedText from '../components/help/HelpHighlightedText.vue'
import { helpTopics } from '../help/helpCatalog.js'
import {
  consumeHelpScrollPosition,
  readHelpListState,
  rememberHelpListState
} from '../help/helpNavigation.js'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import {
  filterHelpTopics,
  groupHelpTopics,
  searchHelpTopics
} from '../utils/helpSystem.js'

const route = useRoute()
const router = useRouter()
const authorizationStore = useAuthorizationStore()
const rememberedState = readHelpListState()
const query = ref(String(route.query.q || rememberedState.query || ''))
const helpScrollContainer = ref(null)

const allowedTopics = computed(() => filterHelpTopics(
  helpTopics,
  authorizationStore.context
))
const groups = computed(() => groupHelpTopics(allowedTopics.value))
const results = computed(() => searchHelpTopics(allowedTopics.value, query.value))

watch(query, value => {
  const normalized = String(value || '')
  const nextQuery = { ...route.query }
  if (normalized) nextQuery.q = normalized
  else delete nextQuery.q
  router.replace({ name: 'Pomoc', query: nextQuery })
})

const clearQuery = () => {
  query.value = ''
}

const openTopic = topicId => {
  rememberHelpListState({
    query: query.value,
    scrollY: helpScrollContainer.value?.scrollTop || 0
  })
  router.push({
    name: 'PomocArtykul',
    params: { id: topicId },
    query: query.value ? { q: query.value } : {}
  })
}

onMounted(async () => {
  const scrollY = consumeHelpScrollPosition()
  if (scrollY === null) return
  await nextTick()
  if (helpScrollContainer.value) {
    helpScrollContainer.value.scrollTop = scrollY
  }
})
</script>

<style scoped>
.help-page {
  height: calc(100dvh - 40px);
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  color: #0f172a;
  background: #f4f7fb;
}

.help-topbar {
  position: sticky;
  z-index: 20;
  top: 0;
  display: grid;
  min-height: 64px;
  grid-template-columns: 48px 1fr 48px;
  align-items: center;
  padding: max(8px, env(safe-area-inset-top)) 12px 8px;
  border-bottom: 1px solid #e2e8f0;
  background: #ffffff;
}

.help-topbar h1 {
  margin: 0;
  color: #020617;
  font-size: 22px;
  font-weight: 900;
  text-align: center;
}

.help-back {
  display: grid;
  width: 44px;
  height: 44px;
  place-items: center;
  padding: 0;
  border: 1px solid #dbe5f1;
  border-radius: 50%;
  color: #2563eb;
  background: #ffffff;
  font-size: 24px;
}

.help-content {
  width: min(100%, 760px);
  margin: 0 auto;
  padding: 18px 14px calc(32px + env(safe-area-inset-bottom));
  box-sizing: border-box;
}

.help-search {
  display: grid;
  min-height: 52px;
  grid-template-columns: 24px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 0 14px;
  border: 1px solid #cbd5e1;
  border-radius: 16px;
  background: #ffffff;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.06);
}

.help-search:focus-within {
  border-color: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14);
}

.help-search svg {
  width: 22px;
  fill: none;
  stroke: #64748b;
  stroke-width: 2;
}

.help-search input {
  width: 100%;
  min-width: 0;
  padding: 13px 0;
  border: 0;
  outline: 0;
  color: #0f172a;
  background: transparent;
  font: inherit;
  font-size: 16px;
}

.help-search button {
  width: 36px;
  height: 36px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  color: #475569;
  background: #f1f5f9;
  font-size: 24px;
}

.help-result-count {
  margin: 16px 2px 10px;
  color: #64748b;
  font-size: 14px;
  font-weight: 700;
}

.help-result-list,
.help-topic-list {
  display: grid;
  gap: 10px;
}

.help-result-card {
  position: relative;
  display: flex;
  width: 100%;
  min-width: 0;
  flex-direction: column;
  gap: 7px;
  padding: 16px 42px 16px 16px;
  border: 1px solid #dbe5f1;
  border-radius: 16px;
  color: #0f172a;
  background: #ffffff;
  text-align: left;
}

.help-result-card strong {
  font-size: 17px;
}

.help-result-category {
  color: #2563eb;
  font-size: 11px;
  font-weight: 850;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}

.help-result-snippet {
  color: #475569;
  font-size: 14px;
  line-height: 1.45;
}

.help-result-arrow {
  position: absolute;
  top: 50%;
  right: 16px;
  color: #94a3b8;
  font-size: 28px;
  transform: translateY(-50%);
}

.help-clear {
  min-height: 46px;
  padding: 0 18px;
  border: 1px solid #bfdbfe;
  border-radius: 13px;
  color: #1d4ed8;
  background: #eff6ff;
  font-weight: 800;
}

.help-groups {
  display: grid;
  gap: 24px;
  margin-top: 22px;
}

.help-groups h2 {
  margin: 0 0 10px 2px;
  color: #1d4ed8;
  font-size: 15px;
  font-weight: 900;
  letter-spacing: 0.03em;
  text-transform: uppercase;
}

.help-topic-list button {
  display: flex;
  width: 100%;
  min-height: 54px;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border: 1px solid #dbe5f1;
  border-radius: 15px;
  color: #0f172a;
  background: #ffffff;
  font-size: 16px;
  font-weight: 750;
  text-align: left;
}

.help-topic-list button span:last-child {
  color: #94a3b8;
  font-size: 26px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}

@media (min-width: 720px) {
  .help-content {
    padding-top: 28px;
  }
}
</style>
