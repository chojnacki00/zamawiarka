import { isStandaloneWebApp } from './installedAppActivation.js'

export const isMobileActivationBrowser = ({
  navigatorObject = globalThis.navigator
} = {}) => {
  if (navigatorObject?.userAgentData?.mobile === true) return true

  const userAgent = String(navigatorObject?.userAgent || '')
  if (/Android|iPhone|iPad|iPod/i.test(userAgent)) return true

  return /Macintosh/i.test(userAgent) &&
    Number(navigatorObject?.maxTouchPoints || 0) > 1
}

export const shouldShowEmployeeActivationInstallGuide = ({
  matchMedia = globalThis.matchMedia,
  navigatorObject = globalThis.navigator
} = {}) => (
  !isStandaloneWebApp({ matchMedia, navigatorObject }) &&
  isMobileActivationBrowser({ navigatorObject })
)

export const copyEmployeeActivationInvitationLink = async ({
  value,
  clipboard = globalThis.navigator?.clipboard
} = {}) => {
  const link = String(value || '').trim()
  if (!link) {
    throw new Error('Brak linku zaproszenia do skopiowania.')
  }
  if (typeof clipboard?.writeText !== 'function') {
    throw new Error('Nie udało się otworzyć schowka. Skopiuj link z paska adresu.')
  }

  await clipboard.writeText(link)
  return true
}
