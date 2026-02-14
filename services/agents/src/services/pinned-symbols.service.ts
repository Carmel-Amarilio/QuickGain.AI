import 'dotenv/config';
import { prismaClient as prisma } from '../lib/prisma.js';

/**
 * Pinned Symbols Manager
 *
 * Ensures we NEVER forget bought stocks by automatically pinning:
 * - All open positions (priority 1000)
 * - Recently closed positions (priority 500, expires after N days)
 * - Manual watchlist additions (priority 100)
 */

export interface PinConfig {
  symbolId?: string;
  symbol?: string;
  reason: 'position_opened' | 'position_closed' | 'watchlist' | 'manual';
  priority?: number;
  expiresAt?: Date;
}

export interface PinnedSymbolInfo {
  symbol: string;
  symbolId: string;
  reason: string;
  priority: number;
  pinnedAt: Date;
  expiresAt: Date | null;
  daysUntilExpiry: number | null;
  position?: {
    quantity: number;
    avgEntryPrice: number;
    currentPrice: number;
    unrealizedPnL: number;
  };
}

export class PinnedSymbolsService {
  // Configuration
  private readonly POSITION_PRIORITY = 1000;           // Highest priority for open positions
  private readonly CLOSED_POSITION_PRIORITY = 500;     // Medium priority for recently closed
  private readonly WATCHLIST_PRIORITY = 100;           // Lower priority for watchlist
  private readonly CLOSED_POSITION_EXPIRY_DAYS = parseInt(process.env.PINNED_CLOSED_EXPIRY_DAYS || '30', 10);

  /**
   * Pin a symbol
   */
  async pinSymbol(config: PinConfig): Promise<void> {
    let symbolId = config.symbolId;

    // If symbolId not provided, look up by symbol string
    if (!symbolId && config.symbol) {
      const symbolRecord = await prisma.symbol.findUnique({
        where: { symbol: config.symbol },
      });

      if (!symbolRecord) {
        throw new Error(`Symbol ${config.symbol} not found`);
      }

      symbolId = symbolRecord.id;
    }

    if (!symbolId) {
      throw new Error('Must provide either symbolId or symbol');
    }

    // Determine priority based on reason
    let priority = config.priority;
    if (!priority) {
      switch (config.reason) {
        case 'position_opened':
          priority = this.POSITION_PRIORITY;
          break;
        case 'position_closed':
          priority = this.CLOSED_POSITION_PRIORITY;
          break;
        case 'watchlist':
          priority = this.WATCHLIST_PRIORITY;
          break;
        case 'manual':
          priority = config.priority || this.WATCHLIST_PRIORITY;
          break;
      }
    }

    // Determine expiry
    let expiresAt = config.expiresAt;
    if (!expiresAt && config.reason === 'position_closed') {
      // Closed positions expire after N days
      expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + this.CLOSED_POSITION_EXPIRY_DAYS);
    }

    // Upsert pinned symbol
    await prisma.pinnedSymbol.upsert({
      where: { symbolId },
      update: {
        reason: config.reason,
        priority,
        expiresAt,
      },
      create: {
        symbolId,
        reason: config.reason,
        priority,
        expiresAt,
      },
    });

