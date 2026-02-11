import 'dotenv/config';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

async function initializeDatabase() {
  console.log('🔧 Initializing database...');

  try {
    // 1. Create settings if not exist
    const settingsConfig = {
      max_open_positions: parseInt(process.env.MAX_OPEN_POSITIONS || '5'),
      max_position_size_pct: parseFloat(process.env.MAX_POSITION_SIZE_PCT || '15'),
      max_total_exposure_pct: parseFloat(process.env.MAX_TOTAL_EXPOSURE_PCT || '60'),
      default_stop_loss_pct: parseFloat(process.env.DEFAULT_STOP_LOSS_PCT || '2'),
      default_take_profit_pct: parseFloat(process.env.DEFAULT_TAKE_PROFIT_PCT || '4'),
      max_daily_loss_pct: parseFloat(process.env.MAX_DAILY_LOSS_PCT || '4'),
      is_trading_paused: false,
    };

    const existingSettings = await prisma.settings.findUnique({
      where: { key: 'trading_config' },
    });

    if (!existingSettings) {
      await prisma.settings.create({
        data: {
          key: 'trading_config',
          value: settingsConfig as any,
        },
      });

      console.log('✅ Settings created');
    } else {
      console.log('ℹ️  Settings already exist');
    }

    // 2. Create initial portfolio snapshot if not exist
    const existingSnapshot = await prisma.portfolioSnapshot.findFirst({
      orderBy: { timestamp: 'desc' },
    });

    if (!existingSnapshot) {
      const initialCapital = parseFloat(process.env.INITIAL_CAPITAL || '1000');

      await prisma.portfolioSnapshot.create({
        data: {
          timestamp: new Date(),
          equity: initialCapital,
          cash: initialCapital,
          exposure: 0,
          exposurePct: 0,
          openPositions: 0,
          dailyPnL: 0,
          dailyPnLPct: 0,
        },
      });

      console.log(`✅ Portfolio snapshot created with $${initialCapital.toFixed(2)}`);
    } else {
      console.log('ℹ️  Portfolio snapshot already exists');
    }

    // 3. Ensure symbols are in the database (from market data collection)
    const symbolCount = await prisma.symbol.count();
    console.log(`ℹ️  ${symbolCount} symbols in database`);

    console.log('✅ Database initialization complete');
  } catch (error) {
    console.error('❌ Database initialization failed:', error);
    throw error;
  } finally {
    await prisma.$disconnect();
  }
}

initializeDatabase();
