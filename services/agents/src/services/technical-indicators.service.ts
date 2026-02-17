import 'dotenv/config';

export interface OHLCV {
  timestamp: Date;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TechnicalIndicators {
  rsi?: number;
  macd?: {
    macd: number;
    signal: number;
    histogram: number;
  };
  ema?: {
    ema9: number;
    ema21: number;
    crossover?: 'BULLISH' | 'BEARISH';
  };
  vwap?: number;
  vwapDistance?: number;
  bollinger?: {
    upper: number;
    middle: number;
    lower: number;
    bandwidth: number;
  };
  volumeSpike?: number;
  gapPct?: number;

  // Quote-based micro-indicators (for free tier without candles)
  microIndicators?: {
    momentum_1m: number | null;
    momentum_5m: number | null;
    momentum_15m: number | null;
    rolling_high_15m: number | null;
    rolling_low_15m: number | null;
    breakout_pct: number | null;
    breakdown_pct: number | null;
    intraday_range_pct: number | null;
    data_quality: 'full' | 'partial' | 'insufficient';
    snapshots_count: number;
  };
  data_source?: 'candles' | 'quotes_only';  // Indicates which data source was used
}

export class TechnicalIndicatorsService {
  /**
   * Calculate RSI (Relative Strength Index)
   */
  calculateRSI(prices: number[], period: number = 14): number | undefined {
    if (prices.length < period + 1) return undefined;

    let gains = 0;
    let losses = 0;

    // Calculate initial average gain/loss
    for (let i = 1; i <= period; i++) {
      const change = prices[i] - prices[i - 1];
      if (change > 0) gains += change;
      else losses += Math.abs(change);
    }

    let avgGain = gains / period;
    let avgLoss = losses / period;

    // Calculate RSI using smoothed averages
    for (let i = period + 1; i < prices.length; i++) {
      const change = prices[i] - prices[i - 1];
      const gain = change > 0 ? change : 0;
      const loss = change < 0 ? Math.abs(change) : 0;

      avgGain = (avgGain * (period - 1) + gain) / period;
      avgLoss = (avgLoss * (period - 1) + loss) / period;
    }

    if (avgLoss === 0) return 100;
    const rs = avgGain / avgLoss;
    return 100 - (100 / (1 + rs));
  }

  /**
   * Calculate EMA (Exponential Moving Average)
   */
  calculateEMA(prices: number[], period: number): number | undefined {
    if (prices.length < period) return undefined;

    const multiplier = 2 / (period + 1);
    let ema = prices.slice(0, period).reduce((a, b) => a + b) / period;

    for (let i = period; i < prices.length; i++) {
      ema = (prices[i] - ema) * multiplier + ema;
    }

    return ema;
  }

  /**
   * Calculate MACD (Moving Average Convergence Divergence)
   */
  calculateMACD(prices: number[]): TechnicalIndicators['macd'] | undefined {
    const ema12 = this.calculateEMA(prices, 12);
    const ema26 = this.calculateEMA(prices, 26);

    if (!ema12 || !ema26) return undefined;

    const macdLine = ema12 - ema26;

    // Calculate signal line (9-period EMA of MACD)
    const macdValues: number[] = [];
    for (let i = 26; i <= prices.length; i++) {
      const slice = prices.slice(0, i);
      const e12 = this.calculateEMA(slice, 12);
      const e26 = this.calculateEMA(slice, 26);
      if (e12 && e26) macdValues.push(e12 - e26);
    }

    const signal = this.calculateEMA(macdValues, 9) || 0;
    const histogram = macdLine - signal;

    return {
      macd: macdLine,
      signal,
      histogram,
    };
  }

  /**
   * Calculate Bollinger Bands
   */
  calculateBollingerBands(
    prices: number[],
    period: number = 20,
    stdDev: number = 2
  ): TechnicalIndicators['bollinger'] | undefined {
    if (prices.length < period) return undefined;

    // Calculate SMA (middle band)
    const recentPrices = prices.slice(-period);
    const middle = recentPrices.reduce((a, b) => a + b) / period;

    // Calculate standard deviation
    const squaredDiffs = recentPrices.map(p => Math.pow(p - middle, 2));
    const variance = squaredDiffs.reduce((a, b) => a + b) / period;
    const std = Math.sqrt(variance);

    const upper = middle + (std * stdDev);
    const lower = middle - (std * stdDev);
    const bandwidth = ((upper - lower) / middle) * 100;

    return {
      upper,
      middle,
      lower,
      bandwidth,
    };
  }

  /**
   * Calculate VWAP (Volume Weighted Average Price)
   */
  calculateVWAP(bars: OHLCV[]): number | undefined {
    if (bars.length === 0) return undefined;

    let cumulativeTPV = 0; // Typical Price * Volume
    let cumulativeVolume = 0;

    for (const bar of bars) {
      const typicalPrice = (bar.high + bar.low + bar.close) / 3;
      cumulativeTPV += typicalPrice * bar.volume;
      cumulativeVolume += bar.volume;
    }

    if (cumulativeVolume === 0) return undefined;
    return cumulativeTPV / cumulativeVolume;
  }

