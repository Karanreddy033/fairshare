ALTER TABLE groups
  ADD COLUMN currency text NOT NULL DEFAULT 'USD',
  -- Every change to a group locks its row and bumps this number.
  ADD COLUMN revision integer NOT NULL DEFAULT 0;

-- People who leave keep their row, because past expenses refer to it.
ALTER TABLE group_members ADD COLUMN left_at timestamptz;

ALTER TABLE expenses
  ADD COLUMN created_by integer REFERENCES users,
  ADD COLUMN spent_on date NOT NULL DEFAULT CURRENT_DATE,
  ADD COLUMN split text NOT NULL DEFAULT 'even' CHECK (split IN ('even', 'shares', 'exact')),
  -- Chosen by the client, so retrying after a lost response cannot add an expense twice.
  ADD COLUMN request_id text,
  ADD UNIQUE (group_id, request_id);
UPDATE expenses SET spent_on = created_at::date;

ALTER TABLE expense_shares ADD COLUMN weight integer NOT NULL DEFAULT 1 CHECK (weight > 0);

ALTER TABLE payments
  ADD COLUMN created_by integer REFERENCES users,
  ADD COLUMN paid_on date NOT NULL DEFAULT CURRENT_DATE;
UPDATE payments SET paid_on = created_at::date;

-- Balances are always derived from the ledger and never stored.
CREATE VIEW balances AS
  SELECT group_id, user_id, sum(cents) AS cents
  FROM (
    SELECT group_id, paid_by AS user_id, amount_cents AS cents FROM expenses
    UNION ALL SELECT group_id, user_id, -share_cents FROM expense_shares
    UNION ALL SELECT group_id, from_user, amount_cents FROM payments
    UNION ALL SELECT group_id, to_user, -amount_cents FROM payments
  ) entries
  GROUP BY group_id, user_id;

-- Shares must add up to their expense. Checked at commit, once every row is written.
CREATE FUNCTION check_expense_shares() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target integer;
BEGIN
  IF TG_TABLE_NAME = 'expenses' THEN target := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN target := OLD.expense_id;
  ELSE target := NEW.expense_id;
  END IF;
  IF EXISTS (
    SELECT FROM expenses e WHERE e.id = target AND e.amount_cents <>
      (SELECT coalesce(sum(share_cents), 0) FROM expense_shares WHERE expense_id = target)
  ) THEN
    RAISE EXCEPTION 'Shares of expense % do not add up to its amount', target USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER expenses_total AFTER INSERT OR UPDATE ON expenses
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_expense_shares();
CREATE CONSTRAINT TRIGGER expense_shares_total AFTER INSERT OR UPDATE OR DELETE ON expense_shares
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_expense_shares();

CREATE INDEX sessions_user ON sessions (user_id);
