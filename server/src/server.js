const path = require('path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app = require('./app');
const { connectDB, disconnectDB } = require('./config/db');
const { createScheduler } = require('./worker/scheduler');

const port = Number.parseInt(process.env.PORT, 10) || 5000;
const scheduler = createScheduler();

let server;

async function startServer() {
  await connectDB();
  console.log('MongoDB connected');

  server = app.listen(port, () => {
    console.log(`PulseWatch API listening on port ${port}`);
  });

  scheduler.start();
}

async function shutdown(signal) {
  console.log(`Received ${signal}. Shutting down PulseWatch API...`);

  try {
    await scheduler.stop();
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await disconnectDB();
    process.exit(0);
  } catch (err) {
    console.error('Error during shutdown:', err.message);
    process.exit(1);
  }
}

process.once('SIGINT', () => shutdown('SIGINT'));
process.once('SIGTERM', () => shutdown('SIGTERM'));

startServer().catch((err) => {
  console.error('Startup failed:', err.message);
  process.exit(1);
});
