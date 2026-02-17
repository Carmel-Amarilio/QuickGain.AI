import 'dotenv/config';
import { prismaClient as prisma } from '../lib/prisma.js';

/**
 * Scan Session Tracker
 *
 * Tracks multi-tier scan cycles across the 15-minute window.
 * Persists scan progress so cycles can complete reliably even under rate limits.
 */

export interface ScanSessionState {
  sessionId: string;
  status: 'in_progress' | 'completed' | 'failed';
  startedAt: Date;
  completedAt?: Date;

  // Progress tracking
  totalSymbols: number;
  symbolsScanned: number;
  tier1Count: number;
  tier2Count: number;
  llmCount: number;

  // Scan quality
  dataFreshness: 'fresh' | 'stale' | 'partial';
  lastQuotesUpdatedAt?: Date;

  // Metadata
  cycleWindowMinutes: number;
  requestsUsed: number;
  requestsAvailable: number;
}

export class ScanSessionService {
  private currentSession: ScanSessionState | null = null;
  private readonly CYCLE_WINDOW_MINUTES = parseInt(process.env.SCAN_CYCLE_MINUTES || '15', 10);
  private readonly STALE_THRESHOLD_MINUTES = 20; // Data older than 20 minutes is stale

  /**
   * Start a new scan session
   */
  async startSession(totalSymbols: number): Promise<ScanSessionState> {
    const sessionId = `scan_${Date.now()}`;
    const startedAt = new Date();

    this.currentSession = {
      sessionId,
      status: 'in_progress',
      startedAt,
      totalSymbols,
      symbolsScanned: 0,
      tier1Count: 0,
      tier2Count: 0,
      llmCount: 0,
      dataFreshness: 'partial',
      cycleWindowMinutes: this.CYCLE_WINDOW_MINUTES,
      requestsUsed: 0,
      requestsAvailable: 0,
    };

    // Persist to database
    await this.persistSession();

    console.log(`📊 [ScanSession] Started: ${sessionId} (${totalSymbols} symbols)`);
    return this.currentSession;
  }

  /**
   * Update session progress
   */
  async updateProgress(update: {
    symbolsScanned?: number;
    tier1Count?: number;
    tier2Count?: number;
    llmCount?: number;
    requestsUsed?: number;
    requestsAvailable?: number;
  }): Promise<void> {
    if (!this.currentSession) return;

    if (update.symbolsScanned !== undefined) {
      this.currentSession.symbolsScanned = update.symbolsScanned;
    }
    if (update.tier1Count !== undefined) {
      this.currentSession.tier1Count = update.tier1Count;
    }
    if (update.tier2Count !== undefined) {
      this.currentSession.tier2Count = update.tier2Count;
    }
    if (update.llmCount !== undefined) {
      this.currentSession.llmCount = update.llmCount;
    }
    if (update.requestsUsed !== undefined) {
      this.currentSession.requestsUsed = update.requestsUsed;
    }
    if (update.requestsAvailable !== undefined) {
      this.currentSession.requestsAvailable = update.requestsAvailable;
    }

    // Update data freshness
    this.currentSession.lastQuotesUpdatedAt = new Date();
    this.currentSession.dataFreshness = this.calculateDataFreshness();

    await this.persistSession();
  }

  /**
   * Complete the current session
   */
  async completeSession(success: boolean = true): Promise<void> {
    if (!this.currentSession) return;

    this.currentSession.status = success ? 'completed' : 'failed';
    this.currentSession.completedAt = new Date();
    this.currentSession.dataFreshness = this.calculateDataFreshness();

    await this.persistSession();

    const duration = this.currentSession.completedAt.getTime() - this.currentSession.startedAt.getTime();
    console.log(
      `✅ [ScanSession] Completed: ${this.currentSession.sessionId} ` +
      `(${this.currentSession.symbolsScanned}/${this.currentSession.totalSymbols} symbols in ${(duration / 1000).toFixed(1)}s)`
    );

    this.currentSession = null;
  }

