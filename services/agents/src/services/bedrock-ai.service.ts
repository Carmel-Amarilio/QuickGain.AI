import 'dotenv/config';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { AIDecision, AIDecisionSchema } from '@quickgain/shared';
import type { TechnicalIndicators } from './technical-indicators.service.js';
import { ApiTrackerService } from './api-tracker.service.js';
import { BudgetManagerService } from './budget-manager.service.js';

const client = new BedrockRuntimeClient({
  region: process.env.AWS_BEDROCK_REGION || 'us-east-1',
  credentials: {
    accessKeyId: process.env.AWS_ACCESS_KEY_ID!,
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY!,
  },
});

export interface AIContext {
  symbol: string;
  currentPrice: number;
  technicalIndicators: TechnicalIndicators;
  recentHeadlines?: Array<{ title: string; sentiment?: string }>;
  portfolioExposure: {
    currentExposurePct: number;
    openPositions: number;
    maxPositions: number;
    availableCapital: number;
  };
  riskLimits: {
    maxPositionSizePct: number;
    defaultStopLossPct: number;
    defaultTakeProfitPct: number;
  };
}

export class BedrockAIService {
  private budgetManager: BudgetManagerService;

  constructor() {
    this.budgetManager = new BudgetManagerService();
  }

  /**
   * Get trading decision from Amazon Nova Lite
   */
  async getDecision(context: AIContext): Promise<AIDecision> {
    // Check budget before making the call
    const canMakeCall = await this.budgetManager.canMakeCall(550); // Estimated tokens
    if (!canMakeCall) {
      console.warn(`⚠️  Budget exhausted, skipping LLM call for ${context.symbol}`);
      return this.getFallbackDecision(context, 'budget_exhausted');
    }

    const prompt = this.buildPrompt(context);

    try {
      const command = new InvokeModelCommand({
        modelId: 'amazon.nova-lite-v1:0',
        contentType: 'application/json',
        accept: 'application/json',
        body: JSON.stringify({
          messages: [
            {
              role: 'user',
              content: [
                {
                  text: prompt,
                },
              ],
            },
          ],
          inferenceConfig: {
            max_new_tokens: 500,
            temperature: 0.3, // Low temperature for consistent decisions
            top_p: 0.9,
          },
        }),
      });

      const response = await client.send(command);
      const responseBody = JSON.parse(new TextDecoder().decode(response.body));

      // Extract token usage from response
      const inputTokens = responseBody.usage?.inputTokens || 0;
      const outputTokens = responseBody.usage?.outputTokens || 0;
      const totalTokens = inputTokens + outputTokens;

      // Record token usage with budget manager
      await this.budgetManager.recordUsage(totalTokens);

      console.log(`💰 Tokens used: ${totalTokens} (input: ${inputTokens}, output: ${outputTokens})`);

      // Extract the JSON decision from the response
      const content = responseBody.output?.message?.content?.[0]?.text || '';
      const jsonMatch = content.match(/\{[\s\S]*\}/);

      if (!jsonMatch) {
        console.error('No JSON found in AI response:', content);
        return this.getFallbackDecision(context, 'invalid_response');
      }

      const decision = JSON.parse(jsonMatch[0]);
      const validated = AIDecisionSchema.parse(decision);

      console.log(`🤖 AI Decision for ${context.symbol}: ${validated.action} (confidence: ${validated.confidence})`);

      // Track API call with token info
      const scoreDisplay = context.technicalIndicators.data_source === 'quotes_only'
        ? `Momentum: ${context.technicalIndicators.microIndicators?.momentum_15m?.toFixed(1) ?? 'N/A'}%`
        : `RSI: ${context.technicalIndicators.rsi?.toFixed(0) ?? 'N/A'}`;

      await ApiTrackerService.logApiCall({
        apiName: 'AWS Bedrock',
        endpoint: '/invoke',
        method: 'POST',
        status: 'success',
        requestSummary: `Analyze ${context.symbol} (${scoreDisplay})`,
        responseSummary: `${validated.action}, Confidence: ${(validated.confidence * 100).toFixed(0)}%, Tokens: ${totalTokens}`,
        decision: `${validated.action} - ${(validated.confidence * 100).toFixed(0)}% confidence`,
      });

      return validated;
    } catch (error) {
      console.error(`❌ AI decision error for ${context.symbol}:`, error);

      // Track failed API call
      await ApiTrackerService.logApiCall({
        apiName: 'AWS Bedrock',
        endpoint: '/invoke',
        method: 'POST',
        status: 'error',
        requestSummary: `Analyze ${context.symbol}`,
        responseSummary: 'Request failed',
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
      });

      return this.getFallbackDecision(context, 'api_error');
    }
  }

