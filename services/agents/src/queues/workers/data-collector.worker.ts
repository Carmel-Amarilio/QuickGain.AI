import { Job } from 'bullmq';
import { marketScanner } from '../../services/market-scanner.service.js';
import { universeBuilderV2 } from '../../services/universe-builder-v2.service.js';

export async function dataCollectorWorker(job: Job) {
  console.log(`\n🤖 [DataCollector] Processing job ${job.id}`);
  console.log(`   Timestamp: ${job.data.timestamp}`);

  try {
    // Step 1: Rebuild universe periodically using V2 (News-first + Quote-wide)
    // Config: UNIVERSE_SCAN_INTERVAL_MINUTES (default: 15 min)
    const rebuildIntervalMs = parseInt(process.env.UNIVERSE_SCAN_INTERVAL_MINUTES || '15', 10) * 60 * 1000;

    let universe = await universeBuilderV2.getCurrentUniverse();
    const shouldRebuild = !universe ||
      (new Date().getTime() - universe.timestamp.getTime()) >= rebuildIntervalMs;

    if (shouldRebuild) {
      console.log('🔄 Rebuilding universe V2 (News-first + Quote-wide)...');
      universe = await universeBuilderV2.buildUniverse();
    } else {
      const ageMinutes = Math.floor((new Date().getTime() - universe.timestamp.getTime()) / 60000);
      const totalCount = universe.metrics.totalCount;
      const breakdown = `${universe.metrics.pinnedCount} pinned + ${universe.metrics.hotCount} hot`;
      console.log(`✅ Using cached universe (${ageMinutes} min old, ${totalCount} symbols: ${breakdown})`);
    }

    // Step 2: Run multi-tier market scan
    console.log('🔍 Running multi-tier market scan...');
    const scanSession = await marketScanner.scanUniverse();

    console.log(`✅ [DataCollector] Completed successfully`);
    console.log(`   Tier 1: ${scanSession.metrics.tier1Count} symbols`);
    console.log(`   Tier 2: ${scanSession.metrics.tier2Count} symbols`);
    console.log(`   LLM: ${scanSession.metrics.tier3LlmCount} symbols`);

    return {
      status: 'completed',
      sessionId: scanSession.sessionId,
      symbolsProcessed: scanSession.metrics.symbolsScannedTotal,
      tier1Count: scanSession.metrics.tier1Count,
      tier2Count: scanSession.metrics.tier2Count,
      tier3Count: scanSession.metrics.tier3LlmCount,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    console.error(`❌ [DataCollector] Error:`, error);
    throw error; // Will be retried by BullMQ
  }
}
