import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

interface Position {
  id: string;
  symbol: {
    symbol: string;
    name: string;
  };
  side: string;
  quantity: number;
  avgEntryPrice: number;
  currentPrice: number;
  marketValue: number;
  unrealizedPnL: number;
  unrealizedPnLPct: number;
  stopLoss: number | null;
  takeProfit: number | null;
  openedAt: string;
}

export default function Positions() {
  const { data: positions, isLoading } = useQuery<Position[]>({
    queryKey: ['positions'],
    queryFn: api.getPositions,
    refetchInterval: 5000, // Refresh every 5 seconds
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <h2 className="text-2xl font-bold text-white">Open Positions</h2>
        <div className="bg-slate-900 rounded-lg p-6 border border-slate-800">
          <p className="text-slate-400">Loading positions...</p>
        </div>
      </div>
    );
  }

  const totalValue = positions?.reduce((sum, p) => sum + p.marketValue, 0) || 0;
  const totalPnL = positions?.reduce((sum, p) => sum + p.unrealizedPnL, 0) || 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-white">Open Positions</h2>
        <div className="text-right">
          <div className="text-sm text-slate-400">Total Market Value</div>
          <div className="text-2xl font-bold text-white">${totalValue.toFixed(2)}</div>
          <div className={`text-sm font-semibold ${totalPnL >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
            {totalPnL >= 0 ? '+' : ''}{totalPnL.toFixed(2)} ({((totalPnL / totalValue) * 100).toFixed(2)}%)
          </div>
        </div>
      </div>

      {!positions || positions.length === 0 ? (
        <div className="bg-slate-900 rounded-lg p-12 border border-slate-800 text-center">
          <div className="text-6xl mb-4">📊</div>
          <h3 className="text-xl font-semibold text-white mb-2">No Open Positions</h3>
          <p className="text-slate-400">
            The AI agent will open positions when it finds high-confidence trading signals
          </p>
        </div>
      ) : (
        <div className="grid gap-4">
          {positions.map((position) => (
            <div
              key={position.id}
              className="bg-slate-900 rounded-lg p-6 border border-slate-800 hover:border-slate-700 transition-colors"
            >
              <div className="flex items-start justify-between mb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-xl font-bold text-white">{position.symbol.symbol}</h3>
                    <span className="px-2 py-0.5 bg-blue-500/20 text-blue-400 text-xs font-semibold rounded">
                      {position.side}
                    </span>
                  </div>
                  <p className="text-sm text-slate-400">{position.symbol.name}</p>
                </div>
                <div className="text-right">
                  <div className="text-2xl font-bold text-white">${position.currentPrice.toFixed(2)}</div>
                  <div className={`text-sm font-semibold ${position.unrealizedPnL >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                    {position.unrealizedPnL >= 0 ? '+' : ''}{position.unrealizedPnL.toFixed(2)} ({position.unrealizedPnLPct.toFixed(2)}%)
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
                <div>
                  <div className="text-slate-400">Quantity</div>
                  <div className="text-white font-semibold">{position.quantity}</div>
                </div>
                <div>
                  <div className="text-slate-400">Avg Entry</div>
                  <div className="text-white font-semibold">${position.avgEntryPrice.toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-slate-400">Market Value</div>
                  <div className="text-white font-semibold">${position.marketValue.toFixed(2)}</div>
                </div>
                <div>
                  <div className="text-slate-400">Opened</div>
                  <div className="text-white font-semibold">
                    {new Date(position.openedAt).toLocaleDateString()}
                  </div>
                </div>
              </div>

              {(position.stopLoss || position.takeProfit) && (
                <div className="mt-4 pt-4 border-t border-slate-800 flex gap-4 text-sm">
                  {position.stopLoss && (
                    <div className="flex-1">
                      <div className="text-slate-400">Stop Loss</div>
                      <div className="text-red-400 font-semibold">${position.stopLoss.toFixed(2)}</div>
                    </div>
                  )}
                  {position.takeProfit && (
                    <div className="flex-1">
                      <div className="text-slate-400">Take Profit</div>
                      <div className="text-emerald-400 font-semibold">${position.takeProfit.toFixed(2)}</div>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
