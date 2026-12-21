const cors = require('cors');
const express = require('express');
const helmet = require('helmet');
const morgan = require('morgan');
const { getDatabaseStatus } = require('./config/db');
const monitorRoutes = require('./routes/monitorRoutes');
const incidentRoutes = require('./routes/incidentRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');

const app = express();

app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json());
app.use(morgan(process.env.NODE_ENV === 'production' ? 'combined' : 'dev'));

app.get('/health', (_req, res) => {
  const database = getDatabaseStatus();
  const isHealthy = database.connected;

  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'ok' : 'degraded',
    service: 'PulseWatch API',
    database: {
      status: database.status,
      readyState: database.readyState,
    },
  });
});

app.use('/api/monitors', monitorRoutes);
app.use('/api/incidents', incidentRoutes);
app.use('/api/dashboard', dashboardRoutes);

app.use((_req, res) => {
  res.status(404).json({
    error: {
      message: 'Route not found',
      status: 404,
    },
  });
});

app.use((err, _req, res, _next) => {
  if (err.type === 'entity.parse.failed') {
    return res.status(400).json({
      error: {
        message: 'Invalid JSON request body',
        status: 400,
      },
    });
  }

  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors || {}).map((item) => item.message);
    return res.status(400).json({
      error: {
        message: 'Validation failed',
        status: 400,
        details,
      },
    });
  }

  if (err.name === 'CastError') {
    return res.status(400).json({
      error: {
        message: `Invalid ${err.path || 'identifier'}`,
        status: 400,
      },
    });
  }

  const status = Number.isInteger(err.status) && err.status >= 400 && err.status < 600
    ? err.status
    : 500;

  const errorBody = {
    message: status === 500 ? 'Internal server error' : err.message,
    status,
  };

  if (status !== 500 && err.details) {
    errorBody.details = err.details;
  }

  return res.status(status).json({ error: errorBody });
});

module.exports = app;
