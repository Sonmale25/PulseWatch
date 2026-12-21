const mongoose = require('mongoose');

const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;
const ALLOWED_ERRORS = ['timeout', 'dns', 'connection', 'status_mismatch', 'blocked'];

const checkSchema = new mongoose.Schema({
  monitorId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Monitor',
    required: [true, 'monitorId is required'],
  },
  checkedAt: {
    type: Date,
    required: [true, 'checkedAt is required'],
  },
  ok: {
    type: Boolean,
    required: [true, 'ok is required'],
  },
  statusCode: {
    type: Number,
    default: null,
  },
  latencyMs: {
    type: Number,
    default: null,
    min: [0, 'latencyMs cannot be negative'],
  },
  error: {
    type: String,
    default: null,
    enum: {
      values: [null, ...ALLOWED_ERRORS],
      message: `error must be one of: ${ALLOWED_ERRORS.join(', ')}, or null`,
    },
  },
});

checkSchema.index({ monitorId: 1, checkedAt: -1 });
checkSchema.index({ checkedAt: 1 }, { expireAfterSeconds: THIRTY_DAYS_SECONDS });

module.exports = mongoose.model('Check', checkSchema);
