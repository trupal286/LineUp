import { Link } from 'react-router-dom'
import '../styles/auth.css'

const DESKTOP_BENEFITS = [
  'Live queue tracking wherever you are',
  'Timely alerts before your turn arrives',
  'Digital prescriptions saved after your visit',
]

/**
 * Shared responsive shell for auth pages:
 * - Phone / < lg: teal header band overlapping the ticket card.
 * - Laptop / >= lg: full-screen split layout with teal brand panel + centered form.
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
    <main className="auth-page">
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

          <div className="auth-mobile-intro">
            <h1 className="auth-title">{title}</h1>
            <p className="auth-subtitle">{subtitle}</p>
          </div>

          <div className="auth-desktop-brand">
            <h1 className="auth-tagline">
              Skip the waiting room. Wait wherever you are.
            </h1>
            <ul className="auth-benefits">
              {DESKTOP_BENEFITS.map((benefit) => (
                <li key={benefit} className="auth-benefit-item">
                  <span className="auth-benefit-dot" aria-hidden="true" />
                  <span>{benefit}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </header>

      <div className="auth-content">
        <div className={`auth-content-inner${wideDesktop ? ' is-wide' : ''}`}>
          <div className="auth-desktop-intro">
            <h2 className="auth-desktop-title">{title}</h2>
            <p className="auth-desktop-subtitle">{subtitle}</p>
          </div>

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
