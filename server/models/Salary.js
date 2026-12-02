const mongoose = require('mongoose');

const salarySchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    periodType: {
      type: String,
      enum: ['Weekly', 'Monthly', 'Yearly'],
      required: true,
    },
    amount: { type: Number, required: true, min: 0 },
    upiAmount: { type: Number, min: 0 },
    cashAmount: { type: Number, min: 0 },
    unallocatedAmount: { type: Number, min: 0 },
    startDate: { type: Date, required: true },
    endDate: { type: Date, required: true },
  },
  { timestamps: true },
);

salarySchema.index(
  { userId: 1, periodType: 1, startDate: 1 },
  { unique: true },
);

module.exports = mongoose.model('Salary', salarySchema);
