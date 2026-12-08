const mongoose = require('mongoose');

const settingSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      unique: true,
    },
    notifications: { type: Boolean, default: true },
    currency: {
      type: String,
      enum: ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD', 'JPY'],
      default: 'INR',
    },
    appearance: { type: String, enum: ['Light', 'Dark', 'System'], default: 'Light' },
    limitWarnings: { type: Boolean, default: true },
    savingsGoalAlerts: { type: Boolean, default: true },
  },
  { timestamps: true },
);

module.exports = mongoose.model('Setting', settingSchema);
