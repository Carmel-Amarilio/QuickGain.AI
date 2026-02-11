import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { SettingsService } from './settings.service.js';

const prisma = new PrismaClient();
const settingsService = new SettingsService();

export interface RiskCheckResult {
  approved: boolean;
  reason?: string;
  adjustedQuantity?: number;
}

export interface TradeRequest {
  symbol: string;
  action: 'BUY' | 'SELL';
  quantity: number;
  price: number;
  stopLossPct: number;
  takeProfitPct: number;
}

export class RiskManagerService {
  /**
   * Validate a trade request against all risk limits
   */
  async validateTrade(request: TradeRequest): Promise<RiskCheckResult> {
    // 1. Check if trading is paused (circuit breaker)
    const circuitBreakerCheck = await this.checkCircuitBreaker();
    if (!circuitBreakerCheck.approved) {
      return circuitBreakerCheck;
    }

    // 2. Check position limits
    const positionLimitCheck = await this.checkPositionLimits(request);
    if (!positionLimitCheck.approved) {
      return positionLimitCheck;
    }

    // 3. Check position size
    const positionSizeCheck = await this.checkPositionSize(request);
    if (!positionSizeCheck.approved) {
      return positionSizeCheck;
    }

    // 4. Check total portfolio exposure
    const exposureCheck = await this.checkTotalExposure(request);
    if (!exposureCheck.approved) {
      return exposureCheck;
    }

    // 5. Check daily loss limit
    const dailyLossCheck = await this.checkDailyLoss();
    if (!dailyLossCheck.approved) {
      return dailyLossCheck;
    }

    // 6. Validate stop-loss and take-profit
    const stopLossCheck = this.validateStopLoss(request.stopLossPct);
    if (!stopLossCheck.approved) {
      return stopLossCheck;
    }

    return { approved: true };
  }

  /**
   * Check if circuit breaker is tripped (trading paused)
   */
  private async checkCircuitBreaker(): Promise<RiskCheckResult> {
    const config = await settingsService.getTradingConfig();

    if (config.is_trading_paused) {
      return {
        approved: false,
        reason: 'Circuit breaker tripped - trading is paused',
      };
    }

    return { approved: true };
  }

  /**
   * Check if we can open another position
   */
  private async checkPositionLimits(request: TradeRequest): Promise<RiskCheckResult> {
    if (request.action !== 'BUY') {
      return { approved: true }; // Only check for new positions
    }

    const openPositions = await prisma.position.count({
      where: { status: 'OPEN' },
    });

    const config = await settingsService.getTradingConfig();
    const maxPositions = config.max_open_positions;

    if (openPositions >= maxPositions) {
      return {
        approved: false,
        reason: `Maximum open positions reached (${openPositions}/${maxPositions})`,
      };
    }

    return { approved: true };
  }

  /**
   * Check if position size is within limits
   */
  private async checkPositionSize(request: TradeRequest): Promise<RiskCheckResult> {
    const portfolio = await prisma.portfolio.findFirst({
      orderBy: { last_updated: 'desc' },
    });

    const totalEquity = portfolio?.total_equity.toNumber() ?? parseFloat(process.env.INITIAL_CAPITAL || '100000');
    const positionValue = request.quantity * request.price;
    const positionSizePct = (positionValue / totalEquity) * 100;

    const config = await settingsService.getTradingConfig();
    const maxPositionSizePct = config.max_position_size_pct;

    if (positionSizePct > maxPositionSizePct) {
      // Calculate adjusted quantity to stay within limit
      const maxPositionValue = (maxPositionSizePct / 100) * totalEquity;
      const adjustedQuantity = Math.floor(maxPositionValue / request.price);

      return {
        approved: false,
        reason: `Position size ${positionSizePct.toFixed(1)}% exceeds max ${maxPositionSizePct}%`,
        adjustedQuantity,
      };
    }

    return { approved: true };
  }

  /**
   * Check if total portfolio exposure is within limits
   */
  private async checkTotalExposure(request: TradeRequest): Promise<RiskCheckResult> {
    if (request.action !== 'BUY') {
      return { approved: true }; // Only check for new positions
    }

    const portfolio = await prisma.portfolio.findFirst({
      orderBy: { last_updated: 'desc' },
    });

    const totalEquity = portfolio?.total_equity.toNumber() ?? parseFloat(process.env.INITIAL_CAPITAL || '100000');
    const currentPositionsValue = portfolio?.positions_value.toNumber() ?? 0;
    const newPositionValue = request.quantity * request.price;
    const totalExposureValue = currentPositionsValue + newPositionValue;
    const totalExposurePct = (totalExposureValue / totalEquity) * 100;

    const config = await settingsService.getTradingConfig();
    const maxTotalExposurePct = config.max_total_exposure_pct;

    if (totalExposurePct > maxTotalExposurePct) {
      return {
        approved: false,
        reason: `Total exposure ${totalExposurePct.toFixed(1)}% would exceed max ${maxTotalExposurePct}%`,
      };
    }

    return { approved: true };
  }

