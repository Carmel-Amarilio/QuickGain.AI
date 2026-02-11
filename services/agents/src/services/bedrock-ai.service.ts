import 'dotenv/config';
import { BedrockRuntimeClient, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { AIDecision, AIDecisionSchema } from '@quickgain/shared';
import type { TechnicalIndicators } from './technical-indicators.service.js';
import { ApiTrackerService } from './api-tracker.service.js';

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
  /**
   * Get trading decision from Amazon Nova Lite
   */
  async getDecision(context: AIContext): Promise<AIDecision> {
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

      // Extract the JSON decision from the response
      const content = responseBody.output?.message?.content?.[0]?.text || '';
      const jsonMatch = content.match(/\{[\s\S]*\}/);

      if (!jsonMatch) {
        console.error('No JSON found in AI response:', content);
        return this.getFallbackDecision(context);
      }

      const decision = JSON.parse(jsonMatch[0]);
      const validated = AIDecisionSchema.parse(decision);

      console.log(`🤖 AI Decision for ${context.symbol}: ${validated.action} (confidence: ${validated.confidence})`);

      // Track API call
      await ApiTrackerService.logApiCall({
        apiName: 'AWS Bedrock',
        endpoint: '/invoke',
        method: 'POST',
        status: 'success',
        requestSummary: `Analyze ${context.symbol} (Score: ${context.technicalIndicators.rsi?.toFixed(0) ?? 'N/A'})`,
        responseSummary: `${validated.action}, Confidence: ${(validated.confidence * 100).toFixed(0)}%`,
        decision: validated.action === 'HOLD' ? 'No trade - ' + validated.rationale.substring(0, 50) : `Execute ${validated.action}`,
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

      return this.getFallbackDecision(context);
    }
  }

  /**
   * Build the prompt for the AI agent
   */
  private buildPrompt(context: AIContext): string {
    const { symbol, currentPrice, technicalIndicators, recentHeadlines, portfolioExposure, riskLimits } = context;

    return `You are a conservative quantitative trading assistant analyzing ${symbol} stock.

**Current Market Data:**
- Symbol: ${symbol}
- Current Price: $${currentPrice.toFixed(2)}

**Technical Indicators:**
- RSI: ${technicalIndicators.rsi?.toFixed(2) ?? 'N/A'} ${technicalIndicators.rsi ? (technicalIndicators.rsi < 30 ? '(Oversold 📉)' : technicalIndicators.rsi > 70 ? '(Overbought 📈)' : '(Neutral)') : ''}
- MACD: ${technicalIndicators.macd ? `MACD=${technicalIndicators.macd.macd.toFixed(2)}, Signal=${technicalIndicators.macd.signal.toFixed(2)}, Histogram=${technicalIndicators.macd.histogram.toFixed(2)}` : 'N/A'}
- EMA: ${technicalIndicators.ema ? `EMA9=${technicalIndicators.ema.ema9.toFixed(2)}, EMA21=${technicalIndicators.ema.ema21.toFixed(2)} (${technicalIndicators.ema.crossover})` : 'N/A'}
- VWAP Distance: ${technicalIndicators.vwapDistance?.toFixed(2) ?? 'N/A'}%
- Bollinger Bandwidth: ${technicalIndicators.bollinger?.bandwidth.toFixed(2) ?? 'N/A'}%
- Volume Spike: ${technicalIndicators.volumeSpike?.toFixed(2) ?? 'N/A'}x
- Gap: ${technicalIndicators.gapPct?.toFixed(2) ?? 'N/A'}%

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
  private getFallbackDecision(context: AIContext): AIDecision {
    return {
      action: 'HOLD',
      confidence: 0.5,
      rationale: 'AI service unavailable. Defaulting to HOLD for safety.',
      stop_loss_pct: context.riskLimits.defaultStopLossPct,
      take_profit_pct: context.riskLimits.defaultTakeProfitPct,
    };
  }
}
