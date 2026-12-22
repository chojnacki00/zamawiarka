import {
  ACCESS_PRINCIPALS,
  accessContextHasAnyPermission
} from './accessControl.js'

export const HELP_CATEGORIES = Object.freeze([
  'Pierwsze kroki',
  'Zamawiarka',
  'Grafik',
  'Zespół i dostęp',
  'Ustawienia'
])

export const HELP_PERMISSION_KEYS = Object.freeze([
  'can_view_zamawiarka',
  'can_create_orders',
  'can_edit_products',
  'can_view_foodcost',
  'can_edit_menu',
  'can_view_schedule',
  'can_manage_schedule',
  'can_use_work_time',
  'can_manage_team_work_time',
  'can_correct_work_time',
  'can_display_work_time_qr',
  'can_register_work_time_without_qr',
  'can_manage_work_time_qr_terminals',
  'can_manage_roles',
  'can_manage_employees'
])

const REQUIRED_METADATA = ['id', 'title', 'category', 'order', 'access']
const HELP_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const SAFE_LINK_PATTERN = /^(https?:\/\/|mailto:|\/)/i

const parseFrontMatter = (source, fileName) => {
  const normalizedSource = String(source || '').replace(/^\uFEFF/, '')
  const match = normalizedSource.match(/^---\s*\r?\n([\s\S]*?)\r?\n---\s*\r?\n?([\s\S]*)$/)
  if (!match) {
    throw new Error(`[pomoc] ${fileName}: brak poprawnego bloku metadanych.`)
  }

  const metadata = {}
  match[1].split(/\r?\n/).forEach((line, index) => {
    if (!line.trim()) return
    const separatorIndex = line.indexOf(':')
    if (separatorIndex < 1) {
      throw new Error(
        `[pomoc] ${fileName}:${index + 2}: nieprawidłowy wpis metadanych.`
      )
    }
    const key = line.slice(0, separatorIndex).trim()
    const value = line.slice(separatorIndex + 1).trim()
    metadata[key] = value
  })

  for (const key of REQUIRED_METADATA) {
    if (!metadata[key]) {
      throw new Error(`[pomoc] ${fileName}: brak metadanej „${key}”.`)
    }
  }

  return { metadata, body: match[2].trim() }
}

const parseAccess = (value, fileName) => {
  const tags = String(value || '')
    .split(',')
    .map(tag => tag.trim())
    .filter(Boolean)

  if (!tags.length) {
    throw new Error(`[pomoc] ${fileName}: pole „access” nie może być puste.`)
  }
  if ((tags.includes('authenticated') || tags.includes('owner')) && tags.length > 1) {
    throw new Error(
      `[pomoc] ${fileName}: „authenticated” nie może być łączone z uprawnieniami.`
    )
  }

  for (const tag of tags) {
    if (!['authenticated', 'owner'].includes(tag) && !HELP_PERMISSION_KEYS.includes(tag)) {
      throw new Error(`[pomoc] ${fileName}: nieznany dostęp „${tag}”.`)
    }
  }

  return tags
}

export const sanitizeHelpLink = href => {
  const normalized = String(href || '').trim()
  return SAFE_LINK_PATTERN.test(normalized) ? normalized : null
}

export const parseHelpInline = source => {
  const text = String(source || '')
  const tokens = []
  const pattern = /(\*\*([^*]+)\*\*|\[([^\]]+)\]\(([^)]+)\))/g
  let cursor = 0
  let match

  while ((match = pattern.exec(text))) {
    if (match.index > cursor) {
      tokens.push({ type: 'text', text: text.slice(cursor, match.index) })
    }
    if (match[2]) {
      tokens.push({ type: 'strong', text: match[2] })
    } else {
      const href = sanitizeHelpLink(match[4])
      tokens.push(href
        ? { type: 'link', text: match[3], href }
        : { type: 'text', text: match[3] })
    }
    cursor = pattern.lastIndex
  }

  if (cursor < text.length) {
    tokens.push({ type: 'text', text: text.slice(cursor) })
  }
  return tokens
}

