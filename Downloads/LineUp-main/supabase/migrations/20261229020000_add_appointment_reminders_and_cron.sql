-- =====================================================================
-- Add reminder tracking flags to public.appointments and schedule
-- a pg_cron job (via pg_net) to trigger send-appointment-reminders
-- every minute.
-- =====================================================================

-- 1. Add reminder flags to public.appointments
ALTER TABLE public.appointments
    ADD COLUMN IF NOT EXISTS reminder_30m_sent BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS reminder_15m_sent BOOLEAN NOT NULL DEFAULT false;

-- 2. Partial indexes for fast reminder lookups
CREATE INDEX IF NOT EXISTS idx_appointments_reminder_30m_pending
    ON public.appointments (slot_id)
    WHERE status IN ('booked', 'checked_in') AND reminder_30m_sent = false;

CREATE INDEX IF NOT EXISTS idx_appointments_reminder_15m_pending
    ON public.appointments (slot_id)
    WHERE status IN ('booked', 'checked_in') AND reminder_15m_sent = false;

-- 3. Enable required extensions (pg_cron + pg_net)
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

-- 4. Schedule pg_cron job to invoke send-appointment-reminders every minute.
--    Uses Supabase Vault secrets 'project_url' and 'service_role_key' when present.
--    Create them in the SQL Editor or Dashboard -> Vault before activating:
--      SELECT vault.create_secret('https://cxbznaryogkohmdcskma.supabase.co', 'project_url');
--      SELECT vault.create_secret('<YOUR_SERVICE_ROLE_KEY>', 'service_role_key');
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'send-appointment-reminders-every-minute') THEN
        PERFORM cron.unschedule('send-appointment-reminders-every-minute');
    END IF;
END;
$$;

SELECT cron.schedule(
    'send-appointment-reminders-every-minute',
    '* * * * *',
    $$
    SELECT net.http_post(
        url := COALESCE(
            (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_url' LIMIT 1),
            'https://cxbznaryogkohmdcskma.supabase.co'
        ) || '/functions/v1/send-appointment-reminders',
        headers := jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || COALESCE(
                (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key' LIMIT 1),
                ''
            )
        ),
        body := jsonb_build_object('triggered_at', now())
    ) AS request_id;
    $$
);
