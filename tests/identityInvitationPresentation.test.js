import assert from 'node:assert/strict'
import { test } from 'node:test'
import { buildActivationUrl } from '../src/config/publicAppUrl.js'
import {
  buildIdentityInvitationPresentation,
  INVITATION_QR_OPTIONS
} from '../src/utils/identityInvitationPresentation.js'

test('link tekstowy i kod QR zawierają dokładnie to samo zaproszenie', async () => {
  const token = 'testowy-token-bez-danych-konta'
  let qrPayload = null
  let qrOptions = null

  const presentation = await buildIdentityInvitationPresentation({
    invitation: {
      id: 'invitation-id',
      token,
      expiresAt: '2026-10-01T10:00:00.000Z'
    },
    buildLink: ({ token: invitationToken }) => buildActivationUrl({
      token: invitationToken,
      configuredUrl: 'https://192.168.1.123:5173'
    }),
    encodeQr: async (value, options) => {
      qrPayload = value
      qrOptions = options
      return 'data:image/png;base64,qr-test'
    }
  })

  assert.equal(presentation.link, qrPayload)
  assert.equal(presentation.qrDataUrl, 'data:image/png;base64,qr-test')
  assert.equal(new URL(qrPayload).origin, 'https://192.168.1.123:5173')
  assert.equal(new URL(qrPayload).pathname, '/aktywacja')
  assert.equal(new URL(qrPayload).searchParams.get('t'), token)
  assert.deepEqual(qrOptions, INVITATION_QR_OPTIONS)
  assert.equal(qrOptions.margin, 4)
})

test('rzeczywisty generator tworzy obraz PNG pełnego linku zaproszenia', async () => {
  const presentation = await buildIdentityInvitationPresentation({
    invitation: { token: 'syntetyczna-wartosc-testowa' },
    buildLink: ({ token }) => buildActivationUrl({
      token,
      configuredUrl: 'https://192.168.1.123:5173',
      currentOrigin: 'https://localhost:5173'
    })
  })

  assert.match(presentation.qrDataUrl, /^data:image\/png;base64,/)
  assert.equal(
    presentation.link,
    'https://192.168.1.123:5173/aktywacja?t=syntetyczna-wartosc-testowa'
  )
})

test('publiczna witryna Hostingu tworzy link zaproszenia bez starego adresu', () => {
  const link = buildActivationUrl({
    token: 'syntetyczny-token',
    configuredUrl: 'https://gastromanager-app.web.app',
    currentOrigin: 'https://gasteomanager---test.web.app'
  })

  assert.equal(
    link,
    'https://gastromanager-app.web.app/aktywacja?t=syntetyczny-token'
  )
  assert.doesNotMatch(link, /gastromanager-ddcc9|gasteomanager---test/)
})
