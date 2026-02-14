import { useEffect, useState } from 'react';
import { Card } from '../components/Card';

interface Position {
  id: string;
  symbol: {
    symbol: string;
    name: string;
  };
  quantity: number;
  avgEntryPrice: number;
  currentPrice: number;
  marketValue: number;
  unrealizedPnL: number;
  unrealizedPnLPct: number;
  costBasis: number;
  openedAt: string;
}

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
  pnl: number;
  pnlPct: number;
  netPnl: number;
  exitReason: string;
}

interface PortfolioSummary {
  cash: number;
  exposure: number;
  equity: number;
  exposurePct: number;
  openPositions: number;
}

export function Portfolio() {
  const [positions, setPositions] = useState<Position[]>([]);
  const [trades, setTrades] = useState<Trade[]>([]);
  const [summary, setSummary] = useState<PortfolioSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchPortfolioData();
    // Refresh every 30 seconds
    const interval = setInterval(fetchPortfolioData, 30000);
    return () => clearInterval(interval);
  }, []);

  const fetchPortfolioData = async () => {
    try {
      // Fetch open positions
      const positionsRes = await fetch('http://localhost:8081/api/positions');
      const positionsData = await positionsRes.json();
      setPositions(positionsData);

      // Fetch closed trades
      const tradesRes = await fetch('http://localhost:8081/api/trades?limit=20');
      const tradesData = await tradesRes.json();
      setTrades(tradesData);

      // Fetch portfolio summary
      const summaryRes = await fetch('http://localhost:8081/api/portfolio/summary');
      const summaryData = await summaryRes.json();
      setSummary(summaryData);

      setLoading(false);
    } catch (error) {
      console.error('Error fetching portfolio data:', error);
      setLoading(false);
    }
  };

  const formatCurrency = (value: number) => {
    return `₪${value.toFixed(2)}`;
  };

  const formatPnL = (value: number, pct: number) => {
    const sign = value >= 0 ? '+' : '';
    const color = value >= 0 ? 'text-green-600' : 'text-red-600';
    return (
      <span className={color}>
        {sign}{formatCurrency(value)} ({sign}{pct.toFixed(2)}%)
      </span>
    );
  };

  if (loading) {
    return (
      <div className="p-6">
        <h1 className="text-2xl font-bold mb-6">Portfolio</h1>
        <p>Loading...</p>
      </div>
    );
  }

  return (
    <div className="p-6">
      <h1 className="text-2xl font-bold mb-6">Portfolio</h1>

      {/* Portfolio Summary */}
      {summary && (
        <Card className="mb-6">
          <h2 className="text-xl font-semibold mb-4">Summary</h2>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            <div>
              <p className="text-sm text-gray-600">Total Equity</p>
              <p className="text-lg font-bold">{formatCurrency(summary.equity)}</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Cash</p>
              <p className="text-lg font-bold">{formatCurrency(summary.cash)}</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Positions Value</p>
              <p className="text-lg font-bold">{formatCurrency(summary.exposure)}</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Exposure</p>
              <p className="text-lg font-bold">{summary.exposurePct.toFixed(1)}%</p>
            </div>
            <div>
              <p className="text-sm text-gray-600">Open Positions</p>
              <p className="text-lg font-bold">{summary.openPositions}</p>
            </div>
          </div>
        </Card>
      )}

      {/* Open Positions */}
      <Card className="mb-6">
        <h2 className="text-xl font-semibold mb-4">Open Positions</h2>
        {positions.length === 0 ? (
          <p className="text-gray-600">No open positions</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b">
                <tr className="text-left">
                  <th className="pb-2">Symbol</th>
                  <th className="pb-2">Name</th>
                  <th className="pb-2 text-right">Quantity</th>
                  <th className="pb-2 text-right">Avg Entry</th>
                  <th className="pb-2 text-right">Current Price</th>
                  <th className="pb-2 text-right">Market Value</th>
                  <th className="pb-2 text-right">P/L</th>
                  <th className="pb-2">Opened</th>
                </tr>
              </thead>
              <tbody>
                {positions.map((pos) => (
                  <tr key={pos.id} className="border-b hover:bg-gray-50">
                    <td className="py-2 font-semibold">{pos.symbol.symbol}</td>
                    <td className="py-2 text-gray-600">{pos.symbol.name}</td>
                    <td className="py-2 text-right">{pos.quantity.toFixed(3)}</td>
                    <td className="py-2 text-right">{formatCurrency(pos.avgEntryPrice)}</td>
                    <td className="py-2 text-right">{formatCurrency(pos.currentPrice)}</td>
                    <td className="py-2 text-right">{formatCurrency(pos.marketValue)}</td>
                    <td className="py-2 text-right">
                      {formatPnL(pos.unrealizedPnL, pos.unrealizedPnLPct)}
                    </td>
                    <td className="py-2 text-gray-600">
                      {new Date(pos.openedAt).toLocaleDateString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Closed Trades */}
      <Card>
        <h2 className="text-xl font-semibold mb-4">Recent Trades (Closed)</h2>
        {trades.length === 0 ? (
          <p className="text-gray-600">No closed trades</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b">
                <tr className="text-left">
                  <th className="pb-2">Symbol</th>
                  <th className="pb-2">Side</th>
                  <th className="pb-2 text-right">Quantity</th>
                  <th className="pb-2 text-right">Entry</th>
                  <th className="pb-2 text-right">Exit</th>
                  <th className="pb-2 text-right">Realized P/L</th>
                  <th className="pb-2">Exit Reason</th>
                  <th className="pb-2">Exit Time</th>
                </tr>
              </thead>
              <tbody>
                {trades.map((trade) => (
                  <tr key={trade.id} className="border-b hover:bg-gray-50">
                    <td className="py-2 font-semibold">{trade.symbol.symbol}</td>
                    <td className="py-2">
                      <span className={trade.side === 'BUY' ? 'text-green-600' : 'text-red-600'}>
                        {trade.side}
                      </span>
                    </td>
                    <td className="py-2 text-right">{trade.quantity.toFixed(3)}</td>
                    <td className="py-2 text-right">{formatCurrency(trade.entryPrice)}</td>
                    <td className="py-2 text-right">{formatCurrency(trade.exitPrice)}</td>
                    <td className="py-2 text-right">
                      {formatPnL(trade.netPnl, trade.pnlPct)}
                    </td>
                    <td className="py-2 text-gray-600">{trade.exitReason}</td>
                    <td className="py-2 text-gray-600">
                      {new Date(trade.exitTime).toLocaleString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
