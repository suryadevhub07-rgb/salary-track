const mongoose = require('mongoose');

const userSchema = new mongoose.Schema(
  {
    username: {
      type: String,
      required: true,
      trim: true,
      minlength: 3,
      maxlength: 24,
      match: /^[a-zA-Z0-9_]+$/,
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      maxlength: 254,
    },
    passwordHash: { type: String, required: true, select: false },
    recoveryNumberHash: { type: String, select: false, default: null },
    recoveryFailedAttempts: { type: Number, default: 0, min: 0, select: false },
    recoveryLockedUntil: { type: Date, default: null, select: false },
    adminSessionVersion: { type: Number, default: 0, min: 0, select: false },
    recoveryResetChallengeHash: { type: String, default: null, select: false },
    recoveryResetChallengeExpires: { type: Date, default: null, select: false },
    role: {
      type: String,
      enum: ['USER', 'SUPER_ADMIN'],
      default: 'USER',
      index: true,
    },
    isBlocked: { type: Boolean, default: false, index: true },
    blockReason: { type: String, trim: true, maxlength: 500, default: '' },
    blockedAt: { type: Date, default: null },
    lastActiveAt: { type: Date, default: null, index: true },
    userSessionVersion: { type: Number, default: 0, min: 0, select: false },
    financialRevision: { type: Number, min: 0, default: 0 },
    salaryAmount: { type: Number, min: 0, default: 0 },
    upiSalaryAmount: { type: Number, min: 0 },
    cashSalaryAmount: { type: Number, min: 0 },
    unallocatedSalaryAmount: { type: Number, min: 0 },
    salaryPeriod: {
      type: String,
      enum: ['Weekly', 'Monthly', 'Yearly'],
      default: 'Monthly',
    },
    avatar: { type: String, default: '' },
  },
  { timestamps: true },
);

userSchema.index({ username: 1 }, { unique: true });
userSchema.index({ email: 1 }, { unique: true });

module.exports = mongoose.model('User', userSchema);
