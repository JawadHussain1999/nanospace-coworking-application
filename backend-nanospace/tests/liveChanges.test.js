const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const liveChanges = require('../src/utils/liveChanges');

test('live change notifications broadcast an invalidation event to SSE subscribers', async () => {
  const client = new EventEmitter();
  client.query = async (query) => {
    assert.equal(query, 'LISTEN nanospace_data_changes');
  };
  client.release = () => {};
  const pool = {
    connect: async () => client,
    query: async (query, params) => {
      assert.equal(query, 'SELECT pg_notify($1, $2)');
      assert.deepEqual(params, ['nanospace_data_changes', 'changed']);
    },
  };

  const stop = liveChanges.start(pool);
  try {
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(liveChanges.isConnected(), true);

    const writes = [];
    const response = {
      destroyed: false,
      writableEnded: false,
      write: (chunk) => writes.push(chunk),
    };
    const unsubscribe = liveChanges.subscribe(response);
    client.emit('notification', { channel: 'nanospace_data_changes' });
    await liveChanges.publish(pool);

    assert.deepEqual(writes, ['retry: 3000\n\n', 'event: data-changed\ndata: {}\n\n']);
    unsubscribe();
  } finally {
    stop();
  }
});