  /**
   * Check if daily loss limit has been breached
   */
  private async checkDailyLoss(): Promise<RiskCheckResult> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    // Get all closed trades from today
    const todayTrades = await prisma.trade.findMany({
      where: {
        exit_timestamp: {
          gte: today,
        },
      },
      select: { realized_pnl: true },
    });

    const totalDailyPnL = todayTrades.reduce((sum, trade) => sum + trade.realized_pnl.toNumber(), 0);

    // Get portfolio context
    const portfolio = await prisma.portfolio.findFirst({
      orderBy: { last_updated: 'desc' },
    });

    const totalEquity = portfolio?.total_equity.toNumber() ?? parseFloat(process.env.INITIAL_CAPITAL || '100000');
    const dailyLossPct = (Math.abs(totalDailyPnL) / totalEquity) * 100;

    const config = await settingsService.getTradingConfig();
    const maxDailyLossPct = config.max_daily_loss_pct;

    if (totalDailyPnL < 0 && dailyLossPct >= maxDailyLossPct) {
      // Trip circuit breaker
      await settingsService.pauseTrading();

      return {
        approved: false,
        reason: `Daily loss limit reached: ${dailyLossPct.toFixed(2)}% (max ${maxDailyLossPct}%). Trading paused.`,
      };
    }

    return { approved: true };
  }

  /**
   * Validate stop-loss percentage is reasonable
   */
  private validateStopLoss(stopLossPct: number): RiskCheckResult {
    if (stopLossPct < 0.5 || stopLossPct > 10) {
      return {
        approved: false,
        reason: `Stop-loss ${stopLossPct}% is outside acceptable range (0.5% - 10%)`,
      };
    }

    return { approved: true };
  }

  /**
   * Calculate optimal position size using Kelly Criterion (simplified)
   * Returns quantity based on win rate and risk/reward ratio
   */
  async calculateOptimalPositionSize(
    symbol: string,
    price: number,
    stopLossPct: number,
    takeProfitPct: number
  ): Promise<number> {
    // Get historical win rate for this symbol (last 20 trades)
    const recentTrades = await prisma.trade.findMany({
      where: { symbol },
      orderBy: { exit_timestamp: 'desc' },
      take: 20,
    });

    if (recentTrades.length < 5) {
      // Not enough history, use conservative position sizing
      return this.calculateConservativeSize(price);
    }

    const wins = recentTrades.filter((t) => t.realized_pnl.toNumber() > 0).length;
    const winRate = wins / recentTrades.length;
    const riskRewardRatio = takeProfitPct / stopLossPct;

    // Simplified Kelly: f = (winRate * riskRewardRatio - (1 - winRate)) / riskRewardRatio
    let kellyPct = (winRate * riskRewardRatio - (1 - winRate)) / riskRewardRatio;

    // Use fractional Kelly (25% of full Kelly for safety)
    kellyPct = Math.max(0, Math.min(kellyPct * 0.25, 0.15)); // Cap at 15% equity

    const portfolio = await prisma.portfolio.findFirst({
      orderBy: { last_updated: 'desc' },
    });

    const totalEquity = portfolio?.total_equity.toNumber() ?? parseFloat(process.env.INITIAL_CAPITAL || '100000');
    const positionValue = totalEquity * kellyPct;
    const quantity = Math.floor(positionValue / price);

    console.log(`📊 Kelly sizing for ${symbol}: winRate=${(winRate * 100).toFixed(0)}%, kelly=${(kellyPct * 100).toFixed(1)}%, qty=${quantity}`);

    return quantity;
  }

  /**
   * Calculate conservative position size (fallback)
   */
  private async calculateConservativeSize(price: number): Promise<number> {
    const portfolio = await prisma.portfolio.findFirst({
      orderBy: { last_updated: 'desc' },
    });

    const totalEquity = portfolio?.total_equity.toNumber() ?? parseFloat(process.env.INITIAL_CAPITAL || '100000');
    const config = await settingsService.getTradingConfig();
    const maxPositionSizePct = config.max_position_size_pct;

    // Use 50% of max position size for conservative sizing
    const conservativePct = maxPositionSizePct * 0.5;
    const positionValue = (conservativePct / 100) * totalEquity;
    const quantity = Math.floor(positionValue / price);

    return quantity;
  }
}
