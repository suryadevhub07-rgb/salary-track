const mongoose = require('mongoose');

const savingsTransactionSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    goalId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'SavingsGoal',
      required: true,
      index: true,
    },
    goalName: {
      type: String,
      required: true,
      trim: true,
      maxlength: 80,
    },
    type: {
      type: String,
      enum: ['deposit', 'withdraw'],
      required: true,
    },
    amount: {
      type: Number,
      required: true,
      min: 0.01,
    },
    paymentMethod: {
      type: String,
      enum: ['Cash', 'UPI'],
      required: true,
    },
    date: {
      type: Date,
      required: true,
    },
    note: {
      type: String,
      trim: true,
      maxlength: 200,
      default: '',
    },
    requestId: {
      type: String,
      required: true,
    },
  },
  { timestamps: true },
);

savingsTransactionSchema.index({ userId: 1, date: -1 });
savingsTransactionSchema.index({ userId: 1, goalId: 1, date: -1 });
savingsTransactionSchema.index({ userId: 1, requestId: 1 }, { unique: true });

module.exports = mongoose.model('SavingsTransaction', savingsTransactionSchema);
