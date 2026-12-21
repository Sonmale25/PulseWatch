const mongoose = require('mongoose');

const incidentSchema = new mongoose.Schema(
  {
    monitorId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Monitor',
      required: [true, 'monitorId is required'],
    },
    status: {
      type: String,
      enum: {
        values: ['open', 'resolved'],
        message: 'Status must be open or resolved',
      },
      default: 'open',
    },
    startedAt: {
      type: Date,
      required: [true, 'startedAt is required'],
    },
    resolvedAt: {
      type: Date,
      default: null,
    },
    durationMs: {
      type: Number,
      default: null,
      min: [0, 'durationMs cannot be negative'],
    },
    lastError: {
      type: String,
      default: null,
    },
    acknowledgedAt: {
      type: Date,
      default: null,
    },
    notes: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  },
);

incidentSchema.index(
  { monitorId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'open' },
  },
);

module.exports = mongoose.model('Incident', incidentSchema);
