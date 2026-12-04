-- supabase/migrations/003_add_sentence_hearts.sql

-- How many hearts each sentence has received, so favorites can be found
-- (and later prioritized).
ALTER TABLE public.sentences
  ADD COLUMN IF NOT EXISTS hearts integer NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS sentences_hearts_idx ON public.sentences (hearts DESC);

-- Atomic increment: a single UPDATE, so simultaneous hearts on the same
-- sentence can't overwrite each other. Returns the new count, or no row
-- if the sentence doesn't exist.
CREATE OR REPLACE FUNCTION public.increment_sentence_hearts(sentence_id uuid)
RETURNS integer
LANGUAGE sql
AS $$
  UPDATE public.sentences SET hearts = hearts + 1 WHERE id = sentence_id RETURNING hearts;
$$;

-- Only the server (service role, via /api/rando/heart with its rate
-- limiting) may call it — not the public anon key used in browsers.
REVOKE EXECUTE ON FUNCTION public.increment_sentence_hearts(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_sentence_hearts(uuid) TO service_role;
