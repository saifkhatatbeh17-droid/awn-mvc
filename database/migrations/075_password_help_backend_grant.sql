SET XACT_ABORT ON;
SET NOCOUNT ON;
-- Migration 073 added security.PasswordHelpRequest without granting it to the least-privilege backend role, so on an
-- install that connects as awn_backend both asking for password help and an IT password reset (which closes the
-- open request) failed with a database error. Found by the security audit of 2026-12-03.
GRANT INSERT,SELECT,UPDATE ON security.PasswordHelpRequest TO awn_backend;
GO
