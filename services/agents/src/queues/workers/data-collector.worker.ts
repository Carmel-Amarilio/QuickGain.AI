import { Job } from 'bullmq';
import { MarketDataService } from '../../services/market-data.service.js';

const marketDataService = new MarketDataService();

export async function dataCollectorWorker(job: Job) {
  console.log(`\n🤖 [DataCollector] Processing job ${job.id}`);
  console.log(`   Timestamp: ${job.data.timestamp}`);

  try {
    // Step 1: Collect current market data (quotes)
    const symbolsProcessed = await marketDataService.collectMarketData();

    // Step 2: Collect news (reduced frequency - only once per hour)
    // Only fetch news for top 3 stocks to save API calls
    let newsCollected = 0;
    if (job.attemptsMade % 12 === 0) {
      // Every 12th run = once per hour (12 * 5min = 60min)
      newsCollected = await marketDataService.collectNews(3); // Only top 3 stocks
    }

    console.log(`✅ [DataCollector] Completed successfully`);

    return {
      status: 'completed',
      symbolsProcessed,
      newsCollected,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    console.error(`❌ [DataCollector] Error:`, error);
    throw error; // Will be retried by BullMQ
  }
}
