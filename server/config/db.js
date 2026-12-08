const mongoose = require('mongoose');
const models = [
  require('../models/AdditionalIncome'),
  require('../models/Expense'),
  require('../models/ExpenseCategory'),
  require('../models/Salary'),
  require('../models/SavingsGoal'),
  require('../models/SavingsTransaction'),
  require('../models/Setting'),
  require('../models/User'),
];

function addLocalReplicaSet(uri) {
  try {
    const parsed = new URL(uri);
    const localHosts = ['127.0.0.1', 'localhost', '::1', '[::1]'];
    if (!localHosts.includes(parsed.hostname.toLowerCase()) || parsed.searchParams.has('replicaSet')) {
      return uri;
    }
    parsed.searchParams.set('replicaSet', 'rs0');
    return parsed.toString();
  } catch {
    return uri;
  }
}

async function createDeclaredIndexes(targetModels = models) {
  await Promise.all(targetModels.map((model) => model.createIndexes()));
}

async function connectDatabase() {
  const uri = addLocalReplicaSet(
    process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/finance_tracker?replicaSet=rs0',
  );
  const desktopMode = process.env.DESKTOP_MODE === '1';
  const desktopOptions = desktopMode
    ? { autoIndex: false, autoCreate: false }
    : {};
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000, ...desktopOptions });
  if (desktopMode) await createDeclaredIndexes();
  console.log(`MongoDB connected: ${mongoose.connection.name}`);
}

module.exports = connectDatabase;
module.exports.addLocalReplicaSet = addLocalReplicaSet;
module.exports.createDeclaredIndexes = createDeclaredIndexes;