  /**
   * Calculate all indicators for a symbol
   */
  calculateAll(bars: OHLCV[], currentPrice: number): TechnicalIndicators {
    const closePrices = bars.map(b => b.close);
    const volumes = bars.map(b => b.volume);

    const rsi = this.calculateRSI(closePrices);
    const macd = this.calculateMACD(closePrices);
    const ema9 = this.calculateEMA(closePrices, 9);
    const ema21 = this.calculateEMA(closePrices, 21);
    const bollinger = this.calculateBollingerBands(closePrices);
    const vwap = this.calculateVWAP(bars);

    // Determine EMA crossover
    let crossover: 'BULLISH' | 'BEARISH' | undefined;
    if (ema9 && ema21) {
      crossover = ema9 > ema21 ? 'BULLISH' : 'BEARISH';
    }

    // Calculate VWAP distance percentage
    let vwapDistance: number | undefined;
    if (vwap) {
      vwapDistance = ((currentPrice - vwap) / vwap) * 100;
    }

    // Calculate volume spike (current vs average)
    let volumeSpike: number | undefined;
    if (bars.length > 0 && volumes.length > 0) {
      const avgVolume = volumes.reduce((a, b) => a + b) / volumes.length;
      const currentVolume = bars[bars.length - 1].volume;
      if (avgVolume > 0) {
        volumeSpike = currentVolume / avgVolume;
      }
    }

    // Calculate gap percentage (today's open vs yesterday's close)
    let gapPct: number | undefined;
    if (bars.length >= 2) {
      const yesterdayClose = bars[bars.length - 2].close;
      const todayOpen = bars[bars.length - 1].open;
      gapPct = ((todayOpen - yesterdayClose) / yesterdayClose) * 100;
    }

    return {
      rsi,
      macd,
      ema: ema9 && ema21 ? { ema9, ema21, crossover } : undefined,
      vwap,
      vwapDistance,
      bollinger,
      volumeSpike,
      gapPct,
    };
  }

  /**
   * Score a signal based on technical indicators
   * Returns a score from 0-100 with much better differentiation
   */
  scoreSignal(indicators: TechnicalIndicators): number {
    let score = 0; // Start from 0, build up based on signals
    let strengthMultiplier = 1.0;

    // RSI contribution (0-30 points) - Stronger weight for extreme levels
    if (indicators.rsi) {
      if (indicators.rsi < 25) {
        score += 30; // Extremely oversold - very bullish
        strengthMultiplier *= 1.3;
      } else if (indicators.rsi < 35) {
        score += 22; // Oversold - bullish
        strengthMultiplier *= 1.15;
      } else if (indicators.rsi > 75) {
        score -= 15; // Extremely overbought - bearish
      } else if (indicators.rsi > 65) {
        score -= 8; // Overbought - slightly bearish
      } else if (indicators.rsi >= 45 && indicators.rsi <= 55) {
        score += 8; // Neutral momentum
      } else if (indicators.rsi >= 40 && indicators.rsi < 45) {
        score += 15; // Mild oversold - opportunity
      } else if (indicators.rsi > 55 && indicators.rsi <= 60) {
        score += 12; // Mild bullish momentum
      }
    }

    // MACD contribution (0-25 points) - Weighted by strength
    if (indicators.macd) {
      const histStrength = Math.abs(indicators.macd.histogram);
      if (indicators.macd.histogram > 0) {
        // Bullish momentum - scale with strength
        if (histStrength > 0.5) {
          score += 25;
          strengthMultiplier *= 1.2;
        } else if (histStrength > 0.2) {
          score += 18;
        } else {
          score += 10;
        }
      } else {
        // Bearish momentum
        if (histStrength > 0.5) {
          score -= 20;
        } else if (histStrength > 0.2) {
          score -= 12;
        } else {
          score -= 5;
        }
      }
    }

    // EMA crossover contribution (0-20 points)
    if (indicators.ema?.crossover === 'BULLISH') {
      score += 20;
      strengthMultiplier *= 1.15;
    } else if (indicators.ema?.crossover === 'BEARISH') {
      score -= 15;
    }

    // VWAP distance contribution (0-15 points)
    if (indicators.vwapDistance !== undefined && indicators.vwapDistance !== null) {
      if (indicators.vwapDistance < -3) {
        score += 15; // Well below VWAP - strong buy
      } else if (indicators.vwapDistance < -1.5) {
        score += 10; // Below VWAP - buy
      } else if (indicators.vwapDistance > 3) {
        score -= 12; // Well above VWAP - sell
      } else if (indicators.vwapDistance > 1.5) {
        score -= 7; // Above VWAP - slightly bearish
      }
    }

    // Bollinger bands contribution (0-15 points)
    if (indicators.bollinger) {
      const bandwidth = indicators.bollinger.bandwidth;
      if (bandwidth < 1.5) {
        score += 15; // Tight squeeze - potential breakout
        strengthMultiplier *= 1.2;
      } else if (bandwidth < 3) {
        score += 8; // Mild squeeze
      } else if (bandwidth > 12) {
        score -= 10; // Extremely wide - unstable
      } else if (bandwidth > 8) {
        score -= 5; // Wide bands - high volatility
      }
    }

    // Volume spike contribution (0-20 points) - Major signal
    if (indicators.volumeSpike !== undefined && indicators.volumeSpike !== null) {
      if (indicators.volumeSpike > 3) {
        score += 20; // Massive volume - very strong signal
        strengthMultiplier *= 1.25;
      } else if (indicators.volumeSpike > 2) {
        score += 12; // High volume
        strengthMultiplier *= 1.1;
      } else if (indicators.volumeSpike > 1.5) {
        score += 6; // Above average volume
      }
    }

    // Apply strength multiplier for aligned signals
    score = Math.floor(score * strengthMultiplier);

    // Normalize to 0-100 range with better distribution
    // Instead of clamping, use sigmoid-like transformation for scores outside normal range
    if (score < 0) {
      return Math.max(0, 50 + score); // Bearish scores: 0-50
    } else if (score > 100) {
      return Math.min(100, 50 + (score - 100) * 0.3 + 50); // Cap extreme bullish
    } else {
      return Math.max(0, Math.min(100, 50 + (score - 50) * 0.8)); // Normal range: centered around 50
    }
  }
}
