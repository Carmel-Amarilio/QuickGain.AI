import 'dotenv/config';
import { signalAnalysisWorker } from './queues/workers/signal-analysis.worker.js';

// Mock job object
const mockJob = {
  id: 'test-123',
  data: {
    timestamp: new Date().toISOString(),
  },
} as any;

console.log('🧪 Testing signal analysis worker...\n');

signalAnalysisWorker(mockJob)
  .then(() => {
    console.log('\n✅ Signal analysis test completed successfully');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n❌ Signal analysis test failed:', error);
    console.error('Stack trace:', error.stack);
    process.exit(1);
  });
