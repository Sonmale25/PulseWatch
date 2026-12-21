function evaluateTransition(monitor, checkResult) {
  const previousState = monitor.state || 'unknown';
  const checkedAt = checkResult.checkedAt instanceof Date
    ? checkResult.checkedAt
    : new Date(checkResult.checkedAt);
  const failureThreshold = monitor.failureThreshold || 3;
  const recoveryThreshold = monitor.recoveryThreshold || 2;
  const intervalSec = monitor.intervalSec || 60;

  let consecutiveFailures = monitor.consecutiveFailures || 0;
  let consecutiveSuccesses = monitor.consecutiveSuccesses || 0;
  let streakStartedAt = monitor.streakStartedAt || null;
  let nextState = previousState;
  let incidentAction = null;

  if (checkResult.ok) {
    consecutiveFailures = 0;

    if (previousState === 'down') {
      consecutiveSuccesses += 1;
      if (consecutiveSuccesses === 1) {
        streakStartedAt = checkedAt;
      }

      if (consecutiveSuccesses >= recoveryThreshold) {
        nextState = 'up';
        incidentAction = 'resolve';
        streakStartedAt = checkedAt;
      }
    } else if (previousState === 'up') {
      consecutiveSuccesses += 1;
      if (!streakStartedAt) {
        streakStartedAt = checkedAt;
      }
    } else {
      // unknown -> up on first successful check
      consecutiveSuccesses = 1;
      nextState = 'up';
      streakStartedAt = checkedAt;
    }
  } else {
    consecutiveSuccesses = 0;
    consecutiveFailures += 1;

    if (previousState === 'down') {
      if (!streakStartedAt) {
        streakStartedAt = checkedAt;
      }
    } else {
      if (consecutiveFailures === 1) {
        streakStartedAt = checkedAt;
      }

      if (consecutiveFailures >= failureThreshold) {
        nextState = 'down';
        incidentAction = 'open';
        streakStartedAt = checkedAt;
      }
    }
  }

  const nextCheckAt = new Date(checkedAt.getTime() + intervalSec * 1000);

  return {
    previousState,
    nextState,
    incidentAction,
    updates: {
      state: nextState,
      consecutiveFailures,
      consecutiveSuccesses,
      streakStartedAt,
      lastCheckedAt: checkedAt,
      nextCheckAt,
      lockedUntil: null,
    },
  };
}

module.exports = {
  evaluateTransition,
};
