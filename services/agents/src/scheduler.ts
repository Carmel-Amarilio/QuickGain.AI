import { Queue } from 'bullmq';
import { getRedisConnection } from './queues/redis.js';

const DATA_COLLECTION_INTERVAL_MS = 5 * 60 * 1000; // 5 minutes
const TRADING_INTERVAL_MS = 1 * 60 * 1000; // 1 minute

export async function startScheduler() {
  const connection = await getRedisConnection();

  const dataCollectorQueue = new Queue('collect-market-data', { connection });
  const signalAnalysisQueue = new Queue('compute-signals', { connection });
  const tradingDecisionQueue = new Queue('execute-trades', { connection });
  const positionMonitorQueue = new Queue('monitor-positions', { connection });

  console.log('📅 Scheduler: Starting market hours controller');

  // Schedule 1: Data collection + signal analysis (every 5 minutes)
  setInterval(async () => {
    const now = new Date();
    const isMarketHours = checkMarketHours(now);

    if (isMarketHours) {
      console.log(`⏰ [${now.toISOString()}] Market hours - collecting data & analyzing signals`);

      // Step 1: Collect market data
      await dataCollectorQueue.add('collect', {
        timestamp: now.toISOString(),
      });

      // Step 2: Compute signals (technical indicators + AI decisions)
      await signalAnalysisQueue.add('analyze', {
        timestamp: now.toISOString(),
      });
    }
  }, DATA_COLLECTION_INTERVAL_MS);

  // Schedule 2: Trading decisions + position monitoring (every 1 minute)
  setInterval(async () => {
    const now = new Date();
    const isMarketHours = checkMarketHours(now);

    if (isMarketHours) {
      console.log(`⏰ [${now.toISOString()}] Executing trades & monitoring positions`);

      // Step 3: Execute trades based on AI decisions
      await tradingDecisionQueue.add('execute', {
        timestamp: now.toISOString(),
      });

      // Step 4: Monitor open positions for stop-loss/take-profit triggers
      await positionMonitorQueue.add('monitor', {
        timestamp: now.toISOString(),
      });
    }
  }, TRADING_INTERVAL_MS);

  // Trigger initial run immediately (for testing)
  const now = new Date();
  console.log('🚀 Triggering initial pipeline run...');
  await dataCollectorQueue.add('collect', { timestamp: now.toISOString() });
  await signalAnalysisQueue.add('analyze', { timestamp: now.toISOString() });
  await tradingDecisionQueue.add('execute', { timestamp: now.toISOString() });
  await positionMonitorQueue.add('monitor', { timestamp: now.toISOString() });
}

function checkMarketHours(date: Date): boolean {
  // Temporarily disabled for testing - always return true
  // TODO: Use proper US Eastern Time timezone checking
  return true;

  /* Original code - disabled
  const day = date.getDay();
  // 0 = Sunday, 6 = Saturday
  if (day === 0 || day === 6) {
    return false;
  }

  // Simplified - should use proper timezone library
  // US Market hours: 9:30 AM - 4:00 PM ET
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const time = hours * 60 + minutes;

  const marketOpen = 9 * 60 + 30; // 9:30 AM
  const marketClose = 16 * 60; // 4:00 PM

  return time >= marketOpen && time < marketClose;
  */
}
