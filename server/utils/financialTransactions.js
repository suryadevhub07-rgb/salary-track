const mongoose = require('mongoose');
const User = require('../models/User');

const transactionOptions = {
  readPreference: 'primary',
  readConcern: { level: 'snapshot' },
  writeConcern: { w: 'majority' },
};

async function withFinancialTransaction(userId, operation) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      const owner = await User.updateOne(
        { _id: userId },
        { $inc: { financialRevision: 1 } },
        { session },
      );
      if (owner.matchedCount !== 1) {
        throw Object.assign(new Error('User not found.'), { status: 404 });
      }
      result = await operation(session);
    }, transactionOptions);
    return result;
  } finally {
    await session.endSession();
  }
}

function isReplicaSetRequiredError(error) {
  return error.code === 20
    || /Transaction numbers are only allowed on a replica set member or mongos/i.test(error.message || '');
}

module.exports = {
  withFinancialTransaction,
  isReplicaSetRequiredError,
};
