const express = require('express');
const { asyncHandler } = require('../utils/asyncHandler');
const {
  createMonitor,
  listMonitors,
  getMonitorById,
  updateMonitor,
  deleteMonitor,
  getMonitorChecks,
  getMonitorUptime,
  runMonitorCheckNow,
} = require('../controllers/monitorController');

const router = express.Router();

router.post('/', asyncHandler(createMonitor));
router.get('/', asyncHandler(listMonitors));
router.get('/:id/checks', asyncHandler(getMonitorChecks));
router.get('/:id/uptime', asyncHandler(getMonitorUptime));
router.post('/:id/check-now', asyncHandler(runMonitorCheckNow));
router.get('/:id', asyncHandler(getMonitorById));
router.patch('/:id', asyncHandler(updateMonitor));
router.delete('/:id', asyncHandler(deleteMonitor));

module.exports = router;
