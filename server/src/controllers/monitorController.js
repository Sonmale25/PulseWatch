const mongoose = require('mongoose');
const Monitor = require('../models/Monitor');
const Check = require('../models/Check');
const Incident = require('../models/Incident');
const checkProcessor = require('../services/checkProcessor');
const { createHttpError } = require('../utils/httpError');
const {
  validateMonitorCreate,
  validateMonitorUpdate,
  assertValidObjectId,
} = require('../validators/monitorValidator');

const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const MANUAL_CHECK_LOCK_MS = 60 * 1000;

async function createMonitor(req, res) {
  const payload = validateMonitorCreate(req.body);
  const monitor = await Monitor.create(payload);

  res.status(201).json({ data: monitor });
}

async function listMonitors(_req, res) {
  const monitors = await Monitor.find().sort({ createdAt: -1 });

  res.status(200).json({ data: monitors });
}

async function getMonitorById(req, res) {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor ID');

  const monitor = await Monitor.findById(id);
  if (!monitor) {
    throw createHttpError(404, 'Monitor not found');
  }

  res.status(200).json({ data: monitor });
}

async function updateMonitor(req, res) {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor ID');

  const updates = validateMonitorUpdate(req.body);

  const monitor = await Monitor.findByIdAndUpdate(
    id,
    { $set: updates },
    { returnDocument: 'after', runValidators: true },
  );

  if (!monitor) {
    throw createHttpError(404, 'Monitor not found');
  }

  res.status(200).json({ data: monitor });
}

async function deleteMonitor(req, res) {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor ID');

  const monitor = await Monitor.findByIdAndDelete(id);
  if (!monitor) {
    throw createHttpError(404, 'Monitor not found');
  }

  const [checkResult, incidentResult] = await Promise.all([
    Check.deleteMany({ monitorId: id }),
    Incident.deleteMany({ monitorId: id }),
  ]);

  res.status(200).json({
    data: {
      id: monitor._id,
      deletedChecks: checkResult.deletedCount,
      deletedIncidents: incidentResult.deletedCount,
    },
  });
}

async function getMonitorChecks(req, res) {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor ID');

  const exists = await Monitor.exists({ _id: id });
  if (!exists) {
    throw createHttpError(404, 'Monitor not found');
  }

  const checks = await Check.find({ monitorId: id })
    .sort({ checkedAt: -1 })
    .limit(50);

  res.status(200).json({ data: checks });
}

async function getMonitorUptime(req, res) {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor ID');

  const exists = await Monitor.exists({ _id: id });
  if (!exists) {
    throw createHttpError(404, 'Monitor not found');
  }

  const since = new Date(Date.now() - TWENTY_FOUR_HOURS_MS);

  const [summary] = await Check.aggregate([
    {
      $match: {
        monitorId: new mongoose.Types.ObjectId(id),
        checkedAt: { $gte: since },
      },
    },
    {
      $group: {
        _id: null,
        totalChecks: { $sum: 1 },
        successfulChecks: {
          $sum: { $cond: ['$ok', 1, 0] },
        },
      },
    },
  ]);

  const totalChecks = summary ? summary.totalChecks : 0;
  const successfulChecks = summary ? summary.successfulChecks : 0;
  const failedChecks = totalChecks - successfulChecks;
  const uptimePercentage = totalChecks === 0
    ? null
    : Math.round((successfulChecks / totalChecks) * 1000) / 10;

  res.status(200).json({
    data: {
      period: '24h',
      uptimePercentage,
      totalChecks,
      successfulChecks,
      failedChecks,
    },
  });
}

async function runMonitorCheckNow(req, res) {
  const { id } = req.params;
  assertValidObjectId(id, 'monitor ID');

  const now = new Date();
  const lockUntil = new Date(now.getTime() + MANUAL_CHECK_LOCK_MS);

  const lockedMonitor = await Monitor.findOneAndUpdate(
    {
      _id: id,
      isActive: true,
      $or: [{ lockedUntil: null }, { lockedUntil: { $lte: now } }],
    },
    { $set: { lockedUntil: lockUntil } },
    { returnDocument: 'after' },
  );

  if (!lockedMonitor) {
    const existing = await Monitor.findById(id).select('isActive lockedUntil');
    if (!existing) {
      throw createHttpError(404, 'Monitor not found');
    }
    if (!existing.isActive) {
      throw createHttpError(
        409,
        'Monitor is inactive. Enable the monitor before running a manual check.',
      );
    }
    throw createHttpError(
      409,
      'A check is already in progress for this monitor. Please try again shortly.',
    );
  }

  let outcome;
  try {
    outcome = await checkProcessor.processMonitorCheck(lockedMonitor);
  } catch (err) {
    await Monitor.findByIdAndUpdate(id, { $set: { lockedUntil: null } }).catch(() => {});
    throw err;
  }

  const { check, monitor: updatedMonitor, transition } = outcome;

  res.status(200).json({
    data: {
      check: {
        _id: check._id,
        checkedAt: check.checkedAt,
        ok: check.ok,
        statusCode: check.statusCode,
        latencyMs: check.latencyMs,
        error: check.error,
      },
      monitorState: updatedMonitor ? updatedMonitor.state : transition.nextState,
      previousState: transition.previousState,
      incidentAction: transition.incidentAction,
    },
  });
}

module.exports = {
  createMonitor,
  listMonitors,
  getMonitorById,
  updateMonitor,
  deleteMonitor,
  getMonitorChecks,
  getMonitorUptime,
  runMonitorCheckNow,
};
