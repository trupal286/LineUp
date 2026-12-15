# LineUp

**Clinic Appointment & Queue Management System** — slot-wise appointment booking, real-time queue token tracking, and clinic operations schema.

> **Current Status:** The repository currently contains the React frontend UI (powered by mock data on the client side) and the PostgreSQL/Supabase database schema (`v2`). Backend API integration and live Supabase client wiring are not yet connected in `frontend/`.

---

## Tech Stack

- **Frontend:** React 19, React Router v7, Vite 7, Tailwind CSS v4
- **Database:** PostgreSQL / Supabase (`btree_gist` extension, PL/pgSQL triggers & slot generator)

---

## Repository Structure

```text
LineUp/
├── .gitignore
├── README.md
├── frontend/
│   ├── index.html                        # App shell ("LineUp — My Token")
│   ├── package.json                      # Frontend scripts & dependencies
│   ├── package-lock.json
│   ├── vite.config.js                    # Vite + React + Tailwind v4 config
│   └── src/
│       ├── main.jsx                      # React StrictMode + BrowserRouter entry
│       ├── App.jsx                       # Route definitions (/login, /signup, /my-token)
│       ├── index.css                     # Tailwind import & custom @theme color tokens
│       ├── styles/
│       │   └── auth.css                  # Responsive ticket-style auth layout styles
│       ├── components/
│       │   ├── AuthTicketLayout.jsx      # Shared responsive split/ticket shell for auth pages
│       │   └── AuthFormField.jsx         # Accessible input field with validation & password toggle
│       ├── pages/
│       │   ├── LoginPage.jsx             # Patient / Clinic role-toggle login form
│       │   ├── SignupPage.jsx            # Patient-only registration form with consent check
│       │   └── MyTokenPage.jsx           # Live queue ticket, progress dots & turn alert banner
│       ├── data/
│       │   └── mockTokenData.js          # Mock queue state used by MyTokenPage
│       └── utils/
│           └── authValidation.js         # Client-side validators for login & signup fields
└── supabase/
    └── migrations/
        └── schema.sql                    # PostgreSQL schema v2 (13 tables, indexes, triggers, functions)
```

---

## Frontend Overview

### Routes (`frontend/src/App.jsx`)

| Route | Component | Description |
| --- | --- | --- |
| `/` | Redirect | Redirects to `/login` |
| `/login` | `LoginPage` | Role toggle (`Patient` / `Clinic`), email-or-phone & password validation; navigates to `/my-token` on submit |
| `/signup` | `SignupPage` | Patient registration (`fullName`, `phone`, `email`, `password`, `consent`); navigates to `/my-token` on submit |
| `/my-token` | `MyTokenPage` | Displays token number, now serving, approx. wait time, visual queue progress track, and urgency alert (`<= 2` turns switches theme to warning amber) |
| `*` | Redirect | Fallback redirect to `/login` |

### Getting Started

All frontend commands should be run from the `frontend/` directory (or with `--prefix frontend` from the repo root):

```powershell
cd frontend
npm install
npm run dev
```

Available scripts in `frontend/package.json`:

- `npm run dev` — Start the Vite dev server (`vite --host`)
- `npm run build` — Build production bundle to `frontend/dist/`
- `npm run preview` — Preview the production build locally

---

## Database Structure (`supabase/migrations/schema.sql`)

The schema implements **slot-wise booking** (for example, `10:00–12:00` with a `max_patients` capacity of `8`) paired with **slot-wise queue tokens**. It defines **13 tables** across 12 functional sections, using `extensions.btree_gist` for schedule conflict prevention.

### Entity Overview

