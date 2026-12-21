const Monitor = require('../models/Monitor');
const { processMonitorCheck } = require('../services/checkProcessor');

const DEFAULT_POLL_INTERVAL_MS = 5000;
const DEFAULT_LOCK_DURATION_MS = 60000;
const DEFAULT_MAX_BATCH_SIZE = 5;

function createScheduler(options = {}) {
  const MonitorModel = options.MonitorModel || Monitor;
  const processor = options.processor || processMonitorCheck;
  const pollIntervalMs = options.pollIntervalMs || DEFAULT_POLL_INTERVAL_MS;
  const lockDurationMs = options.lockDurationMs || DEFAULT_LOCK_DURATION_MS;
  const maxBatchSize = options.maxBatchSize || DEFAULT_MAX_BATCH_SIZE;
  const now = options.now || (() => new Date());
  const logger = options.logger || console;

  let timer = null;
  let running = false;
  let stopped = true;
  let activeTickPromise = null;

  async function claimDueMonitor(currentTime) {
    const lockUntil = new Date(currentTime.getTime() + lockDurationMs);
    return MonitorModel.findOneAndUpdate(
      {
        isActive: true,
        nextCheckAt: { $lte: currentTime },
        $or: [{ lockedUntil: null }, { lockedUntil: { $lte: currentTime } }],
      },
      { $set: { lockedUntil: lockUntil } },
      {
        sort: { nextCheckAt: 1 },
        returnDocument: 'after',
      },
    );
  }

  async function releaseLockAfterError(monitor) {
    try {
      const retryAt = new Date(now().getTime() + Math.min(monitor.intervalSec || 60, 30) * 1000);
      await MonitorModel.findByIdAndUpdate(monitor._id, {
        $set: {
          lockedUntil: null,
          nextCheckAt: retryAt,
        },
      });
    } catch (releaseErr) {
      logger.error('Scheduler failed to release monitor lock:', releaseErr.message);
    }
  }

  async function runTick() {
    if (stopped || running) {
      return 0;
    }

    running = true;
    const tickPromise = (async () => {
      try {
        const claimed = [];
        for (let i = 0; i < maxBatchSize; i += 1) {
          if (stopped) break;
          const monitor = await claimDueMonitor(now());
          if (!monitor) break;
          claimed.push(monitor);
        }

        if (claimed.length === 0) {
          return 0;
        }

        await Promise.allSettled(
          claimed.map(async (monitor) => {
            try {
              await processor(monitor);
            } catch (err) {
              logger.error(
                `Monitor check processing failed for ${monitor._id}:`,
                err.message,
              );
              await releaseLockAfterError(monitor);
            }
          }),
        );

        return claimed.length;
      } catch (err) {
        logger.error('Scheduler tick failed:', err.message);
        return 0;
      } finally {
        running = false;
        activeTickPromise = null;
      }
    })();

    activeTickPromise = tickPromise;
    return tickPromise;
  }

  function start() {
    if (!stopped) {
      return;
    }
    stopped = false;
    timer = setInterval(() => {
      void runTick();
    }, pollIntervalMs);
    logger.log(`Monitoring scheduler started (interval: ${pollIntervalMs}ms)`);
    void runTick();
  }

  async function stop() {
    stopped = true;
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    if (activeTickPromise) {
      await activeTickPromise;
    }
    logger.log('Monitoring scheduler stopped');
  }

  function isRunning() {
    return !stopped;
  }

  return {
    start,
    stop,
    runTick,
    isRunning,
  };
}

module.exports = {
  createScheduler,
};
