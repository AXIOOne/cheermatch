ALTER TABLE public.events ADD COLUMN event_type text NOT NULL DEFAULT 'cheer_capture_score';

UPDATE public.events
SET event_type = 'dance_capture_score'
WHERE discipline IN ('allstar_dance','nca_dance','uca_dance','usa_dance');