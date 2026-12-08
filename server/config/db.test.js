const assert = require('node:assert/strict');
const test = require('node:test');
const { addLocalReplicaSet, createDeclaredIndexes } = require('./db');

test('local MongoDB URIs include the required replica-set name', () => {
  assert.equal(
    addLocalReplicaSet('mongodb://127.0.0.1:27017/finance_tracker'),
    'mongodb://127.0.0.1:27017/finance_tracker?replicaSet=rs0',
  );
});

test('local MongoDB URIs preserve existing options and replica-set names', () => {
  assert.equal(
    addLocalReplicaSet('mongodb://localhost:27017/finance_tracker?authSource=admin'),
    'mongodb://localhost:27017/finance_tracker?authSource=admin&replicaSet=rs0',
  );
  assert.equal(
    addLocalReplicaSet('mongodb://127.0.0.1:27017/finance_tracker?replicaSet=localSet'),
    'mongodb://127.0.0.1:27017/finance_tracker?replicaSet=localSet',
  );
});

test('remote MongoDB URIs are not changed', () => {
  const atlasUri = 'mongodb+srv://cluster.example.mongodb.net/finance_tracker?retryWrites=true&w=majority';
  assert.equal(addLocalReplicaSet(atlasUri), atlasUri);
});

test('declared indexes are created without syncing or removing existing indexes', async () => {
  const created = [];
  const model = {
    createIndexes: async () => {
      created.push('created');
    },
    syncIndexes: async () => {
      throw new Error('syncIndexes must not be used.');
    },
  };

  await createDeclaredIndexes([model]);

  assert.deepEqual(created, ['created']);
});

test('index creation errors are surfaced to the caller', async () => {
  const expectedError = new Error('index creation failed');
  await assert.rejects(
    createDeclaredIndexes([{ createIndexes: async () => { throw expectedError; } }]),
    expectedError,
  );
});
