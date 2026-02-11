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
   * Returns a score from 0-100
   */
  scoreSignal(indicators: TechnicalIndicators): number {
    let score = 50; // Start neutral

    // RSI contribution (oversold = bullish, overbought = bearish)
    if (indicators.rsi) {
      if (indicators.rsi < 30) score += 15; // Oversold
      else if (indicators.rsi > 70) score -= 15; // Overbought
      else if (indicators.rsi >= 40 && indicators.rsi <= 60) score += 5; // Neutral zone
    }

    // MACD contribution
    if (indicators.macd) {
      if (indicators.macd.histogram > 0) score += 10; // Bullish momentum
      else score -= 10; // Bearish momentum
    }

    // EMA crossover contribution
    if (indicators.ema?.crossover === 'BULLISH') score += 10;
    else if (indicators.ema?.crossover === 'BEARISH') score -= 10;

    // VWAP distance contribution
    if (indicators.vwapDistance) {
      if (indicators.vwapDistance < -2) score += 10; // Below VWAP = potential buy
      else if (indicators.vwapDistance > 2) score -= 10; // Above VWAP = potential sell
    }

    // Bollinger bands contribution
    if (indicators.bollinger) {
      const bandwidth = indicators.bollinger.bandwidth;
      if (bandwidth < 2) score += 5; // Squeeze = potential breakout
      else if (bandwidth > 10) score -= 5; // Wide bands = high volatility
    }

    // Volume spike contribution
    if (indicators.volumeSpike) {
      if (indicators.volumeSpike > 2) score += 10; // High volume = strong signal
    }

    // Clamp score between 0 and 100
    return Math.max(0, Math.min(100, score));
  }
}
