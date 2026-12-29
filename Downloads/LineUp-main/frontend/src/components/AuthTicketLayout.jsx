import { Link } from 'react-router-dom'
import '../styles/auth.css'

/**
 * Shared full-page single-column shell for auth pages:
 * teal header band across the top overlapping the centered ticket card.
 */
export default function AuthTicketLayout({
  statusLabel,
  title,
  subtitle,
  ticketAriaLabel,
  ticketTop,
  wideDesktop = false,
  children,
}) {
  return (
    <main className={`auth-page${wideDesktop ? ' is-wide' : ''}`}>
      <header className="auth-header">
        <div className="auth-header-inner">
          <div className="auth-brand-row">
            <Link to="/" className="auth-brand">
              LineUp
            </Link>
            <span className="auth-status-pill">
              <span className="auth-status-dot" aria-hidden="true" />
              <span>{statusLabel}</span>
            </span>
          </div>

          <h1 className="auth-title">{title}</h1>
          <p className="auth-subtitle">{subtitle}</p>
        </div>
      </header>

      <div className="auth-content">
        <div className="auth-content-inner">
          <section aria-label={ticketAriaLabel} className="auth-ticket">
            <div className="auth-ticket-top">{ticketTop}</div>

            <div className="auth-tear-line" aria-hidden="true">
              <span className="auth-tear-notch auth-tear-notch-left" />
              <div className="auth-tear-dashes" />
              <span className="auth-tear-notch auth-tear-notch-right" />
            </div>

            <div className="auth-ticket-body">{children}</div>
          </section>
        </div>
      </div>
    </main>
  )
}
