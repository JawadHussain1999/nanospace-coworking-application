const CHANNEL = 'nanospace_data_changes';
const clients = new Set();
let listenerClient = null;
let reconnectTimer = null;
let stopped = false;

function broadcast() {
  for (const response of clients) {
    if (response.destroyed || response.writableEnded) {
      clients.delete(response);
      continue;
    }
    response.write('event: data-changed\ndata: {}\n\n');
  }
}

function scheduleReconnect(pool) {
  if (stopped || reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectListener(pool);
  }, 5000);
  reconnectTimer.unref();
}

async function connectListener(pool) {
  if (stopped || listenerClient) return;
  let client;
  let released = false;
  const release = (error) => {
    if (released || !client) return;
    released = true;
    client.release(error);
  };
  try {
    client = await pool.connect();
    listenerClient = client;
    client.on('notification', (message) => {
      if (message.channel === CHANNEL) broadcast();
    });
    client.on('error', (error) => {
      console.error('Live change listener connection failed:', error.message);
      if (listenerClient === client) listenerClient = null;
      release(error);
      scheduleReconnect(pool);
    });
    client.on('end', () => {
      if (listenerClient === client) listenerClient = null;
      scheduleReconnect(pool);
    });
    await client.query(`LISTEN ${CHANNEL}`);
  } catch (error) {
    if (listenerClient === client) listenerClient = null;
    release(error);
    console.error('Could not start live change listener:', error.message);
    scheduleReconnect(pool);
  }
}

function start(pool) {
  stopped = false;
  connectListener(pool);
  return () => {
    stopped = true;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    reconnectTimer = null;
    if (listenerClient) {
      listenerClient.removeAllListeners();
      listenerClient.release();
      listenerClient = null;
    }
  };
}

function subscribe(response) {
  clients.add(response);
  response.write('retry: 3000\n\n');
  return () => clients.delete(response);
}

async function publish(pool) {
  try {
    await pool.query('SELECT pg_notify($1, $2)', [CHANNEL, 'changed']);
  } catch (error) {
    console.error('Could not publish live data change:', error.message);
  }
}

module.exports = { start, subscribe, publish, isConnected: () => Boolean(listenerClient) };
