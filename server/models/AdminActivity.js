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
        'ADMIN_SETUP_CREATED',
        'ADMIN_SETUP_REJECTED',
        'ADMIN_RECOVERY_FAILED',
        'ADMIN_RECOVERY_VERIFIED',
        'ADMIN_RECOVERY_RESET',
        'ADMIN_RECOVERY_LOCKOUT',
        'USER_PERMANENT_DELETED',
        'SYSTEM_SETTINGS_CHANGED',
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
