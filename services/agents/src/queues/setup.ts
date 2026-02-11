import { Worker } from 'bullmq';
import { getRedisConnection } from './redis.js';
import { dataCollectorWorker } from './workers/data-collector.worker.js';
import { signalAnalysisWorker } from './workers/signal-analysis.worker.js';
import { tradingDecisionWorker } from './workers/trading-decision.worker.js';
import { positionMonitorWorker } from './workers/position-monitor.worker.js';

export async function setupQueues() {
  const connection = await getRedisConnection();

  // Worker 1: Data Collector (fetches market data every 5 minutes)
  new Worker('collect-market-data', dataCollectorWorker, {
    connection,
    concurrency: 5,
  });

  // Worker 2: Signal Analysis (computes technical indicators + AI decisions every 5 minutes)
  new Worker('compute-signals', signalAnalysisWorker, {
    connection,
    concurrency: 3,
  });

  // Worker 3: Trading Decision (executes trades based on AI decisions every 1 minute)
  new Worker('execute-trades', tradingDecisionWorker, {
    connection,
    concurrency: 2,
  });

  // Worker 4: Position Monitor (checks stop-loss/take-profit every 1 minute)
  new Worker('monitor-positions', positionMonitorWorker, {
    connection,
    concurrency: 3,
  });

  console.log('✅ All 4 workers registered and listening');
}
