const mongoose = require('mongoose');

const defaultCategories = [
  'Personal Expenses',
  'Fuel',
  'Food',
  'Shopping',
  'Bike Maintenance',
  'Other',
];

const categories = [
  'Personal Expenses',
  'Food & Dining',
  'Groceries',
  'Snacks & Beverages',
  'Transportation',
  'Fuel',
  'Bike Maintenance',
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
    category: { type: String, required: true, trim: true, maxlength: 80 },
    amount: { type: Number, required: true, min: 0.01 },
    paymentMethod: { type: String, enum: ['Cash', 'UPI'], required: true },
    description: { type: String, trim: true, maxlength: 240, default: '' },
    requestId: { type: String, trim: true, maxlength: 36 },
  },
  { timestamps: true },
);

expenseSchema.index({ userId: 1, date: -1 });
expenseSchema.index(
  { userId: 1, requestId: 1 },
  { unique: true, partialFilterExpression: { requestId: { $type: 'string' } } },
);

module.exports = mongoose.model('Expense', expenseSchema);
module.exports.categories = categories;
module.exports.defaultCategories = defaultCategories;
