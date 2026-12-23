import QRCode from 'qrcode'
import { useEffect, useState } from 'react'

/**
 * Printable clinic check-in QR poster panel.
 * Encodes strictly the generic /check-in URL — NEVER includes any patient data.
 *
 * TODO: needs backend — a static QR code pointing to /check-in cannot prove the patient
 * is physically at the clinic. Staff-confirmed check-in is the reliable one.
 */
export default function ClinicQrPanel({ clinicName = 'LineUp Clinic', onClose }) {
  const checkInUrl = `${window.location.origin}/check-in`
  const [qrDataUrl, setQrDataUrl] = useState('')
  const [qrError, setQrError] = useState('')

  useEffect(() => {
    let cancelled = false
    QRCode.toDataURL(checkInUrl, {
      width: 280,
      margin: 2,
      errorCorrectionLevel: 'M',
    })
      .then((url) => {
        if (!cancelled) setQrDataUrl(url)
      })
      .catch(() => {
        if (!cancelled) setQrError('Could not generate QR code.')
      })

    return () => {
      cancelled = true
    }
  }, [checkInUrl])

  return (
    <div
      className="clinic-qr-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Printable check-in QR code"
    >
      <div className="clinic-qr-panel">
        <div className="clinic-qr-print-area">
          <p className="clinic-qr-brand">LineUp</p>
          <h2 className="clinic-qr-title">{clinicName}</h2>
          <p className="clinic-qr-subtitle">
            Scan to check in when you arrive at the clinic
          </p>

          {qrError ? (
            <p className="clinic-field-error" role="alert">
              {qrError}
            </p>
          ) : qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt={`QR code linking to ${checkInUrl}`}
              className="clinic-qr-image"
            />
          ) : (
            <p className="clinic-empty-text" role="status">
              Generating QR code...
            </p>
          )}

          <p className="clinic-qr-url">{checkInUrl}</p>
        </div>

        <div className="clinic-qr-actions clinic-no-print">
          <button
            type="button"
            className="clinic-btn-primary"
            onClick={() => window.print()}
            disabled={!qrDataUrl}
          >
            Print
          </button>
          <button
            type="button"
            className="clinic-btn-outline"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  )
}
