const mongoose = require('mongoose');

const isValidHttpUrl = (value) => {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

const monitorSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Monitor name is required'],
      trim: true,
    },
    url: {
      type: String,
      required: [true, 'Monitor URL is required'],
      trim: true,
      validate: {
        validator: isValidHttpUrl,
        message: 'Monitor URL must be a valid http or https URL',
      },
    },
    method: {
      type: String,
      enum: {
        values: ['GET', 'HEAD'],
        message: 'Method must be GET or HEAD',
      },
      default: 'GET',
    },
    intervalSec: {
      type: Number,
      enum: {
        values: [30, 60, 300],
        message: 'Interval must be 30, 60, or 300 seconds',
      },
      default: 60,
    },
    timeoutMs: {
      type: Number,
      default: 5000,
      min: [1, 'timeoutMs must be at least 1'],
    },
    expectedStatus: {
      type: Number,
      default: 200,
      min: [100, 'expectedStatus must be between 100 and 599'],
      max: [599, 'expectedStatus must be between 100 and 599'],
    },
    failureThreshold: {
      type: Number,
      default: 3,
      min: [1, 'failureThreshold must be at least 1'],
    },
    recoveryThreshold: {
      type: Number,
      default: 2,
      min: [1, 'recoveryThreshold must be at least 1'],
    },
    isActive: {
      type: Boolean,
      default: true,
    },
    state: {
      type: String,
      enum: {
        values: ['unknown', 'up', 'down'],
        message: 'State must be unknown, up, or down',
      },
      default: 'unknown',
    },
    consecutiveFailures: {
      type: Number,
      default: 0,
      min: [0, 'consecutiveFailures cannot be negative'],
    },
    consecutiveSuccesses: {
      type: Number,
      default: 0,
      min: [0, 'consecutiveSuccesses cannot be negative'],
    },
    streakStartedAt: {
      type: Date,
      default: null,
    },
    lastCheckedAt: {
      type: Date,
      default: null,
    },
    nextCheckAt: {
      type: Date,
      default: Date.now,
    },
    lockedUntil: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
  },
);

monitorSchema.index({ isActive: 1, nextCheckAt: 1, lockedUntil: 1 });

module.exports = mongoose.model('Monitor', monitorSchema);
