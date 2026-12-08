const crypto = require('node:crypto');
const mongoose = require('mongoose');
const SavingsGoal = require('../models/SavingsGoal');
const SavingsTransaction = require('../models/SavingsTransaction');

async function restoreSavingsLedger(userId, backup, session) {
  let restoredSavingsGoals = 0;
  let restoredSavingsTransactions = 0;
  const goalIdMap = new Map();

  for (const goal of backup.savingsGoals) {
    const sourceId = goal._id || new mongoose.Types.ObjectId().toString();
    let restoredGoal = await SavingsGoal.findOne({ _id: sourceId, userId }).session(session);
    if (!restoredGoal) {
      const idCollision = await SavingsGoal.exists({ _id: sourceId }).session(session);
      restoredGoal = new SavingsGoal({
        ...(idCollision ? {} : { _id: sourceId }),
        userId,
        name: goal.name,
        targetAmount: goal.targetAmount,
        savedAmount: goal.savedAmount,
        note: goal.note,
        completedAt: goal.completedAt ? new Date(goal.completedAt) : null,
      });
      await restoredGoal.save({ session });
      restoredSavingsGoals += 1;
    }
    goalIdMap.set(sourceId, restoredGoal._id);
  }

  for (const transaction of backup.savingsTransactions) {
    const date = new Date(transaction.date);
    if (Number.isNaN(date.getTime())) continue;

    const goalId = goalIdMap.get(transaction.goalId) || transaction.goalId;
    const requestId = transaction.requestId || crypto.randomUUID();
    const existing = await SavingsTransaction.findOne({
      userId,
      $or: [
        { requestId },
        {
          goalId,
          type: transaction.type,
          amount: transaction.amount,
          paymentMethod: transaction.paymentMethod,
          date,
          note: transaction.note,
        },
      ],
    }).session(session).lean();
    if (existing) continue;

    const savingsTransaction = new SavingsTransaction({
      userId,
      goalId,
      goalName: transaction.goalName,
      type: transaction.type,
      amount: transaction.amount,
      paymentMethod: transaction.paymentMethod,
      date,
      note: transaction.note,
      requestId,
    });
    await savingsTransaction.save({ session });
    restoredSavingsTransactions += 1;
  }

  return { restoredSavingsGoals, restoredSavingsTransactions };
}

module.exports = { restoreSavingsLedger };
