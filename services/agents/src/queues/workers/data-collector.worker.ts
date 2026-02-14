import { Job } from 'bullmq';
import { marketScanner } from '../../services/market-scanner.service.js';
import { universeBuilder } from '../../services/universe-builder.service.js';

export async function dataCollectorWorker(job: Job) {
  console.log(`\n🤖 [DataCollector] Processing job ${job.id}`);
  console.log(`   Timestamp: ${job.data.timestamp}`);

  try {
    // Step 1: Rebuild universe periodically (hot symbol discovery)
    // Config: UNIVERSE_SCAN_INTERVAL_MINUTES (default: 15 min)
    const rebuildIntervalMs = parseInt(process.env.UNIVERSE_SCAN_INTERVAL_MINUTES || '15', 10) * 60 * 1000;

    let universe = await universeBuilder.getCurrentUniverse();
    const shouldRebuild = !universe ||
      (new Date().getTime() - universe.timestamp.getTime()) >= rebuildIntervalMs;

    if (shouldRebuild) {
      console.log('🔄 Rebuilding universe (discovering hot symbols)...');
      await universeBuilder.buildUniverse();
      universe = await universeBuilder.getCurrentUniverse();
    } else {
      const ageMinutes = Math.floor((new Date().getTime() - universe.timestamp.getTime()) / 60000);
      console.log(`✅ Using cached universe (${ageMinutes} min old, ${universe.totalSymbols} symbols)`);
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
