import { useQuery } from '@tanstack/react-query';
import { useState, useEffect } from 'react';
import { api } from '../lib/api';
import { Card, StatCard, ProgressBar } from '../components/Card';

interface ApiActivity {
  id: string;
  timestamp: string;
  apiName: string;
  endpoint: string;
  status: 'success' | 'error';
  requestSummary: string;
  responseSummary: string;
  decision?: string;
}

interface ApiQuota {
  name: string;
  used: number;
  limit: number;
  resetTime?: string;
  lastCall: string | null;
  nextCall: string | null;
}

interface AnalysisResult {
  symbol: string;
  timestamp: string;
  score: number;
  passedToAI: boolean;
  aiAction?: string;
  confidence?: string;
  reason: string;
  fullRationale?: string;
  indicators: {
    rsi?: number;
    macdHistogram?: number;
    emaCrossover?: string;
    vwapDistance?: number;
  };
}

interface ScannerMetrics {
  cycleWindowMinutes: number;
  totalBudget: number;
  requestsUsed: number;
  requestsRemaining: number;
  utilizationPct: number;
  tier1Count: number;
  tier2Count: number;
  tier3LlmCount: number;
  symbolsScannedTotal: number;
  nextResetTime: string;
  windowStartTime?: string;
}

interface DecisionsSummary {
  totalDecisions: number;
  buyCount: number;
  sellCount: number;
  holdCount: number;
  avgConfidencePct: string;
  highestConfidencePct: string;
  lowestConfidencePct: string;
  topSymbols: Array<{
    symbol: string;
    action: string;
    confidencePct: string;
    rationale: string;
  }>;
}

interface PinnedRisk {
  openPositions: number;
  pinnedCount: number;
  nearStopLossCount: number;
  nearTakeProfitCount: number;
}

interface RateLimitStatus {
  apiName: string;
  available: number;
  capacity: number;
  utilizationPct: number;
}

interface DataFreshness {
  hasSession: boolean;
  isStale: boolean;
  dataFreshness: 'fresh' | 'stale' | 'partial';
  status: string;
  lastScanCompletedAt?: string;
  lastQuotesUpdatedAt?: string;
  ageMinutes: number;
  sessionId?: string;
  symbolsScanned: number;
  tier1Count: number;
  tier2Count: number;
  llmCount: number;
  message: string;
}

