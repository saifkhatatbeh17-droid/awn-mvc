SET XACT_ABORT ON;
SET NOCOUNT ON;

-- The existing completed_with_errors state contains 21 characters. Keep the
-- established state and all existing records; widen its storage without
-- rewriting any previously recorded migration.
ALTER TABLE operations.ImportJob ALTER COLUMN Status varchar(32) NOT NULL;
