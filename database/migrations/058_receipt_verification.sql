SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Encrypted copy of the receipt verification token so an authorised reprint shows the same QR code.
-- Receipts issued before this migration have no recoverable token and are reported as not verifiable.
ALTER TABLE finance.Receipt ADD EncryptedToken nvarchar(2000) NULL;
COMMIT;
