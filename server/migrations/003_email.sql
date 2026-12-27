ALTER TABLE users ADD COLUMN email_verified_at timestamptz;

-- Links sent by email. Like sessions, only a hash of each token is stored.
CREATE TABLE email_tokens (
  token_hash text PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users ON DELETE CASCADE,
  purpose    text NOT NULL CHECK (purpose IN ('confirm', 'reset')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at    timestamptz
);
CREATE INDEX email_tokens_user ON email_tokens (user_id, purpose, created_at);
