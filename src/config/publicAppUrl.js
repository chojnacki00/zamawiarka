const trimTrailingSlash = value => String(value || '').trim().replace(/\/+$/, '')

const getConfiguredPublicAppUrl = () => {
  const localHttpsUrl = typeof __GASTROMANAGER_TEST_PUBLIC_APP_URL__ === 'string'
    ? __GASTROMANAGER_TEST_PUBLIC_APP_URL__
    : ''
  return localHttpsUrl || import.meta.env?.VITE_PUBLIC_APP_URL
}

export const resolvePublicAppBaseUrl = ({
  configuredUrl = getConfiguredPublicAppUrl(),
  currentOrigin = globalThis.location?.origin
} = {}) => {
  const configured = trimTrailingSlash(configuredUrl)
  if (configured) return configured

  const origin = trimTrailingSlash(currentOrigin)
  if (!origin) {
    throw new Error('Nie udało się ustalić adresu aplikacji GastroManager.')
  }

  return origin
}

export const buildActivationUrl = ({ token, ...options } = {}) => {
  const normalizedToken = String(token || '').trim()
  if (!normalizedToken) throw new Error('Brak tokenu zaproszenia.')

  const url = new URL('/aktywacja', `${resolvePublicAppBaseUrl(options)}/`)
  url.searchParams.set('t', normalizedToken)
  return url.toString()
}

export const buildAccountReturnUrl = options => {
  const url = new URL('/konto', `${resolvePublicAppBaseUrl(options)}/`)
  return url.toString()
}

export const buildLoginUrl = options => {
  const url = new URL('/login', `${resolvePublicAppBaseUrl(options)}/`)
  return url.toString()
}

export const buildRestaurantOwnerActivationUrl = ({ token, ...options } = {}) => {
  const normalizedToken = String(token || '').trim()
  if (!normalizedToken) throw new Error('Brak tokenu zaproszenia właściciela.')

  const url = new URL(
    '/aktywacja-wlasciciela',
    `${resolvePublicAppBaseUrl(options)}/`
  )
  url.searchParams.set('t', normalizedToken)
  return url.toString()
}

export const buildWorkTimeQrTerminalUrl = options => {
  const url = new URL(
    '/terminal-qr',
    `${resolvePublicAppBaseUrl(options)}/`
  )
  return url.toString()
}
