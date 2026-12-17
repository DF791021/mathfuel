-- REVIEW ONLY / isolated CI fixture. Not a production migration.
-- No personal identifiers, child profile data, verification artifacts or raw receipts.
CREATE TABLE consentSubjects (
  childRef CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  guardianRef CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL
) ENGINE=InnoDB;
CREATE TABLE consentChallenges (
  challengeId CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  childRef CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  guardianRef CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  scope ENUM('core_learning','optional_third_party_disclosure') NOT NULL,
  noticeHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  createdAt BIGINT UNSIGNED NOT NULL,
  expiresAt BIGINT UNSIGNED NOT NULL,
  state ENUM('pending','used','cancelled') NOT NULL DEFAULT 'pending',
  KEY consentChallenges_subject_scope (childRef,scope,state),
  FOREIGN KEY (childRef) REFERENCES consentSubjects(childRef)
) ENGINE=InnoDB;
CREATE TABLE consentReceipts (
  receiptHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  challengeId CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  provider VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  method VARCHAR(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  verifiedAt BIGINT UNSIGNED NOT NULL,
  FOREIGN KEY (challengeId) REFERENCES consentChallenges(challengeId)
) ENGINE=InnoDB;
CREATE TABLE consentGrants (
  childRef CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  scope ENUM('core_learning','optional_third_party_disclosure') NOT NULL,
  guardianRef CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  noticeHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  receiptHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  verifiedAt BIGINT UNSIGNED NOT NULL,
  validUntil BIGINT UNSIGNED NOT NULL,
  withdrawnAt BIGINT UNSIGNED NULL,
  PRIMARY KEY (childRef,scope),
  FOREIGN KEY (childRef) REFERENCES consentSubjects(childRef),
  FOREIGN KEY (receiptHash) REFERENCES consentReceipts(receiptHash)
) ENGINE=InnoDB;

-- Authenticated account bindings; created only by the server. Opaque identity
-- references still require access controls and an approved retention policy.
CREATE TABLE consentGuardianAccounts (
  accountId INT PRIMARY KEY,
  guardianRef CHAR(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL UNIQUE,
  FOREIGN KEY (accountId) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
CREATE TABLE consentLearnerAccounts (
  childRef CHAR(36) CHARACTER SET ascii COLLATE ascii_bin PRIMARY KEY,
  learnerAccountId INT NOT NULL UNIQUE,
  FOREIGN KEY (childRef) REFERENCES consentSubjects(childRef),
  FOREIGN KEY (learnerAccountId) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB;
