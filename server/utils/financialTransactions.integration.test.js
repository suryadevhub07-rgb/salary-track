const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const test = require('node:test');
const mongoose = require('mongoose');
const AdditionalIncome = require('../models/AdditionalIncome');
const Expense = require('../models/Expense');
const Salary = require('../models/Salary');
const User = require('../models/User');
const SavingsGoal = require('../models/SavingsGoal');
const SavingsTransaction = require('../models/SavingsTransaction');
const { getPeriodFinancialState } = require('./periodBalances');
const { withFinancialTransaction } = require('./financialTransactions');
const { getPeriodBounds } = require('./periods');
const { restoreSavingsLedger } = require('./restoreSavingsLedger');
const {
  dropDatabaseIfOwned,
  OWNERSHIP_COLLECTION,
  TEST_FILE,
} = require('./testDatabaseCleanup');

const suppliedUri = process.env.MONGODB_TEST_URI;
let testUri;

if (suppliedUri) {
  const parsedUri = new URL(suppliedUri);
  if (
    parsedUri.protocol !== 'mongodb:'
    || !['127.0.0.1', 'localhost', '::1', '[::1]'].includes(parsedUri.hostname.toLowerCase())
    || parsedUri.searchParams.get('replicaSet') !== 'rs0'
  ) {
    throw new Error('MONGODB_TEST_URI must target a local MongoDB replica set named rs0.');
  }
  parsedUri.pathname = `/finance_tracker_tx_test_${process.pid}_${Date.now()}`;
  testUri = parsedUri.toString();
}

test('test database cleanup requires confirmed test ownership', async (t) => {
  const databaseName = 'finance_tracker_tx_test_unit';
  const ownershipToken = 'test-ownership-token';
  let dropped = false;
  let marker = {
    _id: ownershipToken,
    databaseName,
    createdBy: TEST_FILE,
  };
  const db = {
    collection: () => ({ findOne: async () => marker }),
    dropDatabase: async () => {
      dropped = true;
    },
  };

  await t.test('does not drop a database that existed before the test', async () => {
    const removed = await dropDatabaseIfOwned({
      db,
      databaseName,
      databaseWasAbsent: false,
      ownershipToken,
    });
    assert.equal(removed, false);
    assert.equal(dropped, false);
  });

  await t.test('does not drop when the ownership marker is missing', async () => {
    marker = null;
    const removed = await dropDatabaseIfOwned({
      db,
      databaseName,
      databaseWasAbsent: true,
      ownershipToken,
    });
    assert.equal(removed, false);
    assert.equal(dropped, false);
  });

  await t.test('drops only after the absent-before-test check and marker match', async () => {
    marker = {
      _id: ownershipToken,
      databaseName,
      createdBy: TEST_FILE,
    };
    const removed = await dropDatabaseIfOwned({
      db,
      databaseName,
      databaseWasAbsent: true,
      ownershipToken,
    });
    assert.equal(removed, true);
    assert.equal(dropped, true);
  });
});

