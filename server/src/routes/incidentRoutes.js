const express = require('express');
const { asyncHandler } = require('../utils/asyncHandler');
const { listIncidents } = require('../controllers/incidentController');

const router = express.Router();

router.get('/', asyncHandler(listIncidents));

module.exports = router;
