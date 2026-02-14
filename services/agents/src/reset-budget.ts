import 'dotenv/config';
import { BudgetManagerService } from './services/budget-manager.service.js';

const budgetManager = new BudgetManagerService();

console.log('📊 Checking current budget status...');

budgetManager.getCurrentUsage()
  .then(async (status) => {
    console.log('Current budget:', status);
    console.log(`\n🔄 Resetting daily budget...`);
    await budgetManager.resetDailyBudget();
    console.log('✅ Budget reset complete');

    const newStatus = await budgetManager.getCurrentUsage();
    console.log('New budget:', newStatus);
    process.exit(0);
  })
  .catch((error) => {
    console.error('❌ Error:', error);
    process.exit(1);
  });
