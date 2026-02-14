import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

interface Trade {
  id: string;
  symbol: {
    symbol: string;
    name: string;
  };
  side: string;
  quantity: number;
  entryPrice: number;
  exitPrice: number;
  entryTime: string;
  exitTime: string;
  netPnl: number;
  returnPct: number;
  exitReason: string;
  holdingPeriod: number; // in minutes
}

export default function Trades() {
  const { data: trades, isLoading } = useQuery<Trade[]>({
    queryKey: ['trades'],
    queryFn: () => api.getTrades(7), // Get last 7 days of trades
    refetchInterval: 10000, // Refresh every 10 seconds
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <h2 className="text-2xl font-bold text-white">Trading History</h2>
        <div className="bg-slate-900 rounded-lg p-6 border border-slate-800">
          <p className="text-slate-400">Loading trades...</p>
        </div>
      </div>
    );
  }

  const totalPnL = trades?.reduce((sum, t) => sum + t.netPnl, 0) || 0;
  const winningTrades = trades?.filter(t => t.netPnl > 0).length || 0;
  const totalTrades = trades?.length || 0;
  const winRate = totalTrades > 0 ? (winningTrades / totalTrades) * 100 : 0;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold text-white">Trading History</h2>
        <div className="flex gap-6">
          <div className="text-right">
            <div className="text-sm text-slate-400">Total P&L</div>
            <div className={`text-2xl font-bold ${totalPnL >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {totalPnL >= 0 ? '+' : ''}${totalPnL.toFixed(2)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-sm text-slate-400">Win Rate</div>
            <div className="text-2xl font-bold text-white">
              {winRate.toFixed(1)}%
            </div>
            <div className="text-xs text-slate-400">
              {winningTrades}/{totalTrades} trades
            </div>
          </div>
        </div>
      </div>

      {!trades || trades.length === 0 ? (
        <div className="bg-slate-900 rounded-lg p-12 border border-slate-800 text-center">
          <div className="text-6xl mb-4">📜</div>
          <h3 className="text-xl font-semibold text-white mb-2">No Trades Yet</h3>
          <p className="text-slate-400">
            Completed trades will appear here once positions are closed
          </p>
        </div>
      ) : (
        <div className="bg-slate-900 rounded-lg border border-slate-800 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead className="bg-slate-800/50">
                <tr>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-400 uppercase">Symbol</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-400 uppercase">Side</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-slate-400 uppercase">Qty</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-slate-400 uppercase">Entry</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-slate-400 uppercase">Exit</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-slate-400 uppercase">P&L</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-slate-400 uppercase">Return</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-400 uppercase">Exit Reason</th>
                  <th className="px-4 py-3 text-right text-xs font-semibold text-slate-400 uppercase">Holding</th>
                  <th className="px-4 py-3 text-left text-xs font-semibold text-slate-400 uppercase">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {trades.map((trade) => (
                  <tr key={trade.id} className="hover:bg-slate-800/30 transition-colors">
                    <td className="px-4 py-3">
                      <div>
                        <div className="font-semibold text-white">{trade.symbol.symbol}</div>
                        <div className="text-xs text-slate-400">{trade.symbol.name}</div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`px-2 py-0.5 text-xs font-semibold rounded ${
                        trade.side === 'BUY'
                          ? 'bg-emerald-500/20 text-emerald-400'
                          : 'bg-red-500/20 text-red-400'
                      }`}>
                        {trade.side}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-white">{trade.quantity}</td>
                    <td className="px-4 py-3 text-right text-white">${trade.entryPrice.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right text-white">${trade.exitPrice.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right">
                      <span className={`font-semibold ${trade.netPnl >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {trade.netPnl >= 0 ? '+' : ''}${trade.netPnl.toFixed(2)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className={`font-semibold ${trade.returnPct >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
                        {trade.returnPct >= 0 ? '+' : ''}{trade.returnPct.toFixed(2)}%
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-sm text-slate-300">
                        {trade.exitReason.replace(/_/g, ' ')}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right text-slate-400">
                      {trade.holdingPeriod < 60
                        ? `${trade.holdingPeriod}m`
                        : `${(trade.holdingPeriod / 60).toFixed(1)}h`}
                    </td>
                    <td className="px-4 py-3 text-slate-400">
                      {new Date(trade.exitTime).toLocaleDateString()}
                      <div className="text-xs">
                        {new Date(trade.exitTime).toLocaleTimeString()}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
