import 'dotenv/config';
import { setupQueues } from './queues/setup.js';
import { startScheduler } from './scheduler.js';

async function main() {
  console.log('🤖 QuickGain AI Agent Runner starting...');

  try {
    // Setup BullMQ queues and workers
    await setupQueues();
    console.log('✅ Queues initialized');

    // Start the scheduler (market hours controller)
    await startScheduler();
    console.log('✅ Scheduler started');

    console.log('🚀 Agent Runner is operational');
  } catch (error) {
    console.error('❌ Failed to start Agent Runner:', error);
    process.exit(1);
  }
}

// Handle shutdown gracefully
process.on('SIGTERM', () => {
  console.log('👋 SIGTERM received, shutting down gracefully...');
  process.exit(0);
});

process.on('SIGINT', () => {
  console.log('👋 SIGINT received, shutting down gracefully...');
  process.exit(0);
});

main();
