CREATE TABLE IF NOT EXISTS public.notification_deliveries (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    appointment_id UUID NOT NULL REFERENCES public.appointments(id) ON DELETE CASCADE,
    event_type     VARCHAR(30) NOT NULL CHECK (event_type IN (
                       'booking_confirmed', 'reminder_30m', 'reminder_15m'
                   )),
    channel        VARCHAR(10) NOT NULL CHECK (channel IN ('email', 'sms')),
    recipient      VARCHAR(255) NOT NULL,
    scheduled_for  TIMESTAMPTZ NOT NULL,
    token_code     VARCHAR(20),
    clinic_name    VARCHAR(150),
    slot_date      DATE NOT NULL,
    start_time     TIME NOT NULL,
    status         VARCHAR(15) NOT NULL DEFAULT 'queued'
                   CHECK (status IN ('queued', 'sending', 'sent', 'mocked', 'failed')),
    attempts       SMALLINT NOT NULL DEFAULT 0,
    last_error     TEXT,
    sent_at        TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (appointment_id, event_type, channel)
);

CREATE INDEX IF NOT EXISTS idx_notification_deliveries_due
    ON public.notification_deliveries (scheduled_for)
    WHERE status = 'queued';
