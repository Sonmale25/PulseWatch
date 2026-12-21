const Incident = require('../models/Incident');
const { createHttpError } = require('../utils/httpError');

const ALLOWED_STATUSES = ['open', 'resolved'];

async function listIncidents(req, res) {
  const filter = {};
  const { status } = req.query;

  if (status !== undefined) {
    if (typeof status !== 'string' || !ALLOWED_STATUSES.includes(status)) {
      throw createHttpError(
        400,
        `Invalid status filter. Must be one of: ${ALLOWED_STATUSES.join(', ')}`,
      );
    }
    filter.status = status;
  }

  const incidents = await Incident.find(filter)
    .sort({ startedAt: -1 })
    .populate('monitorId', 'name url state isActive');

  res.status(200).json({ data: incidents });
}

module.exports = {
  listIncidents,
};
