const OWNERSHIP_COLLECTION = '_integration_test_ownership';
const TEST_DATABASE_PREFIX = 'finance_tracker_tx_test_';
const TEST_FILE = 'financialTransactions.integration.test.js';

async function dropDatabaseIfOwned({
  db,
  databaseName,
  databaseWasAbsent,
  ownershipToken,
}) {
  if (
    databaseWasAbsent !== true
    || typeof databaseName !== 'string'
    || !databaseName.startsWith(TEST_DATABASE_PREFIX)
    || typeof ownershipToken !== 'string'
    || ownershipToken.length === 0
  ) {
    return false;
  }

  const marker = await db.collection(OWNERSHIP_COLLECTION).findOne({
    _id: ownershipToken,
    databaseName,
    createdBy: TEST_FILE,
  });
  if (!marker) return false;

  await db.dropDatabase();
  return true;
}

module.exports = {
  dropDatabaseIfOwned,
  OWNERSHIP_COLLECTION,
  TEST_FILE,
};
