import 'dotenv/config';
import { TechnicalIndicators } from './technical-indicators.service.js';

// Configuration
const INDICATOR_CHANGE_THRESHOLD = parseFloat(
  process.env.INDICATOR_CHANGE_THRESHOLD || '15' // 15% change threshold
);
const SKIP_LLM_IF_NO_CHANGE = process.env.SKIP_LLM_IF_NO_CHANGE !== 'false';

export interface ChangeAnalysis {
  hasSignificantChange: boolean;
  changedIndicators: string[];
  changeScore: number; // 0-100, higher = more change
  details: {
    rsiChange?: number;
    macdSignChange?: boolean;
    emaCrossoverChange?: boolean;
    vwapDistanceChange?: number;
    bollingerBandwidthChange?: number;
  };
}

export class ChangeDetectorService {
  /**
   * Detect if there has been a significant change in technical indicators
   * Returns true if LLM analysis is warranted, false if we can skip it
   */
  hasSignificantChange(
    current: TechnicalIndicators,
    previous: TechnicalIndicators | null
  ): ChangeAnalysis {
    if (!SKIP_LLM_IF_NO_CHANGE || !previous) {
      // Skip detection disabled or no previous data
      return {
        hasSignificantChange: true,
        changedIndicators: ['no_previous_data'],
        changeScore: 100,
        details: {},
      };
    }

    const changedIndicators: string[] = [];
    const details: ChangeAnalysis['details'] = {};
    let changeScore = 0;

    // 1. Check RSI change (significant if > 5 points)
    if (current.rsi !== undefined && previous.rsi !== undefined) {
      const rsiChange = Math.abs(current.rsi - previous.rsi);
      details.rsiChange = rsiChange;

      if (rsiChange > 5) {
        changedIndicators.push('rsi');
        changeScore += Math.min(20, rsiChange * 2); // Up to 20 points
      }

      // Extra weight if crossing overbought/oversold thresholds
      if (
        (current.rsi > 70 && previous.rsi <= 70) ||
        (current.rsi < 30 && previous.rsi >= 30) ||
        (current.rsi <= 70 && previous.rsi > 70) ||
        (current.rsi >= 30 && previous.rsi < 30)
      ) {
        changedIndicators.push('rsi_threshold');
        changeScore += 15;
      }
    }

    // 2. Check MACD histogram sign change (bearish <-> bullish)
    if (current.macd && previous.macd) {
      const currentSign = current.macd.histogram > 0;
      const previousSign = previous.macd.histogram > 0;

      if (currentSign !== previousSign) {
        changedIndicators.push('macd_sign');
        details.macdSignChange = true;
        changeScore += 25; // High weight - momentum reversal
      } else {
        // Check histogram magnitude change
        const histogramChange = Math.abs(
          current.macd.histogram - previous.macd.histogram
        );
        if (histogramChange > 0.5) {
          // Arbitrary threshold
          changedIndicators.push('macd_histogram');
          changeScore += Math.min(15, histogramChange * 10);
        }
      }
    }

    // 3. Check EMA crossover change
    if (current.ema && previous.ema) {
      if (current.ema.crossover !== previous.ema.crossover) {
        changedIndicators.push('ema_crossover');
        details.emaCrossoverChange = true;
        changeScore += 20; // High weight - trend change
      }
    }

    // 4. Check VWAP distance change (significant if > 1%)
    if (
      current.vwapDistance !== undefined &&
      previous.vwapDistance !== undefined
    ) {
      const vwapChange = Math.abs(current.vwapDistance - previous.vwapDistance);
      details.vwapDistanceChange = vwapChange;

      if (vwapChange > 1) {
        changedIndicators.push('vwap_distance');
        changeScore += Math.min(10, vwapChange * 5);
      }

      // Extra weight if crossing VWAP (changing sides)
      if (
        (current.vwapDistance > 0 && previous.vwapDistance <= 0) ||
        (current.vwapDistance < 0 && previous.vwapDistance >= 0)
      ) {
        changedIndicators.push('vwap_cross');
        changeScore += 15;
      }
    }

    // 5. Check Bollinger Bands bandwidth change
    if (current.bollinger && previous.bollinger) {
      const bandwidthChange = Math.abs(
        current.bollinger.bandwidth - previous.bollinger.bandwidth
      );
      details.bollingerBandwidthChange = bandwidthChange;

      if (bandwidthChange > 1) {
        changedIndicators.push('bollinger_bandwidth');
        changeScore += Math.min(10, bandwidthChange * 3);
      }

      // Check if price crossed bands
      // (would need current price, skip for now)
    }

    // 6. Check volume spike (if present in current but not previous)
    if (current.volumeSpike && current.volumeSpike > 2) {
      changedIndicators.push('volume_spike');
      changeScore += 15;
    }

    // 7. Check gap (if significant)
    if (current.gapPct && Math.abs(current.gapPct) > 1) {
      changedIndicators.push('gap');
      changeScore += Math.min(15, Math.abs(current.gapPct) * 5);
    }

    // Normalize change score to 0-100
    changeScore = Math.min(100, changeScore);

    // Determine if change is significant (above threshold)
    const hasSignificantChange = changeScore >= INDICATOR_CHANGE_THRESHOLD;

    return {
      hasSignificantChange,
      changedIndicators,
      changeScore,
      details,
    };
  }

