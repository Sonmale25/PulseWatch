const Monitor = require('../models/Monitor');
const Check = require('../models/Check');
const Incident = require('../models/Incident');
const { performHttpCheck } = require('./httpChecker');
const { evaluateTransition } = require('../core/stateTransition');

async function openIncidentForMonitor(IncidentModel, monitorId, checkResult) {
  try {
    return await IncidentModel.create({
      monitorId,
      status: 'open',
      startedAt: checkResult.checkedAt,
      lastError: checkResult.error || null,
    });
  } catch (err) {
    // Partial unique index prevents duplicate open incidents under concurrency.
    if (err && err.code === 11000) {
      return IncidentModel.findOne({ monitorId, status: 'open' });
    }
    throw err;
  }
}

async function resolveOpenIncident(IncidentModel, monitorId, checkedAt) {
  const openIncident = await IncidentModel.findOne({ monitorId, status: 'open' });
  if (!openIncident) {
    return null;
  }

  openIncident.status = 'resolved';
  openIncident.resolvedAt = checkedAt;
  openIncident.durationMs = Math.max(0, checkedAt.getTime() - openIncident.startedAt.getTime());
  await openIncident.save();
  return openIncident;
}

async function processMonitorCheck(monitor, deps = {}) {
  const MonitorModel = deps.MonitorModel || Monitor;
  const CheckModel = deps.CheckModel || Check;
  const IncidentModel = deps.IncidentModel || Incident;
  const checkFn = deps.checkFn || performHttpCheck;
  const httpCheckerDeps = deps.httpCheckerDeps || {};

  const checkResult = await checkFn(monitor, httpCheckerDeps);

  const check = await CheckModel.create({
    monitorId: monitor._id,
    checkedAt: checkResult.checkedAt,
    ok: checkResult.ok,
    statusCode: checkResult.statusCode,
    latencyMs: checkResult.latencyMs,
    error: checkResult.error,
  });

  const transition = evaluateTransition(monitor, checkResult);

  const updatedMonitor = await MonitorModel.findByIdAndUpdate(
    monitor._id,
    { $set: transition.updates },
    { returnDocument: 'after' },
  );

  if (!updatedMonitor) {
    return { check, monitor: null, transition, incident: null };
  }

  let incident = null;
  if (transition.incidentAction === 'open') {
    incident = await openIncidentForMonitor(IncidentModel, monitor._id, checkResult);
  } else if (transition.incidentAction === 'resolve') {
    incident = await resolveOpenIncident(IncidentModel, monitor._id, checkResult.checkedAt);
  } else if (!checkResult.ok && updatedMonitor.state === 'down') {
    // Keep lastError fresh on the active open incident without creating duplicates.
    await IncidentModel.updateOne(
      { monitorId: monitor._id, status: 'open' },
      { $set: { lastError: checkResult.error || null } },
    );
  }

  return {
    check,
    monitor: updatedMonitor,
    transition,
    incident,
  };
}

module.exports = {
  processMonitorCheck,
};
