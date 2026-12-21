-- 1. Allow multiple family-member patient profiles per user + clinical intake fields
ALTER TABLE public.patients
    DROP CONSTRAINT IF EXISTS patients_user_id_key;

ALTER TABLE public.patients
    ADD COLUMN IF NOT EXISTS conditions        TEXT[]      NOT NULL DEFAULT '{}',
    ADD COLUMN IF NOT EXISTS other_condition   TEXT        NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS allergies         TEXT        NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS current_medicines TEXT        NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS blood_group       VARCHAR(10) NOT NULL DEFAULT '';

-- 2. Clinic queue controls for ClinicDashboardPage
ALTER TABLE public.clinics
    ADD COLUMN IF NOT EXISTS online_booking_enabled BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS on_break               BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS break_message          TEXT    NOT NULL DEFAULT 'Back in 15 minutes.';

-- 3. Visit reason for walk-in / appointment display
ALTER TABLE public.appointments
    ADD COLUMN IF NOT EXISTS visit_reason VARCHAR(255);

-- 4. Covering foreign-key indexes
CREATE INDEX IF NOT EXISTS idx_patients_user_id               ON public.patients(user_id);
CREATE INDEX IF NOT EXISTS idx_patients_clinic_id             ON public.patients(clinic_id);
CREATE INDEX IF NOT EXISTS idx_clinic_staff_user_id           ON public.clinic_staff(user_id);
CREATE INDEX IF NOT EXISTS idx_slot_templates_clinic_id       ON public.slot_templates(clinic_id);
CREATE INDEX IF NOT EXISTS idx_slot_templates_staff_clinic    ON public.slot_templates(staff_id, clinic_id);
CREATE INDEX IF NOT EXISTS idx_clinic_leaves_clinic_id        ON public.clinic_leaves(clinic_id);
CREATE INDEX IF NOT EXISTS idx_clinic_leaves_staff_clinic     ON public.clinic_leaves(staff_id, clinic_id);
CREATE INDEX IF NOT EXISTS idx_slots_template_id              ON public.slots(template_id);
CREATE INDEX IF NOT EXISTS idx_slots_staff_clinic             ON public.slots(staff_id, clinic_id);
CREATE INDEX IF NOT EXISTS idx_appointments_clinic_id         ON public.appointments(clinic_id);
CREATE INDEX IF NOT EXISTS idx_appointments_slot_clinic       ON public.appointments(slot_id, clinic_id);
CREATE INDEX IF NOT EXISTS idx_appointments_rescheduled_from  ON public.appointments(rescheduled_from_id);
CREATE INDEX IF NOT EXISTS idx_appointments_booked_by         ON public.appointments(booked_by_user_id);
CREATE INDEX IF NOT EXISTS idx_queue_tokens_clinic_id         ON public.queue_tokens(clinic_id);
CREATE INDEX IF NOT EXISTS idx_queue_tokens_patient_id        ON public.queue_tokens(patient_id);
CREATE INDEX IF NOT EXISTS idx_queue_tokens_slot_clinic       ON public.queue_tokens(slot_id, clinic_id);
CREATE INDEX IF NOT EXISTS idx_queue_tokens_appt_slot         ON public.queue_tokens(appointment_id, slot_id);
CREATE INDEX IF NOT EXISTS idx_queue_audit_token_id           ON public.queue_audit_log(token_id);
CREATE INDEX IF NOT EXISTS idx_queue_audit_performed_by       ON public.queue_audit_log(performed_by);
CREATE INDEX IF NOT EXISTS idx_follow_ups_clinic_id           ON public.follow_ups(clinic_id);
CREATE INDEX IF NOT EXISTS idx_follow_ups_patient_id          ON public.follow_ups(patient_id);
CREATE INDEX IF NOT EXISTS idx_follow_ups_staff_id            ON public.follow_ups(staff_id);
CREATE INDEX IF NOT EXISTS idx_follow_ups_source_appt         ON public.follow_ups(source_appointment_id);
CREATE INDEX IF NOT EXISTS idx_follow_ups_booked_appt         ON public.follow_ups(booked_appointment_id);
CREATE INDEX IF NOT EXISTS idx_notifications_clinic_id        ON public.notifications(clinic_id);
CREATE INDEX IF NOT EXISTS idx_notifications_patient_id       ON public.notifications(patient_id);
CREATE INDEX IF NOT EXISTS idx_notifications_appointment_id   ON public.notifications(appointment_id);
CREATE INDEX IF NOT EXISTS idx_notifications_queue_token_id   ON public.notifications(queue_token_id);
CREATE INDEX IF NOT EXISTS idx_notifications_follow_up_id     ON public.notifications(follow_up_id);
CREATE INDEX IF NOT EXISTS idx_payments_clinic_id             ON public.payments(clinic_id);
CREATE INDEX IF NOT EXISTS idx_payments_appointment_id        ON public.payments(appointment_id);
CREATE INDEX IF NOT EXISTS idx_payments_patient_id            ON public.payments(patient_id);

-- 5. Seed default clinic + weekly slot templates + next 14 days of slots (idempotent)
INSERT INTO public.clinics (name, phone, address, qr_join_slug, default_consult_minutes)
SELECT 'LineUp Care Clinic', '+91 98200 11223', 'CG Road, Ahmedabad', 'lineup-care-clinic', 7
WHERE NOT EXISTS (SELECT 1 FROM public.clinics);

WITH target_clinic AS (
    SELECT id FROM public.clinics WHERE qr_join_slug = 'lineup-care-clinic' LIMIT 1
),
windows(start_time, end_time, max_patients, slot_label) AS (
    VALUES
        ('09:00:00'::time, '09:30:00'::time, 8, '09:00 AM'),
        ('10:30:00'::time, '11:00:00'::time, 8, '10:30 AM'),
        ('11:30:00'::time, '12:00:00'::time, 8, '11:30 AM'),
        ('14:00:00'::time, '14:30:00'::time, 8, '02:00 PM'),
        ('15:30:00'::time, '16:00:00'::time, 8, '03:30 PM'),
        ('17:00:00'::time, '17:30:00'::time, 8, '05:00 PM'),
        ('18:30:00'::time, '19:00:00'::time, 8, '06:30 PM')
),
days(day_of_week) AS (
    SELECT generate_series(0, 6)::smallint
)
INSERT INTO public.slot_templates (clinic_id, day_of_week, start_time, end_time, max_patients, slot_label)
SELECT tc.id, d.day_of_week, w.start_time, w.end_time, w.max_patients, w.slot_label
FROM target_clinic tc
CROSS JOIN days d
CROSS JOIN windows w
WHERE NOT EXISTS (
    SELECT 1 FROM public.slot_templates st
    WHERE st.clinic_id = tc.id
      AND st.day_of_week = d.day_of_week
      AND st.start_time = w.start_time
      AND st.end_time = w.end_time
);

SELECT public.generate_slots(CURRENT_DATE, (CURRENT_DATE + 14)::date);
