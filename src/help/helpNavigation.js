const listState = {
  query: '',
  scrollY: 0,
  shouldRestoreScroll: false
}

export const rememberHelpListState = ({ query = '', scrollY = 0 } = {}) => {
  listState.query = String(query || '')
  listState.scrollY = Math.max(0, Number(scrollY) || 0)
  listState.shouldRestoreScroll = true
}

export const readHelpListState = () => ({ ...listState })

export const consumeHelpScrollPosition = () => {
  if (!listState.shouldRestoreScroll) return null
  listState.shouldRestoreScroll = false
  return listState.scrollY
}

export const resetHelpListState = () => {
  listState.query = ''
  listState.scrollY = 0
  listState.shouldRestoreScroll = false
}