export const parseHelpMarkdown = source => {
  const lines = String(source || '').split(/\r?\n/)
  const blocks = []
  let paragraph = []
  let list = null

  const flushParagraph = () => {
    if (!paragraph.length) return
    const text = paragraph.join(' ').trim()
    if (text) blocks.push({ type: 'paragraph', inline: parseHelpInline(text) })
    paragraph = []
  }
  const flushList = () => {
    if (!list) return
    blocks.push(list)
    list = null
  }

  lines.forEach(line => {
    const heading = line.match(/^(#{1,3})\s+(.+)$/)
    const listItem = line.match(/^\s*([-*]|\d+\.)\s+(.+)$/)

    if (heading) {
      flushParagraph()
      flushList()
      blocks.push({
        type: 'heading',
        level: heading[1].length,
        inline: parseHelpInline(heading[2].trim())
      })
      return
    }
    if (listItem) {
      flushParagraph()
      const ordered = /\d+\./.test(listItem[1])
      if (!list || list.ordered !== ordered) {
        flushList()
        list = { type: 'list', ordered, items: [] }
      }
      list.items.push(parseHelpInline(listItem[2].trim()))
      return
    }
    if (!line.trim()) {
      flushParagraph()
      flushList()
      return
    }
    flushList()
    paragraph.push(line.trim())
  })

  flushParagraph()
  flushList()
  return blocks
}

const inlineToText = inline => inline.map(token => token.text).join('')

export const getHelpReadableSections = markdown => (
  parseHelpMarkdown(markdown).flatMap(block => {
    if (block.type === 'list') return block.items.map(inlineToText)
    return [inlineToText(block.inline)]
  }).filter(Boolean)
)

export const normalizeHelpText = value => String(value || '')
  .toLocaleLowerCase('pl-PL')
  .replace(/[łŁ]/g, 'l')
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/\s+/g, ' ')
  .trim()

const normalizeWithMap = value => {
  let normalized = ''
  const map = []
  let codeUnitIndex = 0
  ;[...String(value || '')].forEach(character => {
    const part = character
      .toLocaleLowerCase('pl-PL')
      .replace(/[łŁ]/g, 'l')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\s/g, ' ')
    for (const normalizedCharacter of part) {
      if (
        normalizedCharacter === ' ' &&
        (!normalized.length || normalized.endsWith(' '))
      ) continue
      normalized += normalizedCharacter
      map.push(codeUnitIndex)
    }
    codeUnitIndex += character.length
  })
  if (normalized.endsWith(' ')) {
    normalized = normalized.slice(0, -1)
    map.pop()
  }
  return { normalized, map }
}

export const highlightHelpText = (text, query) => {
  const source = String(text || '')
  const normalizedQuery = normalizeHelpText(query)
  if (!normalizedQuery) return [{ text: source, highlighted: false }]

  const { normalized, map } = normalizeWithMap(source)
  const ranges = []
  let cursor = 0
  while (cursor < normalized.length) {
    const found = normalized.indexOf(normalizedQuery, cursor)
    if (found < 0) break
    const start = map[found]
    const end = (map[found + normalizedQuery.length - 1] ?? start) + 1
    ranges.push([start, end])
    cursor = found + Math.max(normalizedQuery.length, 1)
  }
  if (!ranges.length) return [{ text: source, highlighted: false }]

  const segments = []
  let sourceCursor = 0
  ranges.forEach(([start, end]) => {
    if (start > sourceCursor) {
      segments.push({ text: source.slice(sourceCursor, start), highlighted: false })
    }
    segments.push({ text: source.slice(start, end), highlighted: true })
    sourceCursor = end
  })
  if (sourceCursor < source.length) {
    segments.push({ text: source.slice(sourceCursor), highlighted: false })
  }
  return segments
}

