const mongoose = require('mongoose');

const additionalIncomeSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    amount: { type: Number, required: true, min: 0.01 },
    paymentMethod: { type: String, enum: ['Cash', 'UPI'], required: true },
    date: { type: Date, required: true },
    requestId: { type: String, required: true },
  },
  { timestamps: true },
);

additionalIncomeSchema.index({ userId: 1, date: -1 });
additionalIncomeSchema.index({ userId: 1, requestId: 1 }, { unique: true });

module.exports = mongoose.model('AdditionalIncome', additionalIncomeSchema);
