const API_BASE_URL = import.meta.env.VITE_API_URL || '/api';

async function fetchApi<T>(endpoint: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${endpoint}`, {
    headers: {
      'Content-Type': 'application/json',
      ...options?.headers,
    },
    ...options,
  });

  if (!response.ok) {
    throw new Error(`API Error: ${response.statusText}`);
  }

  return response.json();
}

export const api = {
  // Health
  health: () => fetchApi<any>('/health'),

  // Portfolio
  getPortfolio: () => fetchApi<any>('/portfolio'),
  getPortfolioSnapshots: (days?: number) =>
    fetchApi<any>(`/portfolio/snapshots${days ? `?days=${days}` : ''}`),
  getPortfolioMetrics: (days?: number) =>
    fetchApi<any>(`/portfolio/metrics${days ? `?days=${days}` : ''}`),

  // Trading
  getPositions: () => fetchApi<any>('/trading/positions'),
  getOrders: (status?: string) =>
    fetchApi<any>(`/trading/orders${status ? `?status=${status}` : ''}`),
  getTrades: (days?: number) =>
    fetchApi<any>(`/trading/trades${days ? `?days=${days}` : ''}`),

  // Signals
  getCandidateSignals: (hours?: number) =>
    fetchApi<any>(`/signals/candidates${hours ? `?hours=${hours}` : ''}`),
  getAgentDecisions: (hours?: number) =>
    fetchApi<any>(`/signals/decisions${hours ? `?hours=${hours}` : ''}`),

  // Symbols
  getSymbols: () => fetchApi<any>('/symbols'),
  upsertSymbols: (symbols: any[]) =>
    fetchApi<any>('/symbols', {
      method: 'POST',
      body: JSON.stringify({ symbols }),
    }),

  // Activity
  getRecentActivity: () => fetchApi<any>('/activity/recent'),
  getApiQuotas: () => fetchApi<any>('/activity/quotas'),
};
