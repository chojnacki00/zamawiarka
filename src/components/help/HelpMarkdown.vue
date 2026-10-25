<template>
  <div class="help-markdown">
    <template v-for="(block, blockIndex) in blocks" :key="blockIndex">
      <component
        :is="`h${block.level}`"
        v-if="block.type === 'heading'"
      >
        <template v-for="(token, tokenIndex) in block.inline" :key="tokenIndex">
          <strong v-if="token.type === 'strong'">
            <HelpHighlightedText :text="token.text" :query="highlightQuery" />
          </strong>
          <a
            v-else-if="token.type === 'link'"
            :href="token.href"
            :target="isExternalLink(token.href) ? '_blank' : undefined"
            :rel="isExternalLink(token.href) ? 'noopener noreferrer' : undefined"
          >
            <HelpHighlightedText :text="token.text" :query="highlightQuery" />
          </a>
          <HelpHighlightedText
            v-else
            :text="token.text"
            :query="highlightQuery"
          />
        </template>
      </component>

      <p v-else-if="block.type === 'paragraph'">
        <template v-for="(token, tokenIndex) in block.inline" :key="tokenIndex">
          <strong v-if="token.type === 'strong'">
            <HelpHighlightedText :text="token.text" :query="highlightQuery" />
          </strong>
          <a
            v-else-if="token.type === 'link'"
            :href="token.href"
            :target="isExternalLink(token.href) ? '_blank' : undefined"
            :rel="isExternalLink(token.href) ? 'noopener noreferrer' : undefined"
          >
            <HelpHighlightedText :text="token.text" :query="highlightQuery" />
          </a>
          <HelpHighlightedText
            v-else
            :text="token.text"
            :query="highlightQuery"
          />
        </template>
      </p>

      <component
        :is="block.ordered ? 'ol' : 'ul'"
        v-else-if="block.type === 'list'"
      >
        <li v-for="(item, itemIndex) in block.items" :key="itemIndex">
          <template v-for="(token, tokenIndex) in item" :key="tokenIndex">
            <strong v-if="token.type === 'strong'">
              <HelpHighlightedText :text="token.text" :query="highlightQuery" />
            </strong>
            <a
              v-else-if="token.type === 'link'"
              :href="token.href"
              :target="isExternalLink(token.href) ? '_blank' : undefined"
              :rel="isExternalLink(token.href) ? 'noopener noreferrer' : undefined"
            >
              <HelpHighlightedText :text="token.text" :query="highlightQuery" />
            </a>
            <HelpHighlightedText
              v-else
              :text="token.text"
              :query="highlightQuery"
            />
          </template>
        </li>
      </component>
    </template>
  </div>
</template>

<script setup>
import HelpHighlightedText from './HelpHighlightedText.vue'

defineProps({
  blocks: {
    type: Array,
    default: () => []
  },
  highlightQuery: {
    type: String,
    default: ''
  }
})

const isExternalLink = href => /^https?:\/\//i.test(String(href || ''))
</script>

<style scoped>
.help-markdown {
  color: #1e293b;
  font-size: 16px;
  line-height: 1.65;
  overflow-wrap: anywhere;
}

.help-markdown :is(h1, h2, h3) {
  color: #0f172a;
  line-height: 1.25;
}

.help-markdown h1 {
  margin: 0 0 18px;
  color: #0f4c81;
  font-size: 25px;
}

.help-markdown h2 {
  margin: 26px 0 10px;
  color: #1d4ed8;
  font-size: 20px;
}

.help-markdown h3 {
  margin: 22px 0 8px;
  color: #0369a1;
  font-size: 18px;
}

.help-markdown p {
  margin: 0 0 16px;
}

.help-markdown :is(ul, ol) {
  margin: 0 0 18px;
  padding-left: 24px;
}

.help-markdown li + li {
  margin-top: 8px;
}

.help-markdown a {
  color: #2563eb;
  font-weight: 700;
  text-underline-offset: 3px;
}
</style>
