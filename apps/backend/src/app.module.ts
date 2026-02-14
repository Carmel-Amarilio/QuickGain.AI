import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { BullModule } from '@nestjs/bullmq';
import { PrismaModule } from './common/prisma/prisma.module';
import { HealthModule } from './modules/health/health.module';
import { PortfolioModule } from './modules/portfolio/portfolio.module';
import { TradingModule } from './modules/trading/trading.module';
import { SignalsModule } from './modules/signals/signals.module';
import { SymbolsModule } from './modules/symbols/symbols.module';
import { ActivityModule } from './modules/activity/activity.module';
import { AnalysisModule } from './modules/analysis/analysis.module';
import { SettingsModule } from './modules/settings/settings.module';
import { UniverseModule } from './modules/universe/universe.module';
import { PositionsModule } from './modules/positions/positions.module';
import { TradesModule } from './modules/trades/trades.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: '.env',
    }),
    BullModule.forRoot({
      connection: {
        host: process.env.REDIS_HOST || 'localhost',
        port: parseInt(process.env.REDIS_PORT || '6379'),
      },
    }),
    PrismaModule,
    HealthModule,
    PortfolioModule,
    TradingModule,
    SignalsModule,
    SymbolsModule,
    ActivityModule,
    AnalysisModule,
    SettingsModule,
    UniverseModule,
    PositionsModule,
    TradesModule,
  ],
})
export class AppModule {}
