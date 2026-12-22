import { buildWorkTimeQrTerminalUrl } from '../config/publicAppUrl.js'

export const resolveWorkTimeTerminalPageUrl = options => (
  buildWorkTimeQrTerminalUrl(options)
)

export const copyWorkTimeTerminalValue = async ({
  value,
  clipboard = globalThis.navigator?.clipboard
} = {}) => {
  const normalized = String(value || '').trim()
  if (!normalized) throw new Error('Brak treści do skopiowania.')
  if (typeof clipboard?.writeText !== 'function') {
    throw new Error('Schowek jest niedostępny. Zaznacz i skopiuj treść ręcznie.')
  }
  await clipboard.writeText(normalized)
  return true
}
