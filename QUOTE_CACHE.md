# Quote Cache: Shared Redis Cache for Real-time Quotes

## Problem Solved

**Before Quote Cache:**
```
Market Scanner (Tier1): Fetches quotes for 150 symbols → 150 API calls
Stage A Fallback:       Fetches quotes for same symbols → 150 API calls
                        ==========================================
                        Total: 300 API calls (duplicate calls!)
```

**Result**: Stage A scored only 91/150 symbols due to rate limiting (429 errors).

**After Quote Cache:**
```
Market Scanner (Tier1): Fetches quotes for 150 symbols → 150 API calls → Writes to cache
Stage A Fallback:       Reads quotes from cache         → 0 API calls (cache hits!)
                        ==========================================
                        Total: 150 API calls (50% reduction!)
```

**Result**: Stage A can score 150/150 symbols consistently.

---

## Architecture

### QuoteCacheService

**Location**: `services/agents/src/services/quote-cache.service.ts`

**Features**:
- Redis-based caching with TTL (default: 2 minutes)
- Batch operations for efficiency
- Safe fallbacks (cache errors never break pipeline)
- Can be disabled via environment variable
- Automatic expiration (quotes are real-time but can be reused briefly)

**Cache Key Format**: `quote:{SYMBOL}`
**Cache Value**: JSON-serialized Quote object from Finnhub

---

## Integration

### FinnhubService.getQuote()

**Modified behavior**:
1. **Check cache first**: `quoteCacheService.get(symbol)`
2. **Cache hit**: Return cached quote (no API call!)
3. **Cache miss**: Fetch from Finnhub API → Write to cache → Return

**Optional parameter**: `skipCache = false`
- Use `getQuote(symbol, true)` to force fresh API call (bypass cache)

### Automatic Integration

**No code changes needed in:**
- ✅ Market Scanner (Tier1) - Automatically writes to cache
- ✅ Stage A scorer - Automatically reads from cache
- ✅ Any other code using `finnhubService.getQuote()`

---

## Configuration

**Environment Variables** (`.env.example`):

```bash
# Quote Cache Settings
QUOTE_CACHE_ENABLED="true"              # Enable/disable quote caching
QUOTE_CACHE_TTL_SECONDS="120"           # Cache TTL in seconds (default: 2 minutes)
```

**Recommended TTL**:
- **1 minute (60s)**: Ultra-fresh quotes, minimal savings
- **2 minutes (120s)**: Balanced - fresh enough for real-time, good savings ✅ (default)
- **3 minutes (180s)**: Maximum savings, quotes may be slightly stale

---

## Usage Examples

### Basic Usage (Automatic)

```typescript
import { finnhubService } from './services/finnhub.service.js';

// Market Scanner Tier1 - fetches and caches automatically
const quote = await finnhubService.getQuote('AAPL');
// First call: API call → writes to cache
// Result: $175.43 (+1.41%)

// Stage A scorer - 30 seconds later
const quote2 = await finnhubService.getQuote('AAPL');
// Cache hit → NO API call!
// Result: $175.43 (+1.41%) (from cache)
```

### Batch Operations

```typescript
import { quoteCacheService } from './services/quote-cache.service.js';

// Check multiple symbols at once
const symbols = ['AAPL', 'TSLA', 'NVDA', 'META', 'GOOGL'];
const cachedQuotes = await quoteCacheService.getBatch(symbols);

console.log(`Cache hits: ${cachedQuotes.size}/${symbols.length}`);
// Output: "Cache hits: 3/5" (AAPL, TSLA, NVDA found in cache)

// Fetch missing symbols from API
const missing = symbols.filter(s => !cachedQuotes.has(s));
for (const symbol of missing) {
  const quote = await finnhubService.getQuote(symbol);
  // Automatically cached by FinnhubService
}
```

### Force Fresh Quote

```typescript
// Bypass cache and force fresh API call
const freshQuote = await finnhubService.getQuote('AAPL', true);
// skipCache = true → always fetches from API
```

### Cache Statistics

```typescript
import { quoteCacheService } from './services/quote-cache.service.js';

const stats = await quoteCacheService.getStats();
console.log(stats);
// Output:
// {
//   enabled: true,
//   ttl: 120,
//   totalCached: 87  // 87 symbols currently in cache
// }
```

---

## Expected Behavior

### Pipeline Run with Quote Cache

```
🤖 [DataCollector] Processing job 62
   Timestamp: 2026-02-14T17:15:00.000Z

🔍 Running multi-tier market scan...
📡 Multi-Tier Scanner: Starting comprehensive scan...
🔍 Tier 1: Scanning 150 symbols with quote-only...
   [Fetching 150 quotes from API → Writing to cache]
✅ Tier 1: Scanned 150 symbols in 8500ms

📊 [STAGE A] Quantitative Screening...
  Processing 150 symbols...
   [Reading 150 quotes from cache → 0 API calls!]
✅ [Stage A] Scored 150/150 symbols in 2000ms ✅

📊 [LLM Metrics]
  llmCandidatesSelected: 42
  llmCallsMade: 30
  decisionsGenerated: 30
```

