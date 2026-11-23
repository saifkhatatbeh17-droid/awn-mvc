SET XACT_ABORT ON;
BEGIN TRANSACTION;
-- Each school decides its own sibling discount. The system only suggests discounts;
-- every suggestion becomes a normal finance discount request that needs independent approval.
CREATE TABLE finance.SiblingDiscountPolicy(
 SchoolId uniqueidentifier NOT NULL CONSTRAINT PK_SiblingDiscountPolicy PRIMARY KEY CONSTRAINT FK_SiblingDiscountPolicy_School REFERENCES core.School(SchoolId),
 IsEnabled bit NOT NULL CONSTRAINT DF_SiblingDiscountPolicy_Enabled DEFAULT 0,
 DiscountPercent decimal(5,2) NOT NULL,
 StartsFromChild tinyint NOT NULL,
 SiblingOrder varchar(20) NOT NULL,
 UpdatedByUserId uniqueidentifier NOT NULL CONSTRAINT FK_SiblingDiscountPolicy_User REFERENCES security.UserAccount(UserId),
 UpdatedAtUtc datetime2(3) NOT NULL CONSTRAINT DF_SiblingDiscountPolicy_Updated DEFAULT SYSUTCDATETIME(),
 RowVersion rowversion NOT NULL,
 CONSTRAINT CK_SiblingDiscountPolicy_Percent CHECK(DiscountPercent>0 AND DiscountPercent<=100),
 CONSTRAINT CK_SiblingDiscountPolicy_Child CHECK(StartsFromChild BETWEEN 2 AND 10),
 CONSTRAINT CK_SiblingDiscountPolicy_Order CHECK(SiblingOrder IN('birth_date','registration'))
);
CREATE TABLE finance.SiblingDiscountFeeItem(
 SchoolId uniqueidentifier NOT NULL,
 FeeItemId uniqueidentifier NOT NULL,
 CONSTRAINT PK_SiblingDiscountFeeItem PRIMARY KEY(SchoolId,FeeItemId),
 CONSTRAINT FK_SiblingDiscountFeeItem_Policy FOREIGN KEY(SchoolId) REFERENCES finance.SiblingDiscountPolicy(SchoolId),
 CONSTRAINT FK_SiblingDiscountFeeItem_Item FOREIGN KEY(SchoolId,FeeItemId) REFERENCES finance.FeeItem(SchoolId,FeeItemId)
);
GRANT SELECT,INSERT,UPDATE ON finance.SiblingDiscountPolicy TO awn_backend;
GRANT SELECT,INSERT,DELETE ON finance.SiblingDiscountFeeItem TO awn_backend;
COMMIT;
