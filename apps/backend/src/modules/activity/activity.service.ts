import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../common/prisma/prisma.service';

@Injectable()
export class ActivityService {
  constructor(private prisma: PrismaService) {}

  async getRecentActivity(limit: number = 50) {
    const logs = await this.prisma.eventLog.findMany({
      where: {
        category: 'MARKET_DATA',
      },
      orderBy: { timestamp: 'desc' },
      take: limit,
    });

    return logs.map((log) => {
      const metadata = log.metadata as any;
      return {
        id: log.id,
        timestamp: log.timestamp.toISOString(),
        apiName: metadata.apiName || 'Unknown',
        endpoint: metadata.endpoint || '',
        status: metadata.status || 'unknown',
        requestSummary: metadata.requestSummary || '',
        responseSummary: metadata.responseSummary || '',
        decision: metadata.decision,
      };
    });
  }

  async getApiQuotas() {
    // Calculate real usage from event logs
    const now = new Date();

    // Finnhub: 60 calls per minute - check last minute
    const oneMinuteAgo = new Date(now.getTime() - 60 * 1000);
    const minuteLogs = await this.prisma.eventLog.findMany({
      where: {
        category: 'MARKET_DATA',
        timestamp: { gte: oneMinuteAgo },
      },
      orderBy: { timestamp: 'desc' },
    });
    const finnhubCalls = minuteLogs.filter(
      (log) => (log.metadata as any)?.apiName === 'Finnhub'
    );

    // Bedrock AI: 10,000 calls per month - check last 30 days
    const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const monthlyLogs = await this.prisma.eventLog.findMany({
      where: {
        category: 'MARKET_DATA',
        timestamp: { gte: thirtyDaysAgo },
      },
      orderBy: { timestamp: 'desc' },
    });
    const bedrockcalls = monthlyLogs.filter(
      (log) => (log.metadata as any)?.apiName === 'AWS Bedrock'
    );

    // Get the most recent call for each API (regardless of time window)
    const allLogs = await this.prisma.eventLog.findMany({
      where: { category: 'MARKET_DATA' },
      orderBy: { timestamp: 'desc' },
      take: 100,
    });

    const lastFinnhub = allLogs.find((log) => (log.metadata as any)?.apiName === 'Finnhub');
    const lastBedrock = allLogs.find((log) => (log.metadata as any)?.apiName === 'AWS Bedrock');

    // Calculate next call times (add interval to last call time)
    const lastFinnhubCall = lastFinnhub?.timestamp || now;
    // Next Finnhub call is 5 minutes after the last call
    const nextFinnhubCall = new Date(lastFinnhubCall.getTime() + 5 * 60 * 1000);

    // For Bedrock AI, calculate next call only if there was a previous call
    const lastBedrockCall = lastBedrock?.timestamp;
    const nextBedrockCall = lastBedrockCall
      ? new Date(lastBedrockCall.getTime() + 5 * 60 * 1000)
      : null;

    return [
      {
        name: 'Finnhub',
        used: finnhubCalls.length,
        limit: 60,
        resetTime: 'Per minute',
        lastCall: lastFinnhubCall.toISOString(),
        nextCall: nextFinnhubCall.toISOString(),
      },
      {
        name: 'Bedrock AI',
        used: bedrockcalls.length,
        limit: 10000,
        resetTime: 'Per month',
        lastCall: lastBedrockCall?.toISOString() || null,
        nextCall: nextBedrockCall?.toISOString() || null,
      },
    ];
  }

  async getDataFreshness() {
    // Get latest completed scan session
    const latestSession = await this.prisma.eventLog.findFirst({
      where: {
        category: 'MARKET_DATA',
        metadata: {
          path: ['type'],
          equals: 'scan_session',
        },
      },
      orderBy: { timestamp: 'desc' },
    });

    if (!latestSession || !latestSession.metadata) {
      return {
        hasSession: false,
        isStale: true,
        message: 'No scan session found. Waiting for first scan to complete.',
      };
    }

    const metadata = latestSession.metadata as any;
    const lastScanCompletedAt = metadata.completedAt ? new Date(metadata.completedAt) : null;
    const lastQuotesUpdatedAt = metadata.lastQuotesUpdatedAt ? new Date(metadata.lastQuotesUpdatedAt) : null;
    const status = metadata.status || 'unknown';
    const dataFreshness = metadata.dataFreshness || 'stale';

    // Calculate age
    const now = new Date();
    const ageMinutes = lastScanCompletedAt
      ? (now.getTime() - lastScanCompletedAt.getTime()) / (1000 * 60)
      : 999;

    const isStale = ageMinutes > 20 || dataFreshness === 'stale' || status !== 'completed';

    return {
      hasSession: true,
      isStale,
      dataFreshness,
      status,
      lastScanCompletedAt: lastScanCompletedAt?.toISOString(),
      lastQuotesUpdatedAt: lastQuotesUpdatedAt?.toISOString(),
      ageMinutes: Math.floor(ageMinutes),
      sessionId: metadata.sessionId,
      symbolsScanned: metadata.symbolsScanned || 0,
      tier1Count: metadata.tier1Count || 0,
      tier2Count: metadata.tier2Count || 0,
      llmCount: metadata.llmCount || 0,
      message: isStale
        ? `Data is ${Math.floor(ageMinutes)} minutes old (threshold: 20 min). Waiting for next scan cycle.`
        : `Data is fresh (${Math.floor(ageMinutes)} minutes old)`,
    };
  }
}
