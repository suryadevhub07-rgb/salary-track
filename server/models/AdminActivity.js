const mongoose = require('mongoose');

const adminActivitySchema = new mongoose.Schema(
  {
    adminId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
      default: null,
    },
    adminEmail: { type: String, required: true, trim: true, lowercase: true },
    action: {
      type: String,
      required: true,
      enum: [
        'ADMIN_LOGIN_SUCCESS',
        'ADMIN_LOGIN_FAILED',
        'ADMIN_LOGOUT',
        'USER_BLOCKED',
        'USER_UNBLOCKED',
        'ADMIN_PASSWORD_CHANGED',
        'ADMIN_PROFILE_UPDATED',
        'UNAUTHORIZED_ACCESS',
      ],
      index: true,
    },
    targetUserId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    result: { type: String, enum: ['SUCCESS', 'FAILED', 'DENIED'], required: true },
    details: { type: String, maxlength: 500, default: '' },
  },
  { timestamps: true },
);

adminActivitySchema.index({ createdAt: -1 });

module.exports = mongoose.model('AdminActivity', adminActivitySchema);
