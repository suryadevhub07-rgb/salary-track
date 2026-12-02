const mongoose = require('mongoose');

async function connectDatabase() {
  const uri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/finance_tracker';
  const desktopOptions = process.env.DESKTOP_MODE === '1'
    ? { autoIndex: false, autoCreate: false }
    : {};
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, ...desktopOptions });
  console.log(`MongoDB connected: ${mongoose.connection.name}`);
}

module.exports = connectDatabase;
