import { createHelpCatalog } from '../utils/helpSystem.js'

const topicModules = import.meta.glob('./topics/*.md', {
  eager: true,
  query: '?raw',
  import: 'default'
})

export const helpTopics = Object.freeze(createHelpCatalog(topicModules))

export const getHelpTopic = topicId => (
  helpTopics.find(topic => topic.id === String(topicId || '').trim()) || null
)