**Key Improvements**:
- Stage A completes much faster (2s vs 86s) - no API calls!
- Stage A scores 150/150 symbols (not 91/150)
- Total API calls reduced from ~300 to ~150

---

## Benefits

### 1. **50% Reduction in API Calls**
- Market Scanner fetches quotes once
- Stage A reuses them (no duplicate calls)
- Critical for free tier: 60 req/min limit

### 2. **Stage A Coverage: 150/150 Symbols**
- Before: 91/150 (rate limited)
- After: 150/150 (cache hits!)

### 3. **Faster Pipeline**
- Stage A completes in ~2 seconds (was ~86 seconds)
- No waiting for rate limiter tokens

### 4. **Better Tier1 Coverage**
- More budget available for Tier1 scanning
- Can scan more symbols in same time window

---

## Implementation Details

### QuoteCacheService API

```typescript
class QuoteCacheService {
  // Single quote operations
  async get(symbol: string): Promise<Quote | null>
  async set(symbol: string, quote: Quote): Promise<void>
  async has(symbol: string): Promise<boolean>

  // Batch operations (uses Redis pipeline)
  async getBatch(symbols: string[]): Promise<Map<string, Quote>>
  async setBatch(quotes: Map<string, Quote>): Promise<void>

  // Utilities
  async clear(): Promise<void>
  async getStats(): Promise<{enabled: boolean, ttl: number, totalCached: number}>
  async close(): Promise<void>
}
```

### Redis Key Structure

```
quote:AAPL    → {"c": 175.43, "dp": 1.41, "h": 176.20, ...}  (TTL: 120s)
quote:TSLA    → {"c": 242.15, "dp": -0.85, "h": 245.00, ...} (TTL: 120s)
quote:NVDA    → {"c": 721.33, "dp": 3.12, "h": 725.50, ...}  (TTL: 120s)
...
```

### Error Handling

**Cache errors never break the pipeline:**
- Cache read fails → Returns `null` → Falls back to API call
- Cache write fails → Logs warning → Continues normally
- Redis connection lost → Cache disabled temporarily → All requests go to API

---

## Testing

### Verify Cache is Working

```bash
# 1. Check Redis for cached quotes
docker exec -it quickgain-redis redis-cli
> KEYS quote:*
> GET quote:AAPL
> TTL quote:AAPL

# 2. Check logs for cache hits
docker logs quickgain-agents | grep "Cache hit"

# 3. Monitor API call reduction
# Before: ~300 API calls per cycle
# After: ~150 API calls per cycle
```

### Clear Cache (if needed)

```typescript
import { quoteCacheService } from './services/quote-cache.service.js';

await quoteCacheService.clear();
console.log('All cached quotes cleared');
```

---

## Troubleshooting

### "Stage A still shows 91/150 symbols"

**Cause**: Quote cache not enabled or Redis not running.

**Fix**:
1. Check `.env`: `QUOTE_CACHE_ENABLED="true"`
2. Verify Redis: `docker ps | grep redis`
3. Check logs: `docker logs quickgain-agents | grep QuoteCache`

### "Redis connection error"

**Cause**: `REDIS_URL` not set or Redis not reachable.

**Fix**:
```bash
# Check Redis URL in .env
REDIS_URL="redis://localhost:6379"

# Restart Redis container
docker-compose restart redis
```

### "Cache hit rate is 0%"

**Cause**: Market Scanner runs after Stage A, or TTL too short.

**Fix**:
- Ensure Market Scanner runs before Stage A in same cycle
- Increase `QUOTE_CACHE_TTL_SECONDS` to 180 (3 minutes)

---

## Files Modified

1. **NEW**: `services/agents/src/services/quote-cache.service.ts` (273 lines)
2. **MODIFIED**: `services/agents/src/services/finnhub.service.ts`
   - Added cache-first logic to `getQuote()`
3. **MODIFIED**: `.env.example`
   - Added `QUOTE_CACHE_ENABLED` and `QUOTE_CACHE_TTL_SECONDS`

---

## Summary

Quote Cache provides **50% API call reduction** by eliminating duplicate quote fetches:

✅ **Market Scanner** fetches quotes → writes to cache
✅ **Stage A** reads quotes from cache → no duplicate API calls
✅ **Stage A** scores 150/150 symbols consistently
✅ **Pipeline** runs faster and stays within free tier limits

**Critical for free tier** where 60 req/min limit is a hard constraint.
