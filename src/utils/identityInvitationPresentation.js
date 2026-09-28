import QRCode from 'qrcode'
import { buildActivationUrl } from '../config/publicAppUrl.js'

export const INVITATION_QR_OPTIONS = Object.freeze({
  errorCorrectionLevel: 'M',
  margin: 4,
  width: 256
})

export const buildIdentityInvitationPresentation = async ({
  invitation,
  buildLink = buildActivationUrl,
  encodeQr = QRCode.toDataURL
} = {}) => {
  const link = buildLink({ token: invitation?.token })
  const qrDataUrl = await encodeQr(link, { ...INVITATION_QR_OPTIONS })

  return {
    ...invitation,
    link,
    qrDataUrl
  }
}
