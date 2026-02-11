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

    // NewsAPI: 100 calls per day - check last 24 hours
    const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
    const dailyLogs = await this.prisma.eventLog.findMany({
      where: {
        category: 'MARKET_DATA',
        timestamp: { gte: oneDayAgo },
      },
      orderBy: { timestamp: 'desc' },
    });
    const newsapiCalls = dailyLogs.filter(
      (log) => (log.metadata as any)?.apiName === 'NewsAPI'
    );

    // Bedrock: 10,000 calls per month - check last 30 days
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

    // Calculate next call times (based on 5-minute schedule)
    const lastFinnhubCall = finnhubCalls[0]?.timestamp || now;
    const nextFinnhubCall = new Date(
      Math.ceil(lastFinnhubCall.getTime() / (5 * 60 * 1000)) * (5 * 60 * 1000)
    );

    const lastBedrockCall = bedrockcalls[0]?.timestamp || now;
    const nextBedrockCall = new Date(
      Math.ceil(lastBedrockCall.getTime() / (5 * 60 * 1000)) * (5 * 60 * 1000)
    );

    const lastNewsCall = newsapiCalls[0]?.timestamp || now;
    const nextNewsCall = new Date(
      lastNewsCall.getTime() + 60 * 60 * 1000 // Next hour
    );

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
        name: 'NewsAPI',
        used: newsapiCalls.length,
        limit: 100,
        resetTime: 'Per day',
        lastCall: lastNewsCall.toISOString(),
        nextCall: nextNewsCall.toISOString(),
      },
      {
        name: 'Bedrock',
        used: bedrockcalls.length,
        limit: 10000,
        resetTime: 'Per month',
        lastCall: lastBedrockCall.toISOString(),
        nextCall: nextBedrockCall.toISOString(),
      },
    ];
  }
}
