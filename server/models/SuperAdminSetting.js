const mongoose = require('mongoose');

const superAdminSettingSchema = new mongoose.Schema(
  {
    key: { type: String, required: true, unique: true, index: true },
    inactivityDays: { type: Number, min: 1, max: 3650, default: 30 },
  },
  { timestamps: true },
);

module.exports = mongoose.model('SuperAdminSetting', superAdminSettingSchema);
