import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';

export default function Dashboard() {
  const { data: portfolio, isLoading } = useQuery({
    queryKey: ['portfolio'],
    queryFn: api.getPortfolio,
  });

  if (isLoading) {
    return <div className="text-white">Loading...</div>;
  }

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-white">Dashboard</h2>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="bg-slate-900 rounded-lg p-6 border border-slate-800">
          <div className="text-sm text-slate-400">Total Value</div>
          <div className="text-2xl font-bold text-white mt-1">
            ₪{portfolio?.totalValue?.toFixed(2) || '0.00'}
          </div>
        </div>

        <div className="bg-slate-900 rounded-lg p-6 border border-slate-800">
          <div className="text-sm text-slate-400">Cash</div>
          <div className="text-2xl font-bold text-white mt-1">
            ₪{portfolio?.cash?.toFixed(2) || '0.00'}
          </div>
        </div>

        <div className="bg-slate-900 rounded-lg p-6 border border-slate-800">
          <div className="text-sm text-slate-400">Exposure</div>
          <div className="text-2xl font-bold text-white mt-1">
            {portfolio?.exposurePct?.toFixed(1) || '0.0'}%
          </div>
        </div>

        <div className="bg-slate-900 rounded-lg p-6 border border-slate-800">
          <div className="text-sm text-slate-400">Open Positions</div>
          <div className="text-2xl font-bold text-white mt-1">
            {portfolio?.openPositions || 0}
          </div>
        </div>
      </div>

      <div className="bg-slate-900 rounded-lg p-6 border border-slate-800">
        <h3 className="text-lg font-semibold text-white mb-4">Current Positions</h3>
        {portfolio?.positions?.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-800">
              <thead>
                <tr>
                  <th className="px-4 py-2 text-left text-xs font-medium text-slate-400 uppercase">Symbol</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-slate-400 uppercase">Quantity</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-slate-400 uppercase">Entry</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-slate-400 uppercase">Current</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-slate-400 uppercase">P&L</th>
                  <th className="px-4 py-2 text-right text-xs font-medium text-slate-400 uppercase">P&L %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {portfolio.positions.map((position: any, idx: number) => (
                  <tr key={idx}>
                    <td className="px-4 py-2 text-sm text-white">{position.symbol}</td>
                    <td className="px-4 py-2 text-sm text-right text-white">{position.quantity}</td>
                    <td className="px-4 py-2 text-sm text-right text-white">₪{position.avgEntryPrice.toFixed(2)}</td>
                    <td className="px-4 py-2 text-sm text-right text-white">₪{position.currentPrice.toFixed(2)}</td>
                    <td className={`px-4 py-2 text-sm text-right ${position.unrealizedPnL >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                      ₪{position.unrealizedPnL.toFixed(2)}
                    </td>
                    <td className={`px-4 py-2 text-sm text-right ${position.unrealizedPnLPct >= 0 ? 'text-green-400' : 'text-red-400'}`}>
                      {position.unrealizedPnLPct.toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-slate-400 text-center py-4">No open positions</p>
        )}
      </div>
    </div>
  );
}
