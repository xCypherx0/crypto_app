CREATE TABLE IF NOT EXISTS observations (
    day date PRIMARY KEY,
    btc double precision CHECK (btc > 0),
    dxy double precision, dgs2 double precision, nfci double precision,
    baa10y double precision, vix double precision, move double precision,
    ovx double precision, audjpy double precision, hyg double precision,
    gli double precision, dg double precision, cb double precision,
    psl double precision, xb double precision, spr double precision,
    phase smallint CHECK (phase BETWEEN 1 AND 4)
);

CREATE TABLE IF NOT EXISTS reports (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    created_at timestamptz NOT NULL DEFAULT now(),
    question text NOT NULL,
    answer text NOT NULL,
    mode text NOT NULL CONSTRAINT reports_mode_check CHECK (mode IN ('local', 'openai', 'openrouter', 'glm')),
    as_of date REFERENCES observations(day)
);

CREATE TABLE IF NOT EXISTS sync_state (
    id integer PRIMARY KEY CHECK (id = 1),
    updated_at timestamptz NOT NULL DEFAULT now(),
    sources jsonb NOT NULL
);

ALTER TABLE reports ADD COLUMN IF NOT EXISTS thread_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE INDEX IF NOT EXISTS reports_thread_idx ON reports(thread_id, id);

ALTER TABLE reports DROP CONSTRAINT IF EXISTS reports_mode_check;
ALTER TABLE reports ADD CONSTRAINT reports_mode_check CHECK (mode IN ('local', 'openai', 'openrouter', 'glm'));
