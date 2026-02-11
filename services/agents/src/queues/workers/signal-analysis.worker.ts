import 'dotenv/config';
import { Job } from 'bullmq';
import { PrismaClient } from '@prisma/client';
import { TechnicalIndicatorsService, OHLCV } from '../../services/technical-indicators.service.js';
import { BedrockAIService, AIContext } from '../../services/bedrock-ai.service.js';

const prisma = new PrismaClient();
const indicatorsService = new TechnicalIndicatorsService();
const aiService = new BedrockAIService();

const MIN_BARS_REQUIRED = 26; // Need 26 bars minimum for MACD (12+26 EMAs)
const TOP_CANDIDATES_COUNT = 2; // Top N signals to pass to AI (reduced to save Bedrock calls)
const MIN_SIGNAL_SCORE = 60; // Minimum score to be considered (increased to be more selective)

export async function signalAnalysisWorker(job: Job) {
  console.log(`🔍 [SignalAnalysis] Processing job ${job.id}`);

  try {
    // 1. Fetch all active symbols
    const symbols = await prisma.symbol.findMany({
      where: { isActive: true },
      select: { id: true, symbol: true },
    });

    if (symbols.length === 0) {
      console.log('⚠️  No active symbols found');
      return { status: 'completed', signalsGenerated: 0 };
    }

    console.log(`📊 Analyzing ${symbols.length} symbols`);

    // 2. Process each symbol: fetch bars and calculate indicators
    const candidates: Array<{
      symbolId: string;
      symbol: string;
      score: number;
      indicators: any;
      currentPrice: number;
    }> = [];

    for (const { id: symbolId, symbol } of symbols) {
      try {
        // Fetch recent bars (last 100 bars to ensure enough data)
        const bars = await prisma.marketBar.findMany({
          where: { symbolId },
          orderBy: { timestamp: 'desc' },
          take: 100,
        });

        if (bars.length < MIN_BARS_REQUIRED) {
          console.log(`⚠️  ${symbol}: Insufficient data (${bars.length} bars)`);
          continue;
        }

        // Convert to OHLCV format (reverse to chronological order)
        const ohlcvBars: OHLCV[] = bars.reverse().map((bar) => ({
          timestamp: bar.timestamp,
          open: bar.open,
          high: bar.high,
          low: bar.low,
          close: bar.close,
          volume: bar.volume,
        }));

        const currentPrice = ohlcvBars[ohlcvBars.length - 1].close;

        // Calculate technical indicators
        const indicators = indicatorsService.calculateAll(ohlcvBars, currentPrice);

        // Score the signal
        const score = indicatorsService.scoreSignal(indicators);

        console.log(`  ${symbol}: Score ${score}, Price $${currentPrice.toFixed(2)}, RSI ${indicators.rsi?.toFixed(1) ?? 'N/A'}`);

        if (score >= MIN_SIGNAL_SCORE) {
          candidates.push({ symbolId, symbol, score, indicators, currentPrice });
        }
      } catch (error) {
        console.error(`❌ Error analyzing ${symbol}:`, error);
      }
    }

    console.log(`✅ Found ${candidates.length} candidates above threshold`);

    if (candidates.length === 0) {
      return { status: 'completed', signalsGenerated: 0 };
    }

    // 3. Sort by score and take top N
    const topCandidates = candidates
      .sort((a, b) => b.score - a.score)
      .slice(0, TOP_CANDIDATES_COUNT);

    // 4. Store candidates in database
    const storedCandidates = await Promise.all(
      topCandidates.map(async (candidate) => {
        // Determine signal type based on score
        let signalType = 'HOLD';
        if (candidate.score >= 65) signalType = 'BUY';
        else if (candidate.score <= 35) signalType = 'SELL';

        return prisma.candidateSignal.create({
          data: {
            symbolId: candidate.symbolId,
            signalType,
            score: candidate.score,
            features: candidate.indicators as any,
            timestamp: new Date(),
          },
        });
      })
    );

    console.log(`💾 Stored ${storedCandidates.length} candidate signals`);

    // 5. Get AI decisions for top candidates
    const portfolio = await getPortfolioContext();

    for (let i = 0; i < topCandidates.length; i++) {
      const candidate = topCandidates[i];
      const candidateSignal = storedCandidates[i];
      try {
        console.log(`🤖 Getting AI decision for ${candidate.symbol}...`);

        // Fetch recent news (optional)
        const recentNews = await prisma.newsItem.findMany({
          where: {
            symbolId: candidate.symbolId,
            publishedAt: {
              gte: new Date(Date.now() - 24 * 60 * 60 * 1000), // Last 24h
            },
          },
          orderBy: { publishedAt: 'desc' },
          take: 5,
          select: { title: true, sentiment: true },
        });

        // Build AI context
        const aiContext: AIContext = {
          symbol: candidate.symbol,
          currentPrice: candidate.currentPrice,
          technicalIndicators: candidate.indicators,
          recentHeadlines: recentNews.map((news) => ({
            title: news.title,
            sentiment: news.sentiment ?? undefined,
          })),
          portfolioExposure: portfolio.exposure,
          riskLimits: portfolio.riskLimits,
        };

        // Get AI decision
        const decision = await aiService.getDecision(aiContext);

        // Store AI decision
        await prisma.agentDecision.create({
          data: {
            candidateSignalId: candidateSignal.id,
            symbolId: candidate.symbolId,
            action: decision.action,
            confidence: decision.confidence,
            rationale: decision.rationale,
            stopLossPct: decision.stop_loss_pct,
            takeProfitPct: decision.take_profit_pct,
            timestamp: new Date(),
            metadata: {
              agent_type: 'bedrock_nova_lite',
              technical_score: candidate.score,
            } as any,
          },
        });

        console.log(`✅ Stored AI decision for ${candidate.symbol}: ${decision.action} (${(decision.confidence * 100).toFixed(0)}%)`);
      } catch (error) {
        console.error(`❌ Error getting AI decision for ${candidate.symbol}:`, error);
      }
    }

    return {
      status: 'completed',
      signalsGenerated: topCandidates.length,
      topSymbols: topCandidates.map((c) => c.symbol),
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    console.error('❌ Signal analysis worker error:', error);
    throw error;
  }
}

/**
 * Get portfolio context for risk management
 */
async function getPortfolioContext() {
  // Get current open positions (all existing positions are open)
  const openPositions = await prisma.position.count();

  // Get latest portfolio snapshot
  const portfolio = await prisma.portfolioSnapshot.findFirst({
    orderBy: { timestamp: 'desc' },
  });

  const initialCapital = parseFloat(process.env.INITIAL_CAPITAL || '1000');
  const totalEquity = portfolio?.equity ?? initialCapital;
  const cashBalance = portfolio?.cash ?? totalEquity;
  const positionsValue = portfolio?.exposure ?? 0;

  const currentExposurePct = (positionsValue / totalEquity) * 100;

  return {
    exposure: {
      currentExposurePct,
      openPositions,
      maxPositions: parseInt(process.env.MAX_OPEN_POSITIONS || '5'),
      availableCapital: cashBalance,
    },
    riskLimits: {
      maxPositionSizePct: parseFloat(process.env.MAX_POSITION_SIZE_PCT || '15'),
      defaultStopLossPct: parseFloat(process.env.DEFAULT_STOP_LOSS_PCT || '2'),
      defaultTakeProfitPct: parseFloat(process.env.DEFAULT_TAKE_PROFIT_PCT || '4'),
    },
  };
}