test('MongoDB transactions atomically commit and roll back savings records', {
  skip: !testUri && 'Set MONGODB_TEST_URI to run isolated replica-set integration tests.',
}, async (t) => {
  const ownershipToken = crypto.randomUUID();
  let databaseWasAbsent = false;
  await mongoose.connect(testUri);
  try {
    const databaseName = mongoose.connection.name;
    const databases = await mongoose.connection.getClient()
      .db('admin')
      .admin()
      .listDatabases({ nameOnly: true, filter: { name: databaseName } });
    databaseWasAbsent = databases.databases.length === 0;
    assert.equal(databaseWasAbsent, true, 'Refusing to use a pre-existing transaction test database.');

    const existingCollections = await mongoose.connection.db.listCollections().toArray();
    assert.equal(existingCollections.length, 0, 'Refusing to use a non-empty transaction test database.');
    await mongoose.connection.db.collection(OWNERSHIP_COLLECTION).insertOne({
      _id: ownershipToken,
      databaseName,
      createdBy: TEST_FILE,
    });

    const user = await User.create({
      username: `tx_test_${process.pid}`,
      email: `tx_test_${process.pid}@example.test`,
      passwordHash: 'test-only',
      salaryAmount: 800,
      upiSalaryAmount: 500,
      cashSalaryAmount: 300,
      unallocatedSalaryAmount: 0,
      salaryPeriod: 'Monthly',
    });
    const goal = await SavingsGoal.create({
      userId: user._id,
      name: 'Transaction rollback test',
      targetAmount: 1000,
      savedAmount: 0,
    });
    const now = new Date();

    await assert.rejects(
      withFinancialTransaction(user._id, async (session) => {
        await SavingsGoal.updateOne(
          { _id: goal._id, userId: user._id },
          { $inc: { savedAmount: 100 } },
          { session },
        );
        const invalidTransaction = new SavingsTransaction({
          userId: user._id,
          goalId: goal._id,
          goalName: goal.name,
          type: 'deposit',
          amount: 0,
          paymentMethod: 'UPI',
          date: now,
          requestId: crypto.randomUUID(),
        });
        await invalidTransaction.save({ session });
      }),
      { name: 'ValidationError' },
    );

    let unchangedGoal = await SavingsGoal.findById(goal._id).lean();
    assert.equal(unchangedGoal.savedAmount, 0);
    assert.equal(await SavingsTransaction.countDocuments({ userId: user._id }), 0);
    assert.equal((await User.findById(user._id).lean()).financialRevision, 0);

    await assert.rejects(
      withFinancialTransaction(user._id, async (session) => {
        await SavingsGoal.updateOne(
          { _id: goal._id, userId: user._id },
          { $inc: { savedAmount: 200 } },
          { session },
        );
        await new SavingsTransaction({
          userId: user._id,
          goalId: goal._id,
          goalName: goal.name,
          type: 'deposit',
          amount: 200,
          paymentMethod: 'UPI',
          date: now,
          requestId: crypto.randomUUID(),
        }).save({ session });
        await new Expense({
          userId: user._id,
          date: now,
          category: 'Food',
          amount: 50,
          paymentMethod: 'Cash',
        }).save({ session });
        await new AdditionalIncome({
          userId: user._id,
          date: now,
          amount: 20,
          paymentMethod: 'UPI',
          requestId: crypto.randomUUID(),
        }).save({ session });
        const bounds = getPeriodBounds('Monthly', now);
        await new Salary({
          userId: user._id,
          periodType: 'Monthly',
          amount: 800,
          upiAmount: 500,
          cashAmount: 300,
          unallocatedAmount: 0,
          startDate: bounds.startDate,
          endDate: bounds.endDate,
        }).save({ session });
        throw new Error('Injected failure after both financial writes.');
      }),
      /Injected failure after both financial writes/,
    );

    unchangedGoal = await SavingsGoal.findById(goal._id).lean();
    assert.equal(unchangedGoal.savedAmount, 0);
    assert.equal(await SavingsTransaction.countDocuments({ userId: user._id }), 0);
    assert.equal(await Expense.countDocuments({ userId: user._id }), 0);
    assert.equal(await AdditionalIncome.countDocuments({ userId: user._id }), 0);
    assert.equal(await Salary.countDocuments({ userId: user._id }), 0);
    assert.equal((await User.findById(user._id).lean()).financialRevision, 0);

    await withFinancialTransaction(user._id, async (session) => {
      await SavingsGoal.updateOne(
        { _id: goal._id, userId: user._id },
        { $inc: { savedAmount: 200 } },
        { session },
      );
      await new SavingsTransaction({
        userId: user._id,
        goalId: goal._id,
        goalName: goal.name,
        type: 'deposit',
        amount: 200,
        paymentMethod: 'UPI',
        date: now,
        requestId: crypto.randomUUID(),
      }).save({ session });
      await new Expense({
        userId: user._id,
        date: now,
        category: 'Food',
        amount: 50,
        paymentMethod: 'Cash',
      }).save({ session });
      await new AdditionalIncome({
        userId: user._id,
        date: now,
        amount: 20,
        paymentMethod: 'UPI',
        requestId: crypto.randomUUID(),
      }).save({ session });
      const bounds = getPeriodBounds('Monthly', now);
      await new Salary({
        userId: user._id,
        periodType: 'Monthly',
        amount: 800,
        upiAmount: 500,
        cashAmount: 300,
        unallocatedAmount: 0,
        startDate: bounds.startDate,
        endDate: bounds.endDate,
      }).save({ session });

      const state = await getPeriodFinancialState(user._id, undefined, now, null, session);
      assert.equal(state.available.upi, 320);
      assert.equal(state.available.cash, 250);
    });

    const savedGoal = await SavingsGoal.findById(goal._id).lean();
    assert.equal(savedGoal.savedAmount, 200);
    assert.equal(await SavingsTransaction.countDocuments({ userId: user._id }), 1);
    assert.equal(await Expense.countDocuments({ userId: user._id }), 1);
    assert.equal(await AdditionalIncome.countDocuments({ userId: user._id }), 1);
    assert.equal(await Salary.countDocuments({ userId: user._id }), 1);
    assert.equal((await User.findById(user._id).lean()).financialRevision, 1);

    await t.test('savings backup restore keeps active and deleted-goal ledger history idempotently', async () => {
      const restoreUser = await User.create({
        username: `savings_restore_${process.pid}`,
        email: `savings_restore_${process.pid}@example.test`,
        passwordHash: 'test-only',
        salaryAmount: 800,
        upiSalaryAmount: 500,
        cashSalaryAmount: 300,
        unallocatedSalaryAmount: 0,
        salaryPeriod: 'Monthly',
      });
      const restoreDate = new Date();
      const bounds = getPeriodBounds('Monthly', restoreDate);
      await new Salary({
        userId: restoreUser._id,
        periodType: 'Monthly',
        amount: 800,
        upiAmount: 500,
        cashAmount: 300,
        unallocatedAmount: 0,
        startDate: bounds.startDate,
        endDate: bounds.endDate,
      }).save();

      const activeGoalId = new mongoose.Types.ObjectId().toString();
      const deletedGoalId = new mongoose.Types.ObjectId().toString();
      const backup = {
        savingsGoals: [{
          _id: activeGoalId,
          name: 'Active test goal',
          targetAmount: 500,
          savedAmount: 130,
          note: '',
          completedAt: null,
        }],
        savingsTransactions: [
          {
            goalId: activeGoalId,
            goalName: 'Active test goal',
            type: 'deposit',
            amount: 100,
            paymentMethod: 'UPI',
            date: restoreDate,
            note: '',
            requestId: crypto.randomUUID(),
          },
          {
            goalId: activeGoalId,
            goalName: 'Active test goal',
            type: 'deposit',
            amount: 60,
            paymentMethod: 'Cash',
            date: restoreDate,
            note: '',
            requestId: crypto.randomUUID(),
          },
          {
            goalId: activeGoalId,
            goalName: 'Active test goal',
            type: 'withdraw',
            amount: 20,
            paymentMethod: 'UPI',
            date: restoreDate,
            note: '',
            requestId: crypto.randomUUID(),
          },
          {
            goalId: activeGoalId,
            goalName: 'Active test goal',
            type: 'withdraw',
            amount: 10,
            paymentMethod: 'Cash',
            date: restoreDate,
            note: '',
            requestId: crypto.randomUUID(),
          },
          {
            goalId: deletedGoalId,
            goalName: 'Deleted test goal',
            type: 'deposit',
            amount: 40,
            paymentMethod: 'Cash',
            date: restoreDate,
            note: '',
            requestId: crypto.randomUUID(),
          },
          {
            goalId: deletedGoalId,
            goalName: 'Deleted test goal',
            type: 'withdraw',
            amount: 40,
            paymentMethod: 'Cash',
            date: restoreDate,
            note: 'Goal deleted; reversal of deposit',
            requestId: crypto.randomUUID(),
          },
        ],
      };

      const firstRestore = await withFinancialTransaction(
        restoreUser._id,
        (session) => restoreSavingsLedger(restoreUser._id, backup, session),
      );
      assert.deepEqual(firstRestore, {
        restoredSavingsGoals: 1,
        restoredSavingsTransactions: 6,
      });

      const secondRestore = await withFinancialTransaction(
        restoreUser._id,
        (session) => restoreSavingsLedger(restoreUser._id, backup, session),
      );
      assert.deepEqual(secondRestore, {
        restoredSavingsGoals: 0,
        restoredSavingsTransactions: 0,
      });
      assert.equal(await SavingsGoal.countDocuments({ userId: restoreUser._id }), 1);
      assert.equal(await SavingsTransaction.countDocuments({ userId: restoreUser._id }), 6);
      assert.equal(
        await SavingsTransaction.countDocuments({ userId: restoreUser._id, goalId: deletedGoalId }),
        2,
      );
      assert.equal(await SavingsGoal.exists({ _id: deletedGoalId, userId: restoreUser._id }), null);

      const restoredState = await getPeriodFinancialState(
        restoreUser._id,
        undefined,
        restoreDate,
      );
      assert.equal(restoredState.available.upi, 420);
      assert.equal(restoredState.available.cash, 250);
    });
  } finally {
    try {
      const dropped = await dropDatabaseIfOwned({
        db: mongoose.connection.db,
        databaseName: mongoose.connection.name,
        databaseWasAbsent,
        ownershipToken,
      });
      if (databaseWasAbsent) {
        assert.equal(dropped, true, 'The test database failed ownership verification during cleanup.');
      }
    } finally {
      await mongoose.disconnect();
    }
  }
});