const makeSnippet = (text, query, maxLength = 170) => {
  const source = String(text || '').trim()
  if (source.length <= maxLength) return source
  const normalized = normalizeWithMap(source)
  const found = normalized.normalized.indexOf(normalizeHelpText(query))
  const originalIndex = found >= 0 ? normalized.map[found] : 0
  const start = Math.max(0, originalIndex - Math.floor(maxLength * 0.35))
  const end = Math.min(source.length, start + maxLength)
  return `${start > 0 ? '…' : ''}${source.slice(start, end).trim()}${end < source.length ? '…' : ''}`
}

export const createHelpCatalog = modules => {
  const seenIds = new Set()
  const topics = Object.entries(modules || {}).map(([fileName, source]) => {
    const { metadata, body } = parseFrontMatter(source, fileName)
    if (!HELP_ID_PATTERN.test(metadata.id)) {
      throw new Error(`[pomoc] ${fileName}: nieprawidłowe id „${metadata.id}”.`)
    }
    if (seenIds.has(metadata.id)) {
      throw new Error(`[pomoc] ${fileName}: powielone id „${metadata.id}”.`)
    }
    if (!HELP_CATEGORIES.includes(metadata.category)) {
      throw new Error(`[pomoc] ${fileName}: nieznana kategoria „${metadata.category}”.`)
    }
    const order = Number(metadata.order)
    if (!Number.isFinite(order)) {
      throw new Error(`[pomoc] ${fileName}: „order” musi być liczbą.`)
    }
    const access = parseAccess(metadata.access, fileName)
    seenIds.add(metadata.id)
    const sections = getHelpReadableSections(body)
    return {
      id: metadata.id,
      title: metadata.title,
      category: metadata.category,
      order,
      access,
      body,
      blocks: parseHelpMarkdown(body),
      sections,
      searchableTitle: normalizeHelpText(metadata.title),
      searchableContent: normalizeHelpText(sections.join(' ')),
      sourceFile: fileName
    }
  })

  return topics.sort((left, right) => (
    HELP_CATEGORIES.indexOf(left.category) - HELP_CATEGORIES.indexOf(right.category) ||
    left.order - right.order ||
    left.title.localeCompare(right.title, 'pl')
  ))
}

export const canAccessHelpTopic = (topic, context) => {
  if (!topic || context?.principal === ACCESS_PRINCIPALS.NONE) return false
  if (context?.principal === ACCESS_PRINCIPALS.OWNER) return true
  if (topic.access.includes('owner')) return false
  if (topic.access.includes('authenticated')) return true
  return accessContextHasAnyPermission(context, topic.access)
}

export const filterHelpTopics = (topics, context) => (
  (topics || []).filter(topic => canAccessHelpTopic(topic, context))
)

export const resolveHelpArticleAccess = ({ topic, context } = {}) => {
  if (!topic) return 'not-found'
  return canAccessHelpTopic(topic, context) ? 'allowed' : 'denied'
}

export const groupHelpTopics = topics => HELP_CATEGORIES
  .map(category => ({
    category,
    topics: (topics || []).filter(topic => topic.category === category)
  }))
  .filter(group => group.topics.length)

export const searchHelpTopics = (topics, query, { maxSnippets = 3 } = {}) => {
  const normalizedQuery = normalizeHelpText(query)
  if (!normalizedQuery) {
    return (topics || []).map(topic => ({ topic, snippets: [], titleMatch: false }))
  }

  return (topics || []).flatMap(topic => {
    const titleMatch = topic.searchableTitle.includes(normalizedQuery)
    const matchingSections = topic.sections.filter(section => (
      normalizeHelpText(section).includes(normalizedQuery)
    ))
    if (!titleMatch && !matchingSections.length) return []
    const snippetSources = matchingSections.length
      ? matchingSections
      : topic.sections.slice(0, 1)
    return [{
      topic,
      titleMatch,
      snippets: snippetSources
        .slice(0, Math.max(2, Math.min(3, maxSnippets)))
        .map(section => makeSnippet(section, query))
    }]
  }).sort((left, right) => (
    Number(right.titleMatch) - Number(left.titleMatch) ||
    left.topic.order - right.topic.order ||
    left.topic.title.localeCompare(right.topic.title, 'pl')
  ))
}