// Helper function to format time in Israel timezone (HH:mm)
function formatIsraelTime(isoString: string): string {
  const date = new Date(isoString);
  return date.toLocaleTimeString('he-IL', {
    timeZone: 'Asia/Jerusalem',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

// Helper function to format time until
function formatTimeUntil(isoString: string): string {
  const now = new Date();
  const target = new Date(isoString);
  const diffMs = target.getTime() - now.getTime();
  const diffMinutes = Math.floor(diffMs / (1000 * 60));

  if (diffMinutes < 1) return 'Less than 1 min';
  if (diffMinutes < 60) return `${diffMinutes} min`;
  const hours = Math.floor(diffMinutes / 60);
  const mins = diffMinutes % 60;
  return `${hours}h ${mins}m`;
}

// Live countdown component that updates every second
function LiveCountdown({ targetTime }: { targetTime: string }) {
  const [timeUntil, setTimeUntil] = useState(formatTimeUntil(targetTime));
  const [displayTime, setDisplayTime] = useState(formatIsraelTime(targetTime));

  useEffect(() => {
    // Update immediately
    setTimeUntil(formatTimeUntil(targetTime));
    setDisplayTime(formatIsraelTime(targetTime));

    // Then update every second
    const interval = setInterval(() => {
      setTimeUntil(formatTimeUntil(targetTime));
    }, 1000);

    return () => clearInterval(interval);
  }, [targetTime]);

  return (
    <>
      <div className="text-2xl font-bold text-white">{timeUntil}</div>
      <div className="text-sm text-slate-400 mt-1">{displayTime}</div>
    </>
  );
}

export default function Activity() {
  // Existing queries
  const { data: analysisResults = [] } = useQuery<AnalysisResult[]>({
    queryKey: ['analysis-not-recommended'],
    queryFn: async () => {
      const response = await fetch('http://localhost:8081/api/analysis/not-recommended?limit=20');
      if (!response.ok) return [];
      return response.json();
    },
    refetchInterval: 10000,
    retry: false,
  });

  const { data: activities = [] } = useQuery<ApiActivity[]>({
    queryKey: ['activity'],
    queryFn: api.getRecentActivity,
    refetchInterval: 5000,
  });

  const { data: quotas = [] } = useQuery<ApiQuota[]>({
    queryKey: ['quotas'],
    queryFn: api.getApiQuotas,
    refetchInterval: 30000,
  });

  // New queries for dashboard
  const { data: scannerMetrics } = useQuery<ScannerMetrics>({
    queryKey: ['scanner-metrics'],
    queryFn: async () => {
      const response = await fetch('http://localhost:8081/api/universe/scanner/metrics');
      if (!response.ok) return null;
      return response.json();
    },
    refetchInterval: 10000,
    retry: false,
  });

  const { data: decisionsSummary } = useQuery<DecisionsSummary>({
    queryKey: ['decisions-summary'],
    queryFn: async () => {
      const response = await fetch('http://localhost:8081/api/universe/decisions/summary');
      if (!response.ok) return null;
      return response.json();
    },
    refetchInterval: 15000,
    retry: false,
  });

  const { data: pinnedRisk } = useQuery<PinnedRisk>({
    queryKey: ['pinned-risk'],
    queryFn: async () => {
      const response = await fetch('http://localhost:8081/api/universe/pinned/risk');
      if (!response.ok) return null;
      return response.json();
    },
    refetchInterval: 20000,
    retry: false,
  });

  const { data: dataFreshness } = useQuery<DataFreshness>({
    queryKey: ['data-freshness'],
    queryFn: async () => {
      const response = await fetch('http://localhost:8081/api/activity/data-freshness');
      if (!response.ok) return null;
      return response.json();
    },
    refetchInterval: 15000,
    retry: false,
  });

  const { data: rateLimits = [] } = useQuery<RateLimitStatus[]>({
    queryKey: ['rate-limits'],
    queryFn: async () => {
      const response = await fetch('http://localhost:8081/api/universe/rate-limits');
      if (!response.ok) return [];
      return response.json();
    },
    refetchInterval: 10000,
    retry: false,
  });

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-white">System Dashboard</h2>

        {/* Data Freshness Indicator */}
        {dataFreshness && (
          <div className="flex items-center gap-3">
            {dataFreshness.isStale ? (
              <div className="bg-red-900/30 border border-red-700 rounded-lg px-4 py-2 flex items-center gap-2">
                <span className="text-xl">⚠️</span>
                <div className="text-left">
                  <div className="text-red-400 font-semibold text-sm">STALE DATA</div>
                  <div className="text-red-300 text-xs">{dataFreshness.ageMinutes} minutes old</div>
                </div>
              </div>
            ) : (
              <div className="bg-emerald-900/30 border border-emerald-700 rounded-lg px-4 py-2 flex items-center gap-2">
                <span className="text-xl">✅</span>
                <div className="text-left">
                  <div className="text-emerald-400 font-semibold text-sm">FRESH DATA</div>
                  <div className="text-emerald-300 text-xs">{dataFreshness.ageMinutes} minutes old</div>
                </div>
              </div>
            )}
            {dataFreshness.lastScanCompletedAt && (
              <div className="text-sm text-slate-400">
                Last scan: {formatIsraelTime(dataFreshness.lastScanCompletedAt)}
              </div>
            )}
          </div>
        )}
      </div>

      {/* 1) Scanner Budget Overview */}
      {scannerMetrics && (
        <div>
          <h3 className="text-lg font-semibold text-white mb-3">Scanner Budget Overview</h3>
          <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <StatCard
              label="Cycle Window"
              value={`${scannerMetrics.cycleWindowMinutes}min`}
              icon="⏱️"
              color="blue"
            />
            <StatCard
              label="Total Budget"
              value={scannerMetrics.totalBudget}
              subtitle="requests available"
              icon="💰"
              color="emerald"
            />
            <StatCard
              label="Requests Used"
              value={scannerMetrics.requestsUsed}
              subtitle={`${scannerMetrics.utilizationPct.toFixed(1)}% utilized`}
              icon="📊"
              color={scannerMetrics.utilizationPct > 80 ? 'red' : 'blue'}
            />
            <StatCard
              label="Remaining"
              value={scannerMetrics.requestsRemaining}
              subtitle="requests left"
              icon="⚡"
              color={scannerMetrics.requestsRemaining < 100 ? 'yellow' : 'emerald'}
            />
            <StatCard
              label="Symbols Scanned"
              value={scannerMetrics.symbolsScannedTotal}
              subtitle="this cycle"
              icon="🎯"
              color="blue"
            />
            <div className="bg-slate-900 rounded-lg p-4 border border-slate-800">
              <div className="flex items-center gap-2 mb-2">
                <span className="text-2xl">🔄</span>
                <span className="text-sm font-medium text-slate-400">Next Reset</span>
              </div>
              <LiveCountdown targetTime={scannerMetrics.nextResetTime} />
            </div>
          </div>
        </div>
      )}

      {/* 2) Tier Pipeline Visualization */}
      {scannerMetrics && (
        <Card title="Tier Pipeline Visualization" subtitle="Multi-tier scanning progress for current cycle">
          <div className="space-y-6">
            {/* Pipeline progress bars */}
            <div className="space-y-4">
              <ProgressBar
                label="Tier 1: Quote Scans (Wide & Cheap)"
                value={scannerMetrics.tier1Count}
                max={scannerMetrics.totalBudget * 0.7}
                color="blue"
              />
              <ProgressBar
                label="Tier 2: Deep Scans (Candles + Indicators)"
                value={scannerMetrics.tier2Count}
                max={scannerMetrics.totalBudget * 0.25}
                color="emerald"
              />
              <ProgressBar
                label="Tier 3: LLM Analysis (AI Decisions)"
                value={scannerMetrics.tier3LlmCount}
                max={50}
                color="yellow"
              />
            </div>

            {/* Pipeline stats */}
            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-800">
              <div className="text-center">
                <div className="text-3xl font-bold text-blue-400">{scannerMetrics.tier1Count}</div>
                <div className="text-sm text-slate-400">Tier 1 Scans</div>
              </div>
              <div className="text-center">
                <div className="text-3xl font-bold text-emerald-400">{scannerMetrics.tier2Count}</div>
                <div className="text-sm text-slate-400">Tier 2 Scans</div>
              </div>
              <div className="text-center">
                <div className="text-3xl font-bold text-yellow-400">{scannerMetrics.tier3LlmCount}</div>
                <div className="text-sm text-slate-400">LLM Calls</div>
              </div>
            </div>
          </div>
        </Card>
      )}

      {/* 3) AI Decision Insights */}
      {decisionsSummary && decisionsSummary.totalDecisions > 0 && (
        <Card title="AI Decision Insights" subtitle="Trading decisions from AI analysis this cycle">
          <div className="space-y-6">
            {/* Decision counts */}
            <div className="grid grid-cols-4 gap-4">
              <StatCard
                label="Total Decisions"
                value={decisionsSummary.totalDecisions}
                icon="🤖"
                color="blue"
              />
              <StatCard
                label="BUY Signals"
                value={decisionsSummary.buyCount}
                icon="📈"
                color="emerald"
              />
              <StatCard
                label="SELL Signals"
                value={decisionsSummary.sellCount}
                icon="📉"
                color="red"
              />
              <StatCard
                label="HOLD Signals"
                value={decisionsSummary.holdCount}
                icon="⏸️"
                color="slate"
              />
            </div>

            {/* Confidence stats */}
            <div className="grid grid-cols-3 gap-4 pt-4 border-t border-slate-800">
              <div className="text-center">
                <div className="text-2xl font-bold text-blue-400">{decisionsSummary.avgConfidencePct}%</div>
                <div className="text-sm text-slate-400">Avg Confidence</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-emerald-400">{decisionsSummary.highestConfidencePct}%</div>
                <div className="text-sm text-slate-400">Highest</div>
              </div>
              <div className="text-center">
                <div className="text-2xl font-bold text-yellow-400">{decisionsSummary.lowestConfidencePct}%</div>
                <div className="text-sm text-slate-400">Lowest</div>
              </div>
            </div>

            {/* Top 5 symbols table */}
            {decisionsSummary.topSymbols.length > 0 && (
              <div className="pt-4 border-t border-slate-800">
                <h4 className="text-sm font-semibold text-white mb-3">Top 5 Symbols by Confidence</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-slate-400 border-b border-slate-800">
                      <tr>
                        <th className="text-left pb-2">Symbol</th>
                        <th className="text-left pb-2">Action</th>
                        <th className="text-left pb-2">Confidence</th>
                        <th className="text-left pb-2">Rationale</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {decisionsSummary.topSymbols.map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-800/30">
                          <td className="py-2 font-semibold text-white">{item.symbol}</td>
                          <td className="py-2">
                            <span className={`px-2 py-1 rounded text-xs font-semibold ${
                              item.action === 'BUY' ? 'bg-emerald-500/20 text-emerald-400' :
                              item.action === 'SELL' ? 'bg-red-500/20 text-red-400' :
                              'bg-slate-700 text-slate-400'
                            }`}>
                              {item.action}
                            </span>
                          </td>
                          <td className="py-2 text-blue-400 font-semibold">{item.confidencePct}%</td>
                          <td className="py-2 text-slate-300 truncate max-w-xs">{item.rationale}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </Card>
      )}

      {/* 4) API Usage Breakdown */}
      {rateLimits.length > 0 && (
        <Card title="API Usage Breakdown" subtitle="Per-service rate limits and utilization">
          <div className="space-y-4">
            {rateLimits.map((limit) => (
              <div key={limit.apiName}>
                <ProgressBar
                  label={`${limit.apiName} (${limit.capacity - limit.available} / ${limit.capacity} used)`}
                  value={limit.capacity - limit.available}
                  max={limit.capacity}
                  color={
                    limit.utilizationPct > 80 ? 'red' :
                    limit.utilizationPct > 60 ? 'yellow' :
                    'emerald'
                  }
                />
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 5) Pinned & Risk Overview */}
      {pinnedRisk && (
        <div>
          <h3 className="text-lg font-semibold text-white mb-3">Pinned & Risk Overview</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Open Positions"
              value={pinnedRisk.openPositions}
              icon="📊"
              color="blue"
            />
            <StatCard
              label="Pinned Symbols"
              value={pinnedRisk.pinnedCount}
              subtitle="tracked continuously"
              icon="📌"
              color="emerald"
            />
            <StatCard
              label="Near Stop Loss"
              value={pinnedRisk.nearStopLossCount}
              subtitle="within 2%"
              icon="⚠️"
              color={pinnedRisk.nearStopLossCount > 0 ? 'red' : 'slate'}
            />
            <StatCard
              label="Near Take Profit"
              value={pinnedRisk.nearTakeProfitCount}
              subtitle="within 2%"
              icon="🎯"
              color={pinnedRisk.nearTakeProfitCount > 0 ? 'emerald' : 'slate'}
            />
          </div>
        </div>
      )}

      {/* Existing: Analysis Results - Why stocks weren't recommended */}
      <div className="bg-slate-900 rounded-lg border border-slate-800">
        <div className="p-4 border-b border-slate-800">
          <h3 className="text-lg font-semibold text-white">Why Stocks Weren't Recommended</h3>
          <p className="text-sm text-slate-400">Recent analysis results with AI reasoning</p>
        </div>

        <div className="divide-y divide-slate-800">
          {analysisResults.length === 0 ? (
            <div className="p-12 text-center">
              <div className="text-6xl mb-4">🔍</div>
              <h3 className="text-xl font-semibold text-white mb-2">No Analysis Data Yet</h3>
              <p className="text-slate-400">
                Run signal analysis to see why stocks weren't recommended
              </p>
            </div>
          ) : (
            analysisResults.map((result, idx) => (
              <div
                key={`${result.symbol}-${idx}`}
                className="p-4 hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-start justify-between mb-2">
                  <div>
                    <div className="flex items-center gap-3 mb-1">
                      <span className="text-lg font-bold text-white">{result.symbol}</span>
                      <span className={`text-xs px-2 py-1 rounded ${
                        result.score >= 65
                          ? 'bg-blue-500/20 text-blue-400'
                          : 'bg-slate-700 text-slate-400'
                      }`}>
                        Score: {result.score.toFixed(1)}
                      </span>
                      {result.passedToAI && (
                        <span className="text-xs px-2 py-1 rounded bg-purple-500/20 text-purple-400">
                          AI Analyzed
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500">
                      {new Date(result.timestamp).toLocaleString()}
                    </div>
                  </div>
                </div>

                <div className="ml-0 mt-3 space-y-2">
                  <div className="flex gap-2 items-start">
                    <span className="text-xs text-slate-500 font-semibold min-w-[80px]">Why not:</span>
                    <span className="text-sm text-yellow-400 font-medium">{result.reason}</span>
                  </div>

                  {result.fullRationale && (
                    <div className="flex gap-2 items-start">
                      <span className="text-xs text-slate-500 font-semibold min-w-[80px]">AI Says:</span>
                      <span className="text-sm text-slate-300">{result.fullRationale}</span>
                    </div>
                  )}

                  {result.aiAction && (
                    <div className="flex gap-2">
                      <span className="text-xs text-slate-500 font-semibold min-w-[80px]">Action:</span>
                      <span className={`text-sm font-semibold ${
                        result.aiAction === 'BUY' ? 'text-emerald-400' :
                        result.aiAction === 'SELL' ? 'text-red-400' :
                        'text-slate-400'
                      }`}>
                        {result.aiAction}
                      </span>
                      {result.confidence && (
                        <span className="text-sm text-slate-400">({result.confidence})</span>
                      )}
                    </div>
                  )}

                  <div className="flex gap-4 text-xs mt-2 pt-2 border-t border-slate-800">
                    {result.indicators.rsi !== undefined && (
                      <div>
                        <span className="text-slate-500">RSI: </span>
                        <span className="text-slate-300">{result.indicators.rsi.toFixed(1)}</span>
                      </div>
                    )}
                    {result.indicators.macdHistogram !== undefined && (
                      <div>
                        <span className="text-slate-500">MACD: </span>
                        <span className={result.indicators.macdHistogram > 0 ? 'text-emerald-400' : 'text-red-400'}>
                          {result.indicators.macdHistogram.toFixed(2)}
                        </span>
                      </div>
                    )}
                    {result.indicators.emaCrossover && (
                      <div>
                        <span className="text-slate-500">Trend: </span>
                        <span className={result.indicators.emaCrossover === 'BULLISH' ? 'text-emerald-400' : 'text-red-400'}>
                          {result.indicators.emaCrossover}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Existing: API Usage Counters */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {quotas.map((quota) => {
          const percentage = (quota.used / quota.limit) * 100;
          const isLow = percentage > 80;

          return (
            <div
              key={quota.name}
              className="bg-slate-900 rounded-lg p-6 border border-slate-800"
            >
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-lg font-semibold text-white">{quota.name}</h3>
                <span
                  className={`text-sm font-semibold ${
                    isLow ? 'text-red-400' : 'text-emerald-400'
                  }`}
                >
                  {percentage.toFixed(0)}%
                </span>
              </div>

              <div className="mb-3">
                <div className="flex justify-between text-sm text-slate-400 mb-1">
                  <span>{quota.used} used</span>
                  <span>{quota.limit - quota.used} left</span>
                </div>
                <div className="w-full bg-slate-800 rounded-full h-2 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${
                      isLow ? 'bg-red-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${percentage}%` }}
                  />
                </div>
              </div>

              <div className="space-y-1 mt-2">
                {quota.resetTime && (
                  <div className="text-xs text-slate-500">Resets: {quota.resetTime}</div>
                )}
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Last call:</span>
                  <span className="text-slate-400">
                    {quota.lastCall ? formatIsraelTime(quota.lastCall) : 'No calls yet'}
                  </span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Next call:</span>
                  <span className="text-blue-400">
                    {quota.nextCall ? formatIsraelTime(quota.nextCall) : '-'}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Existing: Activity Log */}
      <div className="bg-slate-900 rounded-lg border border-slate-800">
        <div className="p-4 border-b border-slate-800">
          <h3 className="text-lg font-semibold text-white">Recent API Calls</h3>
          <p className="text-sm text-slate-400">Last 50 requests</p>
        </div>

        <div className="divide-y divide-slate-800">
          {activities.length === 0 ? (
            <div className="p-12 text-center">
              <div className="text-6xl mb-4">📡</div>
              <h3 className="text-xl font-semibold text-white mb-2">No Activity Yet</h3>
              <p className="text-slate-400">
                API requests will appear here once the system starts
              </p>
            </div>
          ) : (
            activities.map((activity) => (
              <div
                key={activity.id}
                className="p-4 hover:bg-slate-800/30 transition-colors"
              >
                <div className="flex items-start justify-between mb-2">
                  <div className="flex items-center gap-3">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        activity.status === 'success'
                          ? 'bg-emerald-500'
                          : 'bg-red-500'
                      }`}
                    />
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-white">
                          {activity.apiName}
                        </span>
                        <span className="text-xs text-slate-500">
                          {activity.endpoint}
                        </span>
                      </div>
                      <div className="text-xs text-slate-400">
                        {new Date(activity.timestamp).toLocaleString()}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`text-xs px-2 py-1 rounded ${
                      activity.status === 'success'
                        ? 'bg-emerald-500/20 text-emerald-400'
                        : 'bg-red-500/20 text-red-400'
                    }`}
                  >
                    {activity.status}
                  </span>
                </div>

                <div className="ml-5 space-y-1 text-sm">
                  <div className="flex gap-2">
                    <span className="text-slate-500">Request:</span>
                    <span className="text-slate-300">{activity.requestSummary}</span>
                  </div>
                  <div className="flex gap-2">
                    <span className="text-slate-500">Response:</span>
                    <span className="text-slate-300">{activity.responseSummary}</span>
                  </div>
                  {activity.decision && (
                    <div className="flex gap-2">
                      <span className="text-slate-500">Decision:</span>
                      <span className="text-blue-400">{activity.decision}</span>
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
