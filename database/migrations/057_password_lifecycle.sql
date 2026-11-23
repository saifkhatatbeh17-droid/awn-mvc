SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Each account gets its own temporary password and must replace it at first sign-in.
ALTER TABLE security.UserAccount ADD MustChangePassword bit NOT NULL CONSTRAINT DF_UserAccount_MustChangePassword DEFAULT 0;
ALTER TABLE security.UserAccount ADD PasswordChangedAtUtc datetime2(3) NULL;
-- Accounts that never signed in were created with the former shared initial password.
EXEC(N'UPDATE security.UserAccount SET MustChangePassword=1 WHERE LastSignInAtUtc IS NULL AND Status IN(''active'',''pending'');');
COMMIT;
