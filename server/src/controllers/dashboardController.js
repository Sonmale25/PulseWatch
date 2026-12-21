const Monitor = require('../models/Monitor');
const Incident = require('../models/Incident');

async function getDashboardStats(_req, res) {
  const [stateCounts, openIncidents] = await Promise.all([
    Monitor.aggregate([
      {
        $group: {
          _id: '$state',
          count: { $sum: 1 },
        },
      },
    ]),
    Incident.countDocuments({ status: 'open' }),
  ]);

  let upMonitors = 0;
  let downMonitors = 0;
  let unknownMonitors = 0;

  for (const entry of stateCounts) {
    if (entry._id === 'up') upMonitors = entry.count;
    else if (entry._id === 'down') downMonitors = entry.count;
    else if (entry._id === 'unknown') unknownMonitors = entry.count;
  }

  res.status(200).json({
    data: {
      totalMonitors: upMonitors + downMonitors + unknownMonitors,
      upMonitors,
      downMonitors,
      unknownMonitors,
      openIncidents,
    },
  });
}

module.exports = {
  getDashboardStats,
};
