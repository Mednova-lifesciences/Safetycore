-- Expand signal_status enum to include review lifecycle states
-- Date: 2026-08-13

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'signal_status') THEN
    RAISE NOTICE 'signal_status enum not found; skipping expansion';
  ELSE
    -- Add new labels if they don't exist yet
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'Prioritized' AND enumtypid = 'signal_status'::regtype) THEN
      ALTER TYPE public.signal_status ADD VALUE 'Prioritized';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'Under Assessment' AND enumtypid = 'signal_status'::regtype) THEN
      ALTER TYPE public.signal_status ADD VALUE 'Under Assessment';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'Action Required' AND enumtypid = 'signal_status'::regtype) THEN
      ALTER TYPE public.signal_status ADD VALUE 'Action Required';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM pg_enum WHERE enumlabel = 'Closed' AND enumtypid = 'signal_status'::regtype) THEN
      ALTER TYPE public.signal_status ADD VALUE 'Closed';
    END IF;
  END IF;
END$$;