1. **Identity & Clinic Setup**
   - **`users`**: Core accounts (`patient`, `admin`, `receptionist`, `doctor`) with unique `phone` and `email`, `preferred_language` (`en`, `hi`, `gu`), and `updated_at` trigger.
   - **`clinics`**: Clinic profile, unique `qr_join_slug`, and operational rules (`default_consult_minutes`, `cancel_cutoff_minutes`, `no_show_grace_minutes`, `notify_when_patients_left`).
   - **`clinic_staff`**: Maps `users` to `clinics` with a `staff_role` (`admin`, `receptionist`, `doctor`).
   - **`patients`**: Patient records optionally linked to `users` (`ON DELETE SET NULL`) and `clinics`, storing demographics, `preferred_language`, and `messaging_consent`. Indexed on `phone`.

2. **Scheduling & Capacity**
   - **`slot_templates`**: Recurring weekly schedule templates (`day_of_week` `0–6`, `start_time`, `end_time`, `max_patients`, `slot_label`).
   - **`clinic_leaves`**: Full-day or partial-day clinic/staff leave exceptions.
   - **`slots`**: Concrete date-specific appointment windows generated from templates (or created ad hoc). Tracks `max_patients`, `overflow_count`, `booked_count` (`<= max_patients + overflow_count`), `last_token_number`, and `status` (`open`, `full`, `in_progress`, `closed`, `cancelled`). Uses a **GiST `EXCLUDE` constraint** (`tsrange`) to prevent overlapping active slots for the same clinic and staff member.

3. **Appointments & Queue Execution**
   - **`appointments`**: Patient bookings tied to a `slot_id` (`scheduled`, `same_day`, `walk_in`), supporting `has_infectious_symptoms` flagging, `rescheduled_from_id` chaining, and a partial unique index (`uq_patient_slot`) blocking duplicate active bookings per patient per slot.
   - **`queue_tokens`**: 1-to-1 with `appointments`, tracking `token_number` (unique per slot), `token_code`, `priority` (`normal`, `senior`, `emergency`) with a stored generated `priority_rank` (`2`, `1`, `0`), `lane` (`general`, `isolation`), `issued_via` (`online`, `qr_checkin`, `receptionist_walkin`), `status` (`booked`, `waiting`, `called`, `in_consultation`, `completed`, `skipped`, `no_show`, `cancelled`), and lifecycle timestamps (`issued_at`, `checked_in_at`, `called_at`, `consultation_started_at`, `consultation_ended_at`). Indexed via `idx_queue_next` on `(slot_id, priority_rank, checked_in_at) WHERE status = 'waiting'`.
   - **`queue_audit_log`**: Immutable audit trail of token actions (`old_value`, `new_value`, `performed_by`, `performed_at`).

4. **Follow-ups, Messaging & Payments**
   - **`follow_ups`**: Post-visit follow-up recommendations with `reminder_send_date <= recommended_date`, status tracking (`pending`, `reminded`, `booked`, `completed`, `cancelled`), and optional link to the resulting `booked_appointment_id`.
   - **`notifications`**: Outbound `sms` / `whatsapp` queue (`booking_confirmed`, `turn_approaching`, `token_called`, `follow_up_due`) with `template_id`, `template_vars` (`JSONB`), delivery status, and `provider_message_id`.
   - **`payments`**: Visit payments in `INR` (default) supporting `upi`, `cash`, and `card`, unique `upi_transaction_ref`, `gateway_payment_id`, and payment status (`pending`, `paid`, `failed`, `refunded`).

### Key Relationships

```text
clinics ──< clinic_staff >── users
   │             │
   │             ├──< slot_templates ──< slots
   │             └──< clinic_leaves
   │
   ├──< patients ──< appointments ── 1:1 ── queue_tokens ──< queue_audit_log
   │                     │                        │
   │                     ├──< follow_ups          │
   │                     ├──< payments            │
   │                     └──< notifications >─────┘
```

### Functions & Triggers

- **`public.set_updated_at()`**: Trigger function keeping `updated_at` current on `users` and `appointments`.
- **`public.generate_slots(p_from DATE, p_to DATE)`**: Generates `slots` across a date range from active `slot_templates`, automatically excluding dates/time windows blocked by `clinic_leaves` and skipping existing slots (`ON CONFLICT DO NOTHING`).