  /**
   * Compare composite scores from Stage A
   * Quick check before full indicator comparison
   */
  hasSignificantScoreChange(
    currentScore: number,
    previousScore: number | null
  ): boolean {
    if (!SKIP_LLM_IF_NO_CHANGE || previousScore === null) {
      return true;
    }

    // Significant if score changed by more than 10 points
    return Math.abs(currentScore - previousScore) > 10;
  }

  /**
   * Check if enough time has passed since last analysis
   * Even with no changes, analyze periodically
   */
  shouldAnalyzeDueToTime(lastAnalysisTime: Date | null): boolean {
    if (!lastAnalysisTime) return true;

    // Re-analyze at least once per day
    const hoursSinceLastAnalysis =
      (Date.now() - lastAnalysisTime.getTime()) / (1000 * 60 * 60);

    return hoursSinceLastAnalysis >= 24;
  }

  /**
   * Determine if LLM analysis should be performed
   * Combines multiple factors
   */
  shouldPerformLLMAnalysis(
    current: TechnicalIndicators,
    previous: TechnicalIndicators | null,
    lastAnalysisTime: Date | null
  ): {
    shouldAnalyze: boolean;
    reason: string;
    changeAnalysis: ChangeAnalysis;
  } {
    // Check time-based trigger first
    if (this.shouldAnalyzeDueToTime(lastAnalysisTime)) {
      return {
        shouldAnalyze: true,
        reason: 'time_threshold_exceeded',
        changeAnalysis: {
          hasSignificantChange: true,
          changedIndicators: [],
          changeScore: 0,
          details: {},
        },
      };
    }

    // Check for significant changes
    const changeAnalysis = this.hasSignificantChange(current, previous);

    if (changeAnalysis.hasSignificantChange) {
      return {
        shouldAnalyze: true,
        reason: `indicators_changed: ${changeAnalysis.changedIndicators.join(', ')}`,
        changeAnalysis,
      };
    }

    // No significant changes, skip LLM
    return {
      shouldAnalyze: false,
      reason: 'no_significant_change',
      changeAnalysis,
    };
  }

  /**
   * Get skip statistics
   * Useful for monitoring LLM call reduction
   */
  calculateSkipRate(analyzed: number, skipped: number): {
    totalEvaluations: number;
    analyzed: number;
    skipped: number;
    skipRate: number;
    estimatedCostSavings: number; // Estimated tokens saved
  } {
    const totalEvaluations = analyzed + skipped;
    const skipRate =
      totalEvaluations > 0 ? (skipped / totalEvaluations) * 100 : 0;

    // Assume ~550 tokens per LLM call
    const estimatedCostSavings = skipped * 550;

    return {
      totalEvaluations,
      analyzed,
      skipped,
      skipRate: parseFloat(skipRate.toFixed(2)),
      estimatedCostSavings,
    };
  }
}