  /**
   * Build the prompt for the AI agent
   */
  private buildPrompt(context: AIContext): string {
    const { symbol, currentPrice, technicalIndicators, recentHeadlines, portfolioExposure, riskLimits } = context;

    // Check if we're in quote-only mode (no candles available)
    const isQuoteOnlyMode = technicalIndicators.data_source === 'quotes_only';
    const micro = technicalIndicators.microIndicators;

    let technicalSection = '';

    if (isQuoteOnlyMode && micro) {
      // Quote-only mode: Show micro-indicators instead of RSI/MACD
      technicalSection = `**⚠️ QUOTE-ONLY MODE (No historical candles available)**

**Micro-Indicators (from real-time quote snapshots):**
- Momentum (1m): ${micro.momentum_1m !== null ? micro.momentum_1m.toFixed(2) + '%' : 'N/A'}
- Momentum (5m): ${micro.momentum_5m !== null ? micro.momentum_5m.toFixed(2) + '%' : 'N/A'}
- Momentum (15m): ${micro.momentum_15m !== null ? micro.momentum_15m.toFixed(2) + '%' : 'N/A'}
- Rolling High (15m): ${micro.rolling_high_15m !== null ? '$' + micro.rolling_high_15m.toFixed(2) : 'N/A'}
- Rolling Low (15m): ${micro.rolling_low_15m !== null ? '$' + micro.rolling_low_15m.toFixed(2) : 'N/A'}
- Breakout %: ${micro.breakout_pct !== null ? micro.breakout_pct.toFixed(2) + '%' : 'N/A'} ${micro.breakout_pct && micro.breakout_pct > 0 ? '(Breaking above high ⬆️)' : micro.breakout_pct && micro.breakout_pct < -1 ? '(Below high ⬇️)' : ''}
- Breakdown %: ${micro.breakdown_pct !== null ? micro.breakdown_pct.toFixed(2) + '%' : 'N/A'} ${micro.breakdown_pct && micro.breakdown_pct < 0 ? '(Breaking below low ⬇️)' : micro.breakdown_pct && micro.breakdown_pct > 1 ? '(Above low ⬆️)' : ''}
- Intraday Range: ${micro.intraday_range_pct !== null ? micro.intraday_range_pct.toFixed(2) + '%' : 'N/A'}
- Data Quality: ${micro.data_quality} (${micro.snapshots_count} snapshots)

**Note:** We are operating in quote-only mode (free tier). Decide based on momentum, breakouts, news, and risk rules. No RSI/MACD available.`;
    } else {
      // Full candles mode: Show traditional indicators
      technicalSection = `**Technical Indicators:**
- RSI: ${technicalIndicators.rsi?.toFixed(2) ?? 'N/A'} ${technicalIndicators.rsi ? (technicalIndicators.rsi < 30 ? '(Oversold 📉)' : technicalIndicators.rsi > 70 ? '(Overbought 📈)' : '(Neutral)') : ''}
- MACD: ${technicalIndicators.macd ? `MACD=${technicalIndicators.macd.macd.toFixed(2)}, Signal=${technicalIndicators.macd.signal.toFixed(2)}, Histogram=${technicalIndicators.macd.histogram.toFixed(2)}` : 'N/A'}
- EMA: ${technicalIndicators.ema ? `EMA9=${technicalIndicators.ema.ema9.toFixed(2)}, EMA21=${technicalIndicators.ema.ema21.toFixed(2)} (${technicalIndicators.ema.crossover})` : 'N/A'}
- VWAP Distance: ${technicalIndicators.vwapDistance?.toFixed(2) ?? 'N/A'}%
- Bollinger Bandwidth: ${technicalIndicators.bollinger?.bandwidth.toFixed(2) ?? 'N/A'}%
- Volume Spike: ${technicalIndicators.volumeSpike?.toFixed(2) ?? 'N/A'}x
- Gap: ${technicalIndicators.gapPct?.toFixed(2) ?? 'N/A'}%`;
    }

    return `You are a conservative quantitative trading assistant analyzing ${symbol} stock.

**Current Market Data:**
- Symbol: ${symbol}
- Current Price: $${currentPrice.toFixed(2)}

${technicalSection}

**Recent News:**
${recentHeadlines && recentHeadlines.length > 0 ? recentHeadlines.map(h => `- ${h.title}`).join('\n') : '- No recent news'}

**Portfolio Context:**
- Current Exposure: ${portfolioExposure.currentExposurePct.toFixed(1)}%
- Open Positions: ${portfolioExposure.openPositions}/${portfolioExposure.maxPositions}
- Available Capital: $${portfolioExposure.availableCapital.toFixed(2)}

**Risk Parameters:**
- Max Position Size: ${riskLimits.maxPositionSizePct}%
- Default Stop Loss: ${riskLimits.defaultStopLossPct}%
- Default Take Profit: ${riskLimits.defaultTakeProfitPct}%

**Your Task:**
Analyze the above data and provide a trading decision. Be conservative and prioritize capital preservation.

**Output ONLY valid JSON in this exact format:**
{
  "action": "BUY" | "SELL" | "HOLD",
  "confidence": 0.0-1.0,
  "rationale": "Brief explanation (max 100 words)",
  "stop_loss_pct": 2.0,
  "take_profit_pct": 4.0
}

**Decision Rules:**
- BUY only if multiple indicators align bullishly AND confidence > 0.6
- SELL if you detect strong bearish signals or overbought conditions
- HOLD if signals are mixed or confidence < 0.6
- Adjust stop_loss_pct (1-5%) and take_profit_pct (2-10%) based on volatility
- Consider news sentiment if available

Respond with JSON only:`;
  }

  /**
   * Fallback decision when AI fails
   */
  private getFallbackDecision(context: AIContext, reason: string = 'unknown'): AIDecision {
    const reasonMessages: Record<string, string> = {
      budget_exhausted: 'Daily LLM budget exhausted. Defaulting to HOLD for safety.',
      invalid_response: 'AI returned invalid response. Defaulting to HOLD for safety.',
      api_error: 'AI service error occurred. Defaulting to HOLD for safety.',
      unknown: 'AI service unavailable. Defaulting to HOLD for safety.',
    };

    return {
      action: 'HOLD',
      confidence: 0.5,
      rationale: reasonMessages[reason] || reasonMessages.unknown,
      stop_loss_pct: context.riskLimits.defaultStopLossPct,
      take_profit_pct: context.riskLimits.defaultTakeProfitPct,
    };
  }
}
