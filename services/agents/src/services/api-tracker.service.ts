import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

interface ApiCallLog {
  apiName: string;
  endpoint: string;
  method: string;
  status: 'success' | 'error';
  requestSummary: string;
  responseSummary: string;
  decision?: string;
  errorMessage?: string;
}

export class ApiTrackerService {
  private static quotas = new Map<string, { used: number; limit: number; resetTime: Date }>();

  /**
   * Initialize API quotas
   */
  static initialize() {
    // Finnhub: 60 calls/minute on free tier
    this.quotas.set('finnhub', {
      used: 0,
      limit: 60,
      resetTime: new Date(Date.now() + 60 * 1000),
    });

    // NewsAPI: 100 calls/day on free tier
    this.quotas.set('newsapi', {
      used: 0,
      limit: 100,
      resetTime: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    // AWS Bedrock: Generous limits
    this.quotas.set('bedrock', {
      used: 0,
      limit: 10000,
      resetTime: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });
  }

  /**
   * Log an API call
   */
  static async logApiCall(log: ApiCallLog): Promise<void> {
    try {
      // Increment quota counter
      const apiKey = log.apiName.toLowerCase().replace(/\s+/g, '');
      const quota = this.quotas.get(apiKey);
      if (quota) {
        quota.used++;

        // Reset counter if time expired
        if (Date.now() > quota.resetTime.getTime()) {
          quota.used = 1;
          quota.resetTime = new Date(Date.now() + (apiKey === 'finnhub' ? 60 * 1000 : 24 * 60 * 60 * 1000));
        }
      }

      // Store in event log
      await prisma.eventLog.create({
        data: {
          level: log.status === 'success' ? 'INFO' : 'ERROR',
          category: 'MARKET_DATA',
          message: `${log.apiName} ${log.endpoint}: ${log.responseSummary}`,
          metadata: {
            apiName: log.apiName,
            endpoint: log.endpoint,
            method: log.method,
            status: log.status,
            requestSummary: log.requestSummary,
            responseSummary: log.responseSummary,
            decision: log.decision,
            errorMessage: log.errorMessage,
          } as any,
        },
      });
    } catch (error) {
      console.error('Failed to log API call:', error);
    }
  }

  /**
   * Get API quota status
   */
  static getQuotas() {
    const result: Array<{
      name: string;
      used: number;
      limit: number;
      resetTime: string;
    }> = [];

    for (const [key, quota] of this.quotas.entries()) {
      const timeUntilReset = quota.resetTime.getTime() - Date.now();
      let resetText = '';

      if (timeUntilReset < 60 * 60 * 1000) {
        // Less than 1 hour
        const minutes = Math.floor(timeUntilReset / (60 * 1000));
        resetText = `Resets in ${minutes} min`;
      } else if (timeUntilReset < 24 * 60 * 60 * 1000) {
        // Less than 1 day
        const hours = Math.floor(timeUntilReset / (60 * 60 * 1000));
        resetText = `Resets in ${hours}h`;
      } else {
        // Days
        const days = Math.floor(timeUntilReset / (24 * 60 * 60 * 1000));
        resetText = `Resets in ${days}d`;
      }

      result.push({
        name: key.charAt(0).toUpperCase() + key.slice(1),
        used: quota.used,
        limit: quota.limit,
        resetTime: resetText,
      });
    }

    return result;
  }

  /**
   * Get recent API activity
   */
  static async getRecentActivity(limit: number = 50) {
    const logs = await prisma.eventLog.findMany({
      where: {
        category: 'MARKET_DATA',
      },
      orderBy: { timestamp: 'desc' },
      take: limit,
    });

    return logs.map((log) => ({
      id: log.id,
      timestamp: log.timestamp.toISOString(),
      apiName: (log.metadata as any).apiName || 'Unknown',
      endpoint: (log.metadata as any).endpoint || '',
      status: (log.metadata as any).status || 'unknown',
      requestSummary: (log.metadata as any).requestSummary || '',
      responseSummary: (log.metadata as any).responseSummary || '',
      decision: (log.metadata as any).decision,
    }));
  }
}

// Initialize quotas on module load
ApiTrackerService.initialize();
