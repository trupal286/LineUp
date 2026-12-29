-- =====================================================================
-- Clinic Appointment & Queue Management System  |  PostgreSQL schema v2
-- Slot-wise booking (e.g. 10:00-12:00, max 8 patients) with slot-wise tokens.
-- =====================================================================

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at = pg_catalog.now();
    RETURN NEW;
END;
$$;

-- ---------- 1. USERS ----------
CREATE TABLE public.users (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone              VARCHAR(15)  NOT NULL UNIQUE,
    email              VARCHAR(255) UNIQUE,
    password_hash      TEXT,
    full_name          VARCHAR(120) NOT NULL,
    role               VARCHAR(20)  NOT NULL CHECK (role IN ('patient','admin','receptionist','doctor')),
    preferred_language VARCHAR(5)   NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en','hi','gu')),
    notify_by_email    BOOLEAN      NOT NULL DEFAULT TRUE,
    notify_by_sms      BOOLEAN      NOT NULL DEFAULT TRUE,
    is_active          BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
    updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE TRIGGER trg_users_updated
    BEFORE UPDATE ON public.users
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------- 2. CLINICS ----------
CREATE TABLE public.clinics (
    id                        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name                      VARCHAR(150) NOT NULL,
    phone                     VARCHAR(15)  NOT NULL,
    address                   TEXT         NOT NULL,
    qr_join_slug              VARCHAR(64)  NOT NULL UNIQUE,
    default_consult_minutes   INT          NOT NULL DEFAULT 15 CHECK (default_consult_minutes > 0),
    cancel_cutoff_minutes     INT          NOT NULL DEFAULT 30,
    no_show_grace_minutes     INT          NOT NULL DEFAULT 10,
    notify_when_patients_left INT          NOT NULL DEFAULT 3,
    is_active                 BOOLEAN      NOT NULL DEFAULT TRUE,
    created_at                TIMESTAMPTZ  NOT NULL DEFAULT now()
);

-- ---------- 3. CLINIC STAFF ----------
CREATE TABLE public.clinic_staff (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id   UUID NOT NULL REFERENCES public.clinics(id),
    user_id     UUID NOT NULL REFERENCES public.users(id),
    staff_role  VARCHAR(20) NOT NULL CHECK (staff_role IN ('admin','receptionist','doctor')),
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (clinic_id, user_id),
    UNIQUE (id, clinic_id)
);

-- ---------- 4. PATIENTS ----------
CREATE TABLE public.patients (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id            UUID UNIQUE REFERENCES public.users(id) ON DELETE SET NULL,
    clinic_id          UUID REFERENCES public.clinics(id),
    full_name          VARCHAR(120) NOT NULL,
    phone              VARCHAR(15)  NOT NULL,
    date_of_birth      DATE,
    gender             VARCHAR(15) CHECK (gender IN ('male','female','other')),
    preferred_language VARCHAR(5)  NOT NULL DEFAULT 'en' CHECK (preferred_language IN ('en','hi','gu')),
    messaging_consent  BOOLEAN     NOT NULL DEFAULT FALSE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_patients_phone ON public.patients(phone);

-- ---------- 5. SLOT TEMPLATES ----------
CREATE TABLE public.slot_templates (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id     UUID NOT NULL REFERENCES public.clinics(id),
    staff_id      UUID,
    day_of_week   SMALLINT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time    TIME NOT NULL,
    end_time      TIME NOT NULL,
    max_patients  INT  NOT NULL DEFAULT 8 CHECK (max_patients > 0),
    slot_label    VARCHAR(30),
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    CHECK (end_time > start_time),
    FOREIGN KEY (staff_id, clinic_id) REFERENCES public.clinic_staff(id, clinic_id)
);

-- ---------- 6. CLINIC LEAVES ----------
CREATE TABLE public.clinic_leaves (
    id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id    UUID NOT NULL REFERENCES public.clinics(id),
    staff_id     UUID,
    leave_date   DATE NOT NULL,
    is_full_day  BOOLEAN NOT NULL DEFAULT TRUE,
    start_time   TIME,
    end_time     TIME,
    reason       VARCHAR(255),
    CHECK (is_full_day OR (start_time IS NOT NULL AND end_time > start_time)),
    FOREIGN KEY (staff_id, clinic_id) REFERENCES public.clinic_staff(id, clinic_id)
);

-- ---------- 7. SLOTS ----------
CREATE TABLE public.slots (
    id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id          UUID NOT NULL REFERENCES public.clinics(id),
    template_id        UUID REFERENCES public.slot_templates(id) ON DELETE SET NULL,
    staff_id           UUID,
    slot_date          DATE NOT NULL,
    start_time         TIME NOT NULL,
    end_time           TIME NOT NULL,
    max_patients       INT  NOT NULL DEFAULT 8 CHECK (max_patients > 0),
    overflow_count     INT  NOT NULL DEFAULT 0 CHECK (overflow_count >= 0),
    booked_count       INT  NOT NULL DEFAULT 0 CHECK (booked_count >= 0),
    last_token_number  INT  NOT NULL DEFAULT 0,
    status             VARCHAR(20) NOT NULL DEFAULT 'open'
                       CHECK (status IN ('open','full','in_progress','closed','cancelled')),
    created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (end_time > start_time),
    CHECK (booked_count <= max_patients + overflow_count),
    UNIQUE (id, clinic_id),
    FOREIGN KEY (staff_id, clinic_id) REFERENCES public.clinic_staff(id, clinic_id),
    EXCLUDE USING gist (
        clinic_id WITH =,
        (COALESCE(staff_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
        tsrange(slot_date + start_time, slot_date + end_time) WITH &&
    ) WHERE (status <> 'cancelled')
);
CREATE INDEX idx_slots_date ON public.slots(clinic_id, slot_date);

-- ---------- 8. APPOINTMENTS ----------
CREATE TABLE public.appointments (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id                UUID NOT NULL REFERENCES public.clinics(id),
    slot_id                  UUID NOT NULL,
    patient_id               UUID NOT NULL REFERENCES public.patients(id),
    booking_type             VARCHAR(20) NOT NULL CHECK (booking_type IN ('scheduled','same_day','walk_in')),
    status                   VARCHAR(20) NOT NULL DEFAULT 'booked'
                             CHECK (status IN ('booked','checked_in','completed','cancelled','rescheduled','no_show')),
    has_infectious_symptoms  BOOLEAN NOT NULL DEFAULT FALSE,
    rescheduled_from_id      UUID REFERENCES public.appointments(id),
    cancellation_reason      TEXT,
    booked_by_user_id        UUID REFERENCES public.users(id),
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (id, slot_id),
    FOREIGN KEY (slot_id, clinic_id) REFERENCES public.slots(id, clinic_id)
);
CREATE UNIQUE INDEX uq_patient_slot ON public.appointments(slot_id, patient_id)
    WHERE status IN ('booked','checked_in','completed');
CREATE INDEX idx_appt_patient ON public.appointments(patient_id);
CREATE TRIGGER trg_appt_updated
    BEFORE UPDATE ON public.appointments
    FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ---------- 9. QUEUE TOKENS ----------
CREATE TABLE public.queue_tokens (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id                UUID NOT NULL REFERENCES public.clinics(id),
    slot_id                  UUID NOT NULL,
    patient_id               UUID NOT NULL REFERENCES public.patients(id),
    appointment_id           UUID NOT NULL UNIQUE,
    token_number             INT  NOT NULL CHECK (token_number >= 1),
    token_code               VARCHAR(20) NOT NULL,
    priority                 VARCHAR(20) NOT NULL DEFAULT 'normal' CHECK (priority IN ('normal','senior','emergency')),
    priority_rank            SMALLINT GENERATED ALWAYS AS (
                                 CASE priority WHEN 'emergency' THEN 0 WHEN 'senior' THEN 1 ELSE 2 END) STORED,
    lane                     VARCHAR(15) NOT NULL DEFAULT 'general' CHECK (lane IN ('general','isolation')),
    status                   VARCHAR(20) NOT NULL DEFAULT 'booked'
                             CHECK (status IN ('booked','waiting','called','in_consultation','completed','skipped','no_show','cancelled')),
    issued_via               VARCHAR(25) NOT NULL CHECK (issued_via IN ('online','qr_checkin','receptionist_walkin')),
    estimated_wait_minutes   INT,
    issued_at                TIMESTAMPTZ NOT NULL DEFAULT now(),
    checked_in_at            TIMESTAMPTZ,
    called_at                TIMESTAMPTZ,
    consultation_started_at  TIMESTAMPTZ,
    consultation_ended_at    TIMESTAMPTZ,
    UNIQUE (slot_id, token_number),
    FOREIGN KEY (slot_id, clinic_id)      REFERENCES public.slots(id, clinic_id),
    FOREIGN KEY (appointment_id, slot_id) REFERENCES public.appointments(id, slot_id)
);
CREATE INDEX idx_queue_next ON public.queue_tokens (slot_id, priority_rank, checked_in_at) WHERE status = 'waiting';

CREATE TABLE public.queue_audit_log (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    token_id      UUID NOT NULL REFERENCES public.queue_tokens(id),
    action        VARCHAR(40) NOT NULL,
    old_value     TEXT,
    new_value     TEXT,
    performed_by  UUID REFERENCES public.users(id),
    performed_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- 10. FOLLOW-UPS ----------
CREATE TABLE public.follow_ups (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id              UUID NOT NULL REFERENCES public.clinics(id),
    patient_id             UUID NOT NULL REFERENCES public.patients(id),
    staff_id               UUID REFERENCES public.clinic_staff(id),
    source_appointment_id  UUID NOT NULL REFERENCES public.appointments(id),
    recommended_date       DATE NOT NULL,
    reminder_send_date     DATE NOT NULL,
    notes                  VARCHAR(255),
    status                 VARCHAR(20) NOT NULL DEFAULT 'pending'
                           CHECK (status IN ('pending','reminded','booked','completed','cancelled')),
    booked_appointment_id  UUID REFERENCES public.appointments(id),
    created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (reminder_send_date <= recommended_date)
);
CREATE INDEX idx_followup_due ON public.follow_ups(reminder_send_date) WHERE status = 'pending';

-- ---------- 11. NOTIFICATIONS ----------
CREATE TABLE public.notifications (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id            UUID NOT NULL REFERENCES public.clinics(id),
    patient_id           UUID NOT NULL REFERENCES public.patients(id),
    appointment_id       UUID REFERENCES public.appointments(id),
    queue_token_id       UUID REFERENCES public.queue_tokens(id),
    follow_up_id         UUID REFERENCES public.follow_ups(id),
    event_type           VARCHAR(30) NOT NULL
                         CHECK (event_type IN ('booking_confirmed','turn_approaching','token_called','follow_up_due')),
    channel              VARCHAR(15) NOT NULL CHECK (channel IN ('sms','whatsapp')),
    recipient_phone      VARCHAR(15) NOT NULL,
    template_id          VARCHAR(100) NOT NULL,
    template_vars        JSONB,
    status               VARCHAR(20) NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','delivered','failed')),
    provider_message_id  VARCHAR(120),
    error_message        TEXT,
    scheduled_for        TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at              TIMESTAMPTZ
);
CREATE INDEX idx_notif_queued ON public.notifications(scheduled_for) WHERE status = 'queued';

CREATE TABLE public.notification_deliveries (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id UUID NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
    event_type     VARCHAR(30) NOT NULL CHECK (event_type IN ('booking_confirmed','reminder_30m','reminder_15m')),
    channel        VARCHAR(10) NOT NULL CHECK (channel IN ('email','sms')),
    recipient      VARCHAR(255) NOT NULL,
    scheduled_for  TIMESTAMPTZ NOT NULL,
    token_code     VARCHAR(20),
    clinic_name    VARCHAR(150),
    slot_date      DATE NOT NULL,
    start_time     TIME NOT NULL,
    status         VARCHAR(15) NOT NULL DEFAULT 'queued'
                   CHECK (status IN ('queued','sending','sent','mocked','failed')),
    attempts       SMALLINT NOT NULL DEFAULT 0,
    last_error     TEXT,
    sent_at        TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (appointment_id, event_type, channel)
);
CREATE INDEX idx_notification_deliveries_due
    ON public.notification_deliveries (scheduled_for) WHERE status = 'queued';

-- ---------- 12. PAYMENTS ----------
CREATE TABLE public.payments (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    clinic_id            UUID NOT NULL REFERENCES public.clinics(id),
    appointment_id       UUID NOT NULL REFERENCES public.appointments(id),
    patient_id           UUID NOT NULL REFERENCES public.patients(id),
    amount               NUMERIC(10,2) NOT NULL CHECK (amount >= 0),
    currency             VARCHAR(5) NOT NULL DEFAULT 'INR',
    payment_method       VARCHAR(20) NOT NULL CHECK (payment_method IN ('upi','cash','card')),
    upi_transaction_ref  VARCHAR(120) UNIQUE,
    gateway_payment_id   VARCHAR(120),
    status               VARCHAR(20) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid','failed','refunded')),
    paid_at              TIMESTAMPTZ,
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- generate_slots(from, to) ----------
CREATE OR REPLACE FUNCTION public.generate_slots(p_from DATE, p_to DATE)
RETURNS INT
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
    n INT;
BEGIN
    INSERT INTO public.slots (clinic_id, template_id, staff_id, slot_date, start_time, end_time, max_patients)
    SELECT t.clinic_id, t.id, t.staff_id, d::date, t.start_time, t.end_time, t.max_patients
    FROM public.slot_templates t
    JOIN pg_catalog.generate_series(p_from::timestamp, p_to::timestamp, interval '1 day') d
         ON EXTRACT(DOW FROM d)::smallint = t.day_of_week
    WHERE t.is_active
      AND NOT EXISTS (
          SELECT 1
          FROM public.clinic_leaves l
          WHERE l.clinic_id = t.clinic_id
            AND l.leave_date = d::date
            AND (l.staff_id IS NULL OR l.staff_id = t.staff_id)
            AND (l.is_full_day OR (l.start_time < t.end_time AND l.end_time > t.start_time))
      )
    ON CONFLICT DO NOTHING;
    GET DIAGNOSTICS n = ROW_COUNT;
    RETURN n;
END;
$$;
