-- REVIEW ONLY. Never run in primary application schema or its restored copy.
-- Provision a distinct separately recoverable private MySQL instance and
-- insert an independently generated UUID v4 as storeId and keyCheck via migration account.
-- keyCheck = suppressionKeyCheck(storeId, 32-byte independently retained key).
-- Do not modify the identity/keyCheck to accommodate a wrong key; recover the
-- original key, or qualify a reviewed monotonic migration under a global deny.
CREATE TABLE consentSuppressionIdentity (
  singleton TINYINT PRIMARY KEY CHECK(singleton=1),
  storeId CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  keyCheck CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL
);
CREATE TABLE consentCoreSuppression (
  subjectDigest CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  recordedAt TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6)
);
-- Runtime grants: SELECT on both tables; INSERT(subjectDigest) on the
-- suppression table only. No UPDATE, DELETE, DDL, grant, admin or archive access.
-- Retain HMAC key in separate secret manager and preserve it through app
-- recovery. Validate store identity and monotonic backup/replay before cutover.
