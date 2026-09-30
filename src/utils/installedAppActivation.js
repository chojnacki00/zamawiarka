const ACTIVATION_PATH = '/aktywacja'

const normalizeOrigin = value => {
  try {
    return new URL(String(value || '').trim()).origin
  } catch {
    return ''
  }
}

export const isStandaloneWebApp = ({
  matchMedia = globalThis.matchMedia,
  navigatorObject = globalThis.navigator
} = {}) => (
  navigatorObject?.standalone === true ||
  matchMedia?.('(display-mode: standalone)')?.matches === true
)

export const parseActivationInvitationLink = ({
  value,
  currentOrigin = globalThis.location?.origin
} = {}) => {
  const input = String(value || '').trim()
  if (!input) {
    throw new Error('Wklej pełny link zaproszenia otrzymany od managera.')
  }

  let url
  try {
    url = new URL(input)
  } catch {
    throw new Error('Link zaproszenia jest nieprawidłowy.')
  }

  const expectedOrigin = normalizeOrigin(currentOrigin)
  if (
    !expectedOrigin ||
    url.origin !== expectedOrigin ||
    url.username ||
    url.password
  ) {
    throw new Error('Link zaproszenia musi prowadzić do tej samej aplikacji.')
  }

  if (url.pathname !== ACTIVATION_PATH) {
    throw new Error('To nie jest link aktywacyjny GastroManagera.')
  }

  const token = String(url.searchParams.get('t') || '').trim()
  if (!token) {
    throw new Error('Link zaproszenia nie zawiera tokenu aktywacji.')
  }

  return Object.freeze({
    path: ACTIVATION_PATH,
    query: Object.freeze({ t: token })
  })
}
