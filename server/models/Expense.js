const mongoose = require('mongoose');

const categories = [
  'Food & Dining',
  'Groceries',
  'Snacks & Beverages',
  'Transportation',
  'Fuel',
  'Bus & Train',
  'Shopping',
  'Clothing',
  'Rent',
  'Electricity',
  'Water Bill',
  'Internet & Mobile Recharge',
  'Education',
  'Books & Stationery',
  'Health & Medical',
  'Insurance',
  'Entertainment',
  'Subscriptions',
  'Travel',
  'Personal Care',
  'Home & Household',
  'Family Expenses',
  'Gifts & Donations',
  'EMI & Loan Payments',
  'Savings & Investments',
  'Other',
  'Food',
  'Bills',
  'Health',
];

const expenseSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    date: { type: Date, required: true },
    category: { type: String, enum: categories, required: true },
    amount: { type: Number, required: true, min: 0.01 },
    paymentMethod: { type: String, enum: ['Cash', 'UPI'], required: true },
    description: { type: String, trim: true, maxlength: 240, default: '' },
  },
  { timestamps: true },
);

expenseSchema.index({ userId: 1, date: -1 });

module.exports = mongoose.model('Expense', expenseSchema);
module.exports.categories = categories;
