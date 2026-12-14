const mongoose = require('mongoose');

const adminSetupLockSchema = new mongoose.Schema(
  {
    _id: { type: String, required: true },
    owner: { type: String, required: true },
  },
  { timestamps: true },
);

adminSetupLockSchema.index({ createdAt: 1 }, { expireAfterSeconds: 900 });

module.exports = mongoose.model('AdminSetupLock', adminSetupLockSchema);
