-- Letters to my future self. Subject and body are AES-GCM ciphertexts (see src/crypto.ts).
-- All timestamps are UTC ISO-8601 strings (e.g. 2027-05-24T07:30:00.000Z), which compare correctly as text.
CREATE TABLE letters (
  id              TEXT PRIMARY KEY,                 -- uuid
  subject_enc     TEXT NOT NULL,                    -- base64 ciphertext
  body_enc        TEXT NOT NULL,                    -- base64 ciphertext
  iv              TEXT NOT NULL,                    -- base64: 12-byte subject IV + 12-byte body IV, fresh on every write
  created_at      TEXT NOT NULL,                    -- when the letter was written
  updated_at      TEXT NOT NULL,                    -- last edit (also part of the mail idempotency key)
  deliver_at      TEXT NOT NULL,
  sealed          INTEGER NOT NULL DEFAULT 0 CHECK (sealed IN (0, 1)),
  status          TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'delivered', 'failed')),
  delivered_at    TEXT,
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_attempt_at TEXT,                             -- doubles as a lease so overlapping cron runs can't both send
  last_error      TEXT                              -- never contains letter content
);

CREATE INDEX idx_letters_status_deliver_at ON letters (status, deliver_at);
CREATE INDEX idx_letters_created_at ON letters (created_at);