    const symbolRecord = await prisma.symbol.findUnique({ where: { id: symbolId } });
    console.log(`📌 Pinned ${symbolRecord?.symbol} (reason: ${config.reason}, priority: ${priority})`);
  }

  /**
   * Unpin a symbol
   */
  async unpinSymbol(symbolIdOrSymbol: string): Promise<void> {
    // Check if it's a symbolId (cuid format) or symbol string
    const isCuid = symbolIdOrSymbol.length > 10;

    if (isCuid) {
      await prisma.pinnedSymbol.delete({
        where: { symbolId: symbolIdOrSymbol },
      });
    } else {
      const symbolRecord = await prisma.symbol.findUnique({
        where: { symbol: symbolIdOrSymbol },
      });

      if (!symbolRecord) {
        throw new Error(`Symbol ${symbolIdOrSymbol} not found`);
      }

      await prisma.pinnedSymbol.delete({
        where: { symbolId: symbolRecord.id },
      });
    }

    console.log(`🔓 Unpinned ${symbolIdOrSymbol}`);
  }

  /**
   * Sync pinned symbols with current positions
   * - Pin all open positions
   * - Mark closed positions for expiry
   * - Remove expired pins
   */
  async syncWithPositions(): Promise<{
    pinned: number;
    unpinned: number;
    expired: number;
  }> {
    console.log('🔄 Syncing pinned symbols with positions...');

    let pinned = 0;
    let unpinned = 0;
    let expired = 0;

    // Step 1: Get all open positions
    const openPositions = await prisma.position.findMany({
      include: { symbol: true },
    });

    // Pin all open positions (or update if already pinned)
    for (const position of openPositions) {
      const existing = await prisma.pinnedSymbol.findUnique({
        where: { symbolId: position.symbolId },
      });

      if (!existing || existing.reason !== 'position_opened') {
        await this.pinSymbol({
          symbolId: position.symbolId,
          reason: 'position_opened',
          priority: this.POSITION_PRIORITY,
          expiresAt: undefined, // Never expires while position is open
        });
        pinned++;
      }
    }

    // Step 2: Check for positions that were closed (symbol pinned but no position)
    const allPinned = await prisma.pinnedSymbol.findMany({
      where: { reason: 'position_opened' },
      include: { symbol: true },
    });

    for (const pin of allPinned) {
      const position = await prisma.position.findUnique({
        where: { symbolId: pin.symbolId },
      });

      if (!position) {
        // Position was closed - update to closed status with expiry
        await this.pinSymbol({
          symbolId: pin.symbolId,
          reason: 'position_closed',
          priority: this.CLOSED_POSITION_PRIORITY,
        });
        unpinned++;
      }
    }

    // Step 3: Remove expired pins
    const now = new Date();
    const expiredPins = await prisma.pinnedSymbol.findMany({
      where: {
        expiresAt: {
          lte: now,
        },
      },
    });

    for (const pin of expiredPins) {
      await prisma.pinnedSymbol.delete({
        where: { id: pin.id },
      });
      expired++;
    }

    console.log(`✅ Sync complete: ${pinned} pinned, ${unpinned} marked for expiry, ${expired} expired`);

    return { pinned, unpinned, expired };
  }

  /**
   * Get all pinned symbols with details
   */
  async getAllPinned(): Promise<PinnedSymbolInfo[]> {
    const pinned = await prisma.pinnedSymbol.findMany({
      include: { symbol: true },
      orderBy: { priority: 'desc' },
    });

    const results: PinnedSymbolInfo[] = [];

    for (const pin of pinned) {
      // Get position if exists
      const position = await prisma.position.findUnique({
        where: { symbolId: pin.symbolId },
      });

      // Calculate days until expiry
      let daysUntilExpiry: number | null = null;
      if (pin.expiresAt) {
        const now = new Date();
        const diffMs = pin.expiresAt.getTime() - now.getTime();
        daysUntilExpiry = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
      }

      results.push({
        symbol: pin.symbol.symbol,
        symbolId: pin.symbolId,
        reason: pin.reason,
        priority: pin.priority,
        pinnedAt: pin.createdAt,
        expiresAt: pin.expiresAt,
        daysUntilExpiry,
        position: position
          ? {
              quantity: position.quantity,
              avgEntryPrice: position.avgEntryPrice,
              currentPrice: position.currentPrice,
              unrealizedPnL: position.unrealizedPnL,
            }
          : undefined,
      });
    }

    return results;
  }

  /**
   * Get pinned symbols by reason
   */
  async getPinnedByReason(reason: string): Promise<string[]> {
    const pinned = await prisma.pinnedSymbol.findMany({
      where: { reason },
      include: { symbol: true },
      orderBy: { priority: 'desc' },
    });

    return pinned.map(p => p.symbol.symbol);
  }

  /**
   * Get count of pinned symbols by category
   */
  async getPinnedStats(): Promise<{
    total: number;
    byReason: Record<string, number>;
    withPositions: number;
    expiringWithin7Days: number;
  }> {
    const allPinned = await this.getAllPinned();

    const byReason: Record<string, number> = {};
    let withPositions = 0;
    let expiringWithin7Days = 0;

    for (const pin of allPinned) {
      // Count by reason
      byReason[pin.reason] = (byReason[pin.reason] || 0) + 1;

      // Count with positions
      if (pin.position) {
        withPositions++;
      }

      // Count expiring soon
      if (pin.daysUntilExpiry !== null && pin.daysUntilExpiry <= 7) {
        expiringWithin7Days++;
      }
    }

    return {
      total: allPinned.length,
      byReason,
      withPositions,
      expiringWithin7Days,
    };
  }

  /**
   * Add symbol to watchlist (manual pin)
   */
  async addToWatchlist(symbol: string): Promise<void> {
    const symbolRecord = await prisma.symbol.findUnique({
      where: { symbol },
    });

    if (!symbolRecord) {
      // Symbol not in database - create it
      const newSymbol = await prisma.symbol.create({
        data: {
          symbol,
          name: symbol, // Use symbol as name if not known
          exchange: 'UNKNOWN',
          type: 'STOCK',
          isActive: true,
        },
      });

      await this.pinSymbol({
        symbolId: newSymbol.id,
        reason: 'watchlist',
        priority: this.WATCHLIST_PRIORITY,
      });
    } else {
      await this.pinSymbol({
        symbolId: symbolRecord.id,
        reason: 'watchlist',
        priority: this.WATCHLIST_PRIORITY,
      });
    }
  }

  /**
   * Remove symbol from watchlist
   */
  async removeFromWatchlist(symbol: string): Promise<void> {
    const symbolRecord = await prisma.symbol.findUnique({
      where: { symbol },
    });

    if (!symbolRecord) {
      throw new Error(`Symbol ${symbol} not found`);
    }

    const pin = await prisma.pinnedSymbol.findUnique({
      where: { symbolId: symbolRecord.id },
    });

    if (!pin || pin.reason !== 'watchlist') {
      throw new Error(`Symbol ${symbol} is not in watchlist`);
    }

    await this.unpinSymbol(symbolRecord.id);
  }

  /**
   * Auto-pin on position open (called from trading service)
   */
  async onPositionOpened(symbolId: string): Promise<void> {
    await this.pinSymbol({
      symbolId,
      reason: 'position_opened',
      priority: this.POSITION_PRIORITY,
    });
  }

  /**
   * Auto-update on position close (called from trading service)
   */
  async onPositionClosed(symbolId: string): Promise<void> {
    await this.pinSymbol({
      symbolId,
      reason: 'position_closed',
      priority: this.CLOSED_POSITION_PRIORITY,
    });
  }
}

// Singleton instance
export const pinnedSymbolsService = new PinnedSymbolsService();
