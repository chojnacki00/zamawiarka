<template>
  <div ref="articleScrollContainer" class="help-article-page">
    <header class="help-article-topbar">
      <button
        class="help-article-back"
        type="button"
        aria-label="Wróć do wyników pomocy"
        @click="goBack"
      >←</button>
      <div>
        <span>{{ topic?.category || 'Pomoc' }}</span>
        <h1>{{ topic?.title || 'Nie znaleziono tematu' }}</h1>
      </div>
    </header>

    <main class="help-article-content">
      <article v-if="topic && hasAccess" class="help-article-card">
        <HelpMarkdown :blocks="topic.blocks" :highlight-query="query" />
      </article>
      <section v-else-if="!topic" class="help-article-missing">
        <h2>Nie znaleziono tematu</h2>
        <p>Ten artykuł nie istnieje albo został przeniesiony.</p>
        <button type="button" @click="goBack">Wróć do pomocy</button>
      </section>
    </main>
  </div>
</template>

<script setup>
import { computed, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HelpMarkdown from '../components/help/HelpMarkdown.vue'
import { getHelpTopic } from '../help/helpCatalog.js'
import { useAuthorizationStore } from '../stores/authorizationStore.js'
import { canAccessHelpTopic } from '../utils/helpSystem.js'

const route = useRoute()
const router = useRouter()
const authorizationStore = useAuthorizationStore()
const articleScrollContainer = ref(null)
const topic = computed(() => getHelpTopic(route.params.id))
const query = computed(() => String(route.query.q || ''))
const hasAccess = computed(() => canAccessHelpTopic(
  topic.value,
  authorizationStore.context
))

const goBack = () => {
  router.push({
    name: 'Pomoc',
    query: query.value ? { q: query.value } : {}
  })
}

watch(hasAccess, allowed => {
  if (topic.value && !allowed) router.replace({ name: 'Pomoc' })
})

onMounted(() => {
  if (articleScrollContainer.value) {
    articleScrollContainer.value.scrollTop = 0
  }
  if (topic.value && !hasAccess.value) router.replace({ name: 'Pomoc' })
})
</script>

<style scoped>
.help-article-page {
  height: calc(100dvh - 40px);
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  color: #0f172a;
  background: #f4f7fb;
}

.help-article-topbar {
  position: sticky;
  z-index: 20;
  top: 0;
  display: grid;
  min-width: 0;
  grid-template-columns: 48px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
  padding: max(8px, env(safe-area-inset-top)) 12px 8px;
  border-bottom: 1px solid #e2e8f0;
  background: #ffffff;
}

.help-article-topbar > div {
  min-width: 0;
}

.help-article-topbar span {
  display: block;
  color: #2563eb;
  font-size: 10px;
  font-weight: 850;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

.help-article-topbar h1 {
  margin: 2px 0 0;
  overflow: hidden;
  font-size: 18px;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.help-article-back {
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

.help-article-content {
  width: min(100%, 760px);
  margin: 0 auto;
  padding: 16px 12px calc(32px + env(safe-area-inset-bottom));
  box-sizing: border-box;
}

.help-article-card,
.help-article-missing {
  min-width: 0;
  padding: 20px 18px;
  border: 1px solid #dbe5f1;
  border-radius: 20px;
  background: #ffffff;
  box-shadow: 0 10px 30px rgba(15, 23, 42, 0.06);
  box-sizing: border-box;
}

.help-article-missing {
  text-align: center;
}

.help-article-missing h2 {
  margin-top: 0;
}

.help-article-missing button {
  min-height: 46px;
  padding: 0 18px;
  border: 0;
  border-radius: 13px;
  color: #ffffff;
  background: #2563eb;
  font-weight: 800;
}

@media (min-width: 720px) {
  .help-article-content {
    padding-top: 28px;
  }

  .help-article-card {
    padding: 30px 34px;
  }
}
</style>
