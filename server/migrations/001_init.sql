CREATE TABLE users (
  id            integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email         text NOT NULL UNIQUE,
  name          text NOT NULL,
  password_hash text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

-- Only a hash of each session token is stored, so a leaked table cannot be used to sign in.
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    integer NOT NULL REFERENCES users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);

CREATE TABLE groups (
  id          integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name        text NOT NULL,
  invite_code text NOT NULL UNIQUE,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE group_members (
  group_id integer NOT NULL REFERENCES groups ON DELETE CASCADE,
  user_id  integer NOT NULL REFERENCES users,
  PRIMARY KEY (group_id, user_id)
);
CREATE INDEX group_members_user ON group_members (user_id);

-- Money is always integer cents. Composite keys make the database itself
-- reject an expense, share or payment involving someone outside the group.
CREATE TABLE expenses (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id     integer NOT NULL,
  paid_by      integer NOT NULL,
  description  text NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, group_id),
  FOREIGN KEY (group_id, paid_by) REFERENCES group_members (group_id, user_id)
);
CREATE INDEX expenses_group ON expenses (group_id);

CREATE TABLE expense_shares (
  expense_id  integer NOT NULL,
  group_id    integer NOT NULL,
  user_id     integer NOT NULL,
  share_cents integer NOT NULL CHECK (share_cents >= 0),
  PRIMARY KEY (expense_id, user_id),
  FOREIGN KEY (expense_id, group_id) REFERENCES expenses (id, group_id) ON DELETE CASCADE,
  FOREIGN KEY (group_id, user_id) REFERENCES group_members (group_id, user_id)
);
CREATE INDEX expense_shares_group ON expense_shares (group_id);

CREATE TABLE payments (
  id           integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  group_id     integer NOT NULL,
  from_user    integer NOT NULL,
  to_user      integer NOT NULL,
  amount_cents integer NOT NULL CHECK (amount_cents > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (from_user <> to_user),
  FOREIGN KEY (group_id, from_user) REFERENCES group_members (group_id, user_id),
  FOREIGN KEY (group_id, to_user) REFERENCES group_members (group_id, user_id)
);
CREATE INDEX payments_group ON payments (group_id);
