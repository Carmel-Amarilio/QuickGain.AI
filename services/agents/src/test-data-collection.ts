#!/usr/bin/env tsx
import { config } from 'dotenv';

// Load .env from current directory
config();

import { MarketDataService } from './services/market-data.service.js';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const marketData = new MarketDataService();

async function main() {
  console.log('🚀 QuickGain AI - Data Collection Test\n');

  try {
    // Step 1: Initialize stock universe
    console.log('Step 1: Initializing stock universe...');
    await marketData.initializeUniverse();
    console.log('');

    // Step 2: Collect current market data
    console.log('Step 2: Collecting real-time market data...');
    const symbolsProcessed = await marketData.collectMarketData();
    console.log('');

    // Step 3: Show what we collected
    console.log('Step 3: Fetching stored data...');
    const latestBars = await prisma.marketBar.findMany({
      take: 10,
      orderBy: { timestamp: 'desc' },
      include: { symbol: true },
    });

    console.log('\n📊 Latest Market Data:');
    console.log('─'.repeat(80));
    latestBars.forEach(bar => {
      const change = ((bar.close - bar.open) / bar.open) * 100;
      const changeSymbol = change > 0 ? '📈' : change < 0 ? '📉' : '➡️';
      console.log(
        `${changeSymbol} ${bar.symbol.symbol.padEnd(6)} | ` +
        `$${bar.close.toFixed(2).padStart(8)} | ` +
        `${change > 0 ? '+' : ''}${change.toFixed(2)}% | ` +
        `H: $${bar.high.toFixed(2)} L: $${bar.low.toFixed(2)}`
      );
    });
    console.log('─'.repeat(80));

    // Step 4: Summary
    const totalBars = await prisma.marketBar.count();
    const totalSymbols = await prisma.symbol.count({ where: { isActive: true } });

    console.log('\n✅ Data Collection Summary:');
    console.log(`   Symbols tracked: ${totalSymbols}`);
    console.log(`   Market bars stored: ${totalBars}`);
    console.log(`   Latest collection: ${symbolsProcessed} symbols`);

    console.log('\n🎉 Test completed successfully!');
    console.log('\nNext steps:');
    console.log('  1. Start the agent runner: pnpm --filter @quickgain/agents dev');
    console.log('  2. Start the backend: pnpm --filter @quickgain/backend dev');
    console.log('  3. View data in dashboard: http://localhost:8080\n');

  } catch (error) {
    console.error('❌ Test failed:', error);
    process.exit(1);
  } finally {
    await prisma.$disconnect();
  }
}

main();
