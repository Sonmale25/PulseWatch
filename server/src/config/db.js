const mongoose = require('mongoose');

const READY_STATE_LABELS = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

function getDatabaseStatus() {
  const readyState = mongoose.connection.readyState;

  return {
    status: READY_STATE_LABELS[readyState] || 'unknown',
    readyState,
    connected: readyState === 1,
  };
}

async function connectDB(uri = process.env.MONGODB_URI) {
  if (!uri || typeof uri !== 'string' || !uri.trim()) {
    throw new Error(
      'Missing MONGODB_URI environment variable. Set MONGODB_URI in server/.env (see .env.example) before starting the API.',
    );
  }

  if (mongoose.connection.readyState === 1) {
    return mongoose.connection;
  }

  try {
    await mongoose.connect(uri.trim(), {
      serverSelectionTimeoutMS: 5000,
    });
  } catch (err) {
    const error = new Error(
      `Failed to connect to MongoDB: ${err.message}. Verify that MongoDB is running and MONGODB_URI is correct.`,
      { cause: err },
    );
    throw error;
  }

  return mongoose.connection;
}

async function disconnectDB() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
}

module.exports = {
  connectDB,
  disconnectDB,
  getDatabaseStatus,
};
