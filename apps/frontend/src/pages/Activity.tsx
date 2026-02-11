import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';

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
  lastCall: string;
  nextCall: string;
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

export default function Activity() {
  // Fetch real activity data
  const { data: activities = [], isLoading: activitiesLoading } = useQuery<ApiActivity[]>({
    queryKey: ['activity'],
    queryFn: api.getRecentActivity,
    refetchInterval: 5000, // Refresh every 5 seconds
  });

  const { data: quotas = [], isLoading: quotasLoading } = useQuery<ApiQuota[]>({
    queryKey: ['quotas'],
    queryFn: api.getApiQuotas,
    refetchInterval: 30000, // Refresh every 30 seconds
  });

  if (activitiesLoading || quotasLoading) {
    return (
      <div className="space-y-6">
        <h2 className="text-2xl font-bold text-white">API Activity Monitor</h2>
        <div className="bg-slate-900 rounded-lg p-6 border border-slate-800">
          <p className="text-slate-400">Loading activity data...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <h2 className="text-2xl font-bold text-white">API Activity Monitor</h2>

      {/* API Usage Counters */}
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
                  <span className="text-slate-400">{formatIsraelTime(quota.lastCall)}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-500">Next call:</span>
                  <span className="text-blue-400">{formatIsraelTime(quota.nextCall)}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Activity Log */}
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
