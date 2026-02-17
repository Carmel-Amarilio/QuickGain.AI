import 'dotenv/config';
import { Job } from 'bullmq';
import { StageAScorerService, ScoredCandidate } from '../../services/stage-a-scorer.service.js';
import { BedrockAIService, AIContext } from '../../services/bedrock-ai.service.js';
import { AnalysisTrackerService } from '../../services/analysis-tracker.service.js';
import { scanSessionService } from '../../services/scan-session.service.js';
import { prismaClient as prisma } from '../../lib/prisma.js';
const stageAScorerService = new StageAScorerService();
const aiService = new BedrockAIService();

// Configuration
const TOP_N_TO_LLM = parseInt(process.env.TOP_N_TO_LLM || '30', 10);
const MIN_QUANT_SCORE_FOR_LLM = parseInt(process.env.MIN_QUANT_SCORE_FOR_LLM || '65', 10);

export async function signalAnalysisWorker(job: Job) {
  console.log(`\n==================== SIGNAL ANALYSIS START ====================`);
  console.log(`🔍 [SignalAnalysis] Processing job ${job.id}`);
  console.log(`🎯 2-Stage Pipeline: Stage A (all symbols) → Stage B (top ${TOP_N_TO_LLM} to LLM)`);
  console.log(`📋 Job data:`, JSON.stringify(job.data));

  try {
    // ============================================================
    // STAGE A: Fast Quantitative Scoring (ALL symbols)
    // ============================================================
    console.log('\n📊 [STAGE A] Quantitative Screening...');
    const stageAStartTime = Date.now();

    const stageAResult = await stageAScorerService.scoreAllSymbols();

    const stageATimeMs = Date.now() - stageAStartTime;
    console.log(`✅ [STAGE A] Completed in ${stageATimeMs}ms`);

    // Store Stage A results for analytics
    await stageAScorerService.storeResults(stageAResult.allScored);

    // Track all Stage A results (including those that didn't qualify)
    await Promise.all(
      stageAResult.allScored.map(candidate =>
        AnalysisTrackerService.recordAnalysis({
          symbol: candidate.symbol,
          timestamp: new Date(),
          stageA: {
            technicalScore: candidate.technicalScore,
            eventScore: candidate.eventScore,
            compositeScore: candidate.compositeScore,
            passedThreshold: candidate.compositeScore >= MIN_QUANT_SCORE_FOR_LLM,
            threshold: MIN_QUANT_SCORE_FOR_LLM,
            indicators: {
              rsi: candidate.indicators.rsi,
              macdHistogram: candidate.indicators.macd?.histogram,
              emaCrossover: candidate.indicators.ema?.crossover,
              vwapDistance: candidate.indicators.vwapDistance,
            },
            triggers: candidate.triggers,
          },
        })
      )
    );

    // Check if we have any qualified candidates
    if (stageAResult.qualified.length === 0) {
      console.log('⚠️  No candidates qualified for Stage B');
      return {
        status: 'completed',
        stageA: stageAResult.stats,
        stageB: { processed: 0, decisions: 0, skipped: true, reason: 'no_qualified_candidates' },
        signalsGenerated: 0,
      };
    }

    // ============================================================
    // LLM GATING: Check if scan cycle completed successfully
    // ============================================================
    const latestSession = await scanSessionService.getLatestCompletedSession();
    const minSymbolsForLLM = 50; // Minimum symbols scanned to proceed with LLM

    if (!latestSession || latestSession.status !== 'completed') {
      console.log('⏭️  [STAGE B] Skipping LLM: Scan cycle incomplete or in progress');
      return {
        status: 'completed',
        stageA: stageAResult.stats,
        stageB: { processed: 0, decisions: 0, skipped: true, reason: 'cycle_incomplete' },
        signalsGenerated: 0,
      };
    }

    if (latestSession.symbolsScanned < minSymbolsForLLM) {
      console.log(`⏭️  [STAGE B] Skipping LLM: Insufficient symbols scanned (${latestSession.symbolsScanned}/${minSymbolsForLLM})`);
      return {
        status: 'completed',
        stageA: stageAResult.stats,
        stageB: { processed: 0, decisions: 0, skipped: true, reason: 'insufficient_data' },
        signalsGenerated: 0,
      };
    }

    if (latestSession.dataFreshness === 'stale') {
      console.log('⚠️  [STAGE B] Data is stale, but proceeding with LLM analysis');
    }

    // ============================================================
    // STAGE B: AI Decision Making (Top N candidates only)
    // ============================================================
    console.log(`\n🤖 [STAGE B] AI Analysis (Top ${TOP_N_TO_LLM} candidates)...`);
    console.log(`   Scan session: ${latestSession.sessionId} (${latestSession.dataFreshness})`);
    const stageBStartTime = Date.now();

    // Select top N candidates for AI analysis
    const topCandidates = stageAScorerService.getTopCandidates(
      stageAResult.qualified,
      TOP_N_TO_LLM
    );

    // LLM Metrics tracking
    const llmCandidatesSelected = topCandidates.length;
    let llmCallsMade = 0;
    let decisionsGenerated = 0;

    console.log(`📊 [LLM Metrics]`);
    console.log(`  llmCandidatesSelected: ${llmCandidatesSelected} (qualified and selected for AI)`);
    console.log(
      `  Top candidates: ${topCandidates
        .slice(0, 5)
        .map(c => c.symbol)
        .join(', ')}${topCandidates.length > 5 ? '...' : ''}`
    );

    // Store candidates in database (for tracking)
    const storedCandidates = await storeCandidateSignals(topCandidates);

    // Get portfolio context for risk management
    const portfolio = await getPortfolioContext();

    for (let i = 0; i < topCandidates.length; i++) {
      const candidate = topCandidates[i];
      const candidateSignal = storedCandidates[i];

      try {
        console.log(
          `  [${i + 1}/${topCandidates.length}] Analyzing ${candidate.symbol} (score: ${candidate.compositeScore.toFixed(1)})...`
        );

        // Fetch recent news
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
          recentHeadlines: recentNews.map(news => ({
            title: news.title,
            sentiment: news.sentiment ?? undefined,
          })),
          portfolioExposure: portfolio.exposure,
          riskLimits: portfolio.riskLimits,
        };

        // Get AI decision
        llmCallsMade++; // Track actual LLM API call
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
              technical_score: candidate.technicalScore,
              composite_score: candidate.compositeScore,
              event_score: candidate.eventScore,
              triggers: candidate.triggers,
            } as any,
          },
        });

        // Track Stage B result with full details
        await AnalysisTrackerService.recordAnalysis({
          symbol: candidate.symbol,
          timestamp: new Date(),
          stageA: {
            technicalScore: candidate.technicalScore,
            eventScore: candidate.eventScore,
            compositeScore: candidate.compositeScore,
            passedThreshold: true,
            threshold: MIN_QUANT_SCORE_FOR_LLM,
            indicators: {
              rsi: candidate.indicators.rsi,
              macdHistogram: candidate.indicators.macd?.histogram,
              emaCrossover: candidate.indicators.ema?.crossover,
              vwapDistance: candidate.indicators.vwapDistance,
            },
            triggers: candidate.triggers,
          },
          stageB: {
            analyzed: true,
            action: decision.action,
            confidence: decision.confidence,
            confidencePct: `${(decision.confidence * 100).toFixed(0)}%`,
            rationale: decision.rationale,
            recommendedAction:
              (decision.action === 'BUY' || decision.action === 'SELL') &&
              decision.confidence >= 0.6,
          },
        });

        decisionsGenerated++;
        console.log(
          `    ✅ ${decision.action} (${(decision.confidence * 100).toFixed(0)}% confidence)`
        );
      } catch (error) {
        console.error(`    ❌ Error getting AI decision for ${candidate.symbol}:`, error);
      }
    }

    const stageBTimeMs = Date.now() - stageBStartTime;
    console.log(`\n✅ [STAGE B] Completed in ${stageBTimeMs}ms`);
    console.log(`📊 [LLM Metrics Summary]`);
    console.log(`  llmCandidatesSelected: ${llmCandidatesSelected}`);
    console.log(`  llmCallsMade: ${llmCallsMade}`);
    console.log(`  decisionsGenerated: ${decisionsGenerated}`);

    // ============================================================
    // Summary
    // ============================================================
    const totalTimeMs = Date.now() - stageAStartTime;
    console.log(`\n📈 [PIPELINE SUMMARY]`);
    console.log(`  Total time: ${totalTimeMs}ms`);
    console.log(`  Stage A: ${stageAResult.stats.scored} scored, ${stageAResult.qualified.length} qualified`);
    console.log(`  Stage B: ${llmCandidatesSelected} selected → ${llmCallsMade} LLM calls → ${decisionsGenerated} decisions`);
    console.log(`  Efficiency: ${(totalTimeMs / stageAResult.stats.totalSymbols).toFixed(1)}ms per symbol`);

    return {
      status: 'completed',
      stageA: stageAResult.stats,
      stageB: {
        llmCandidatesSelected,
        llmCallsMade,
        decisionsGenerated,
        timeMs: stageBTimeMs,
      },
      signalsGenerated: decisionsGenerated,
      topSymbols: topCandidates.slice(0, 10).map(c => c.symbol),
      totalTimeMs,
      timestamp: new Date().toISOString(),
    };
  } catch (error) {
    console.error('❌ Signal analysis worker error:', error);
    throw error;
  }
}

/**
 * Store candidate signals in database
 */
async function storeCandidateSignals(candidates: ScoredCandidate[]) {
  return Promise.all(
    candidates.map(async candidate => {
      // Determine signal type based on composite score
      let signalType = 'HOLD';
      if (candidate.compositeScore >= 65) signalType = 'BUY';
      else if (candidate.compositeScore <= 35) signalType = 'SELL';

      return prisma.candidateSignal.create({
        data: {
          symbolId: candidate.symbolId,
          signalType,
          score: candidate.compositeScore,
          features: candidate.indicators as any,
          timestamp: new Date(),
          metadata: {
            technical_score: candidate.technicalScore,
            event_score: candidate.eventScore,
            triggers: candidate.triggers,
          } as any,
        },
      });
    })
  );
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