  /**
   * Get current session state
   */
  getCurrentSession(): ScanSessionState | null {
    return this.currentSession;
  }

  /**
   * Get the latest completed session
   */
  async getLatestCompletedSession(): Promise<ScanSessionState | null> {
    try {
      const latest = await prisma.eventLog.findFirst({
        where: {
          category: 'MARKET_DATA',
          metadata: {
            path: ['type'],
            equals: 'scan_session',
          },
        },
        orderBy: { timestamp: 'desc' },
      });

      if (!latest || !latest.metadata) return null;

      const metadata = latest.metadata as any;
      return {
        sessionId: metadata.sessionId || 'unknown',
        status: metadata.status || 'completed',
        startedAt: new Date(metadata.startedAt),
        completedAt: metadata.completedAt ? new Date(metadata.completedAt) : undefined,
        totalSymbols: metadata.totalSymbols || 0,
        symbolsScanned: metadata.symbolsScanned || 0,
        tier1Count: metadata.tier1Count || 0,
        tier2Count: metadata.tier2Count || 0,
        llmCount: metadata.llmCount || 0,
        dataFreshness: metadata.dataFreshness || 'stale',
        lastQuotesUpdatedAt: metadata.lastQuotesUpdatedAt ? new Date(metadata.lastQuotesUpdatedAt) : undefined,
        cycleWindowMinutes: metadata.cycleWindowMinutes || 15,
        requestsUsed: metadata.requestsUsed || 0,
        requestsAvailable: metadata.requestsAvailable || 0,
      };
    } catch (error) {
      console.error('Failed to get latest session:', error);
      return null;
    }
  }

  /**
   * Calculate data freshness based on last update time
   */
  private calculateDataFreshness(): 'fresh' | 'stale' | 'partial' {
    if (!this.currentSession?.lastQuotesUpdatedAt) {
      return 'partial';
    }

    const ageMinutes = (Date.now() - this.currentSession.lastQuotesUpdatedAt.getTime()) / (1000 * 60);

    if (ageMinutes <= this.STALE_THRESHOLD_MINUTES) {
      return 'fresh';
    }

    return 'stale';
  }

  /**
   * Check if current data is stale
   */
  async isDataStale(): Promise<boolean> {
    const latest = await this.getLatestCompletedSession();
    if (!latest || !latest.lastQuotesUpdatedAt) return true;

    const ageMinutes = (Date.now() - latest.lastQuotesUpdatedAt.getTime()) / (1000 * 60);
    return ageMinutes > this.STALE_THRESHOLD_MINUTES;
  }

  /**
   * Persist session to database
   */
  private async persistSession(): Promise<void> {
    if (!this.currentSession) return;

    try {
      await prisma.eventLog.create({
        data: {
          level: 'INFO',
          category: 'MARKET_DATA',
          message: `Scan session ${this.currentSession.status}: ${this.currentSession.sessionId}`,
          metadata: {
            type: 'scan_session',
            sessionId: this.currentSession.sessionId,
            status: this.currentSession.status,
            startedAt: this.currentSession.startedAt.toISOString(),
            completedAt: this.currentSession.completedAt?.toISOString(),
            totalSymbols: this.currentSession.totalSymbols,
            symbolsScanned: this.currentSession.symbolsScanned,
            tier1Count: this.currentSession.tier1Count,
            tier2Count: this.currentSession.tier2Count,
            llmCount: this.currentSession.llmCount,
            dataFreshness: this.currentSession.dataFreshness,
            lastQuotesUpdatedAt: this.currentSession.lastQuotesUpdatedAt?.toISOString(),
            cycleWindowMinutes: this.currentSession.cycleWindowMinutes,
            requestsUsed: this.currentSession.requestsUsed,
            requestsAvailable: this.currentSession.requestsAvailable,
          } as any,
        },
      });
    } catch (error) {
      console.error('Failed to persist scan session:', error);
    }
  }
}

// Singleton instance
export const scanSessionService = new ScanSessionService();
