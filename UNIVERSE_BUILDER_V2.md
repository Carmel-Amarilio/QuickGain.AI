# Universe Builder V2: News-First + Quote-Wide Discovery

## Overview

Universe Builder V2 implements a **fully dynamic symbol discovery system** that builds the trading universe from real-time market data instead of static lists.

The universe is always:
```
Universe = PinnedSymbols (owned positions) + HotStocks (discovered dynamically)
```

---

## Architecture

### Two-Source Discovery:

#### 1. **News-First Discovery** (Primary) 📰
Extract trending tickers from market news and score by impact.

**How it works**:
- Fetch market news from Finnhub every 30 minutes (configurable)
- Extract ticker symbols from headlines and articles
- Score each ticker by:
  - **Recency** (0-40 pts): News from last 1-6 hours
  - **Mention count** (0-30 pts): How many times mentioned
  - **Impact keywords** (0-30 pts): earnings, FDA, acquisition, etc.

**Impact Keywords**:
```
earnings, guidance, fda, approval, acquisition, merger,
lawsuit, upgrade, downgrade, bankruptcy, partnership,
breakthrough, scandal, ceo, dividend, split, buyout, patent
```

**Output**: NewsHot candidates with news impact scores (0-100)

---

#### 2. **Quote-Wide Discovery** (Secondary) 📊
Scan hundreds of symbols using quote-only (1 API call each) for price/volume movement.

**How it works**:
- Scan up to 500 symbols per cycle (configurable)
- For each symbol:
  - Fetch quote (current price, change %, range, etc.)
  - Calculate from cached data: relative volume spike
  - Apply safety filter: price > $3 USD (no penny stocks)

**Scoring**:
- **Price movement** (0-45 pts): `abs(%change) × 9` (±5% = 45pts)
- **Intraday range** (0-35 pts): `range% × 7` (5% range = 35pts)
- **Volume spike** (0-20 pts): `(relVol - 1) × 20` (2x volume = 20pts)

**Output**: QuoteHot candidates with quote scores (0-100)

---

### Merge into HotStocks 🔥

Combine both sources with weighted scoring:

```
Hotness Score = (0.45 × newsImpact) + (0.55 × quoteScore)
```

**Why 45/55 weighting?**
- News is powerful but can be noise (45%)
- Price action is harder signal (55%)
- Stocks appearing in BOTH sources get boosted (up to 100pts)

**Discovery Source Tags**:
- `NEWS`: Found only in news
- `QUOTE`: Found only in quote scan
- `BOTH`: Found in both (highest confidence)

---

### Final Universe Assembly 🌍

```
Priority 1: PinnedSymbols (owned positions - NEVER drop)
Priority 2: HotStocks (sorted by hotness descending)
```

**Safety Filters**:
- Minimum price: $3 USD
- Minimum hotness score: 30/100
- Maximum universe size: 200 symbols (configurable)

---

## API Usage

### Finnhub APIs Required:

#### ✅ **Market News** (Available - FREE)
```
Endpoint: GET /news?category=general&token={API_KEY}
Rate Limit: Part of 60 req/min quota
Free Tier: ✅ Yes
```

**Returns**:
```json
[
  {
    "category": "company",
    "datetime": 1676476800,
    "headline": "Apple Reports Record Q1 Earnings",
    "source": "Reuters",
    "summary": "Apple Inc. announced...",
    "url": "https://..."
  }
]
```

#### ✅ **Quote** (Available - FREE)
```
Endpoint: GET /quote?symbol={SYMBOL}&token={API_KEY}
Rate Limit: 60 req/min (1 req per symbol)
Free Tier: ✅ Yes
```

**Returns**:
```json
{
  "c": 175.43,  // Current price
  "d": 2.43,    // Change
  "dp": 1.41,   // Percent change
  "h": 176.2,   // High
  "l": 174.8,   // Low
  "o": 175.0,   // Open
  "pc": 173.0   // Previous close
}
```

---

## Configuration (Environment Variables)

```bash
# Universe Builder V2: News-first + Quote-wide Discovery
UNIVERSE_TARGET_SIZE="200"              # Target total universe size
NEWS_REFRESH_MINUTES="30"               # How often to refresh market news
QUOTE_SCAN_BATCH_SIZE="500"             # Max symbols to scan with quote
MIN_SYMBOL_PRICE="3.0"                  # Minimum stock price (filter pennies)
MIN_HOTNESS_SCORE="30"                  # Minimum hotness to include (0-100)
UNIVERSE_SCAN_INTERVAL_MINUTES="15"     # Universe rebuild interval
```

---

## Database Schema

### UniverseSnapshot (persisted every rebuild)

```typescript
{
  timestamp: Date,
  pinnedSymbols: string[],              // Owned positions
  hotStocks: HotStockCandidate[],       // Discovered symbols
  totalUniverse: string[],              // Merged final list
  metrics: {
    pinnedCount: number,
    hotCount: number,
    newsHotCount: number,               // From news only
    quoteHotCount: number,              // From quotes only
    totalCount: number,
    newsApiCalls: number,               // API quota tracking
    quoteApiCalls: number
  }
}
```

### HotStockCandidate

```typescript
{
  symbol: string,
  name: string,
  hotnessScore: number,                 // 0-100 composite
  newsImpactScore: number,              // 0-100 from news
  quoteScore: number,                   // 0-100 from price/volume
  discoverySource: 'NEWS' | 'QUOTE' | 'BOTH',
  features: {
    priceChangePct?: number,
    intradayRangePct?: number,
    relativeVolume?: number,
    mentionCount?: number,
    impactKeywords?: string[]
  },
  timestamp: Date
}
```

---

## Usage

### In Data Collector Worker:

```typescript
import { universeBuilderV2 } from '../../services/universe-builder-v2.service.js';

// Build universe (runs every 15 minutes)
const universe = await universeBuilderV2.buildUniverse();

console.log(`Built universe: ${universe.metrics.totalCount} symbols`);
console.log(`  ${universe.metrics.pinnedCount} pinned (owned)`);
console.log(`  ${universe.metrics.hotCount} hot (discovered)`);
console.log(`  Top hot: ${universe.hotStocks[0].symbol} (${universe.hotStocks[0].hotnessScore})`);
```

### Retrieve Current Universe:

```typescript
const current = await universeBuilderV2.getCurrentUniverse();

if (current) {
  console.log(`Universe age: ${Date.now() - current.timestamp.getTime()}ms`);
  console.log(`Total symbols: ${current.totalUniverse.length}`);
}
```

---

## Expected Behavior

### Typical Run Output:

```
🌍 Universe Builder V2: Starting dynamic discovery...
📌 Pinned symbols: 3 (owned positions)
📰 Running News-first discovery...
   Retrieved 50 market news items
   Found 12 news-hot candidates
📊 Running Quote-wide discovery...
   Scanning 500 symbols with quote-only...
   Found 28 quote-hot candidates
🔥 Merging News + Quote into HotStocks...
   Total HotStocks: 35 (min hotness: 30)
✅ Universe built in 45320ms
   Breakdown: 3 pinned + 35 hot = 38 total
   API calls: 1 news + 500 quotes = 501 total
   Top 10 hottest:
     1. NVDA (87) - BOTH
     2. TSLA (82) - BOTH
     3. META (76) - NEWS
     4. AMD (71) - QUOTE
     5. AAPL (68) - BOTH
     ...
```

### Metrics Breakdown:

| Source | Count | API Calls | Score Weight |
|--------|-------|-----------|--------------|
| News-First | 12 | 1 | 45% |
| Quote-Wide | 28 | 500 | 55% |
| **Both** | 7 | - | 100% (boosted) |
| **Total HotStocks** | **35** | **501** | - |
| **+ Pinned** | **3** | 0 | Always included |
| **= Universe** | **38** | **501** | - |

---

## Performance Characteristics

### API Quota Usage:

- **News refresh**: 1 call per 30 min = ~48 calls/day
- **Quote scan**: 500 calls per 15 min = ~48,000 calls/day (WAY over free tier!)

**⚠️ Rate Limit Concern**: Quote-wide scanning 500 symbols at 60 req/min would take ~8.3 minutes.

**Solution**: The service uses `waitForTokens()` which paces requests automatically to stay within 60/min limit.

### Timing:

- News discovery: ~2-5 seconds (1 API call + processing)
- Quote discovery: ~8-10 minutes (500 symbols @ 60 req/min)
- Total cycle: ~10-12 minutes

---

## Advantages Over Static Lists

| Static LIQUID_200 | Dynamic Universe V2 |
|-------------------|---------------------|
| Fixed symbols | Adapts to market |
| Misses breakouts | Catches news-driven movers |
| No position tracking | Never forgets owned stocks |
| Manual updates | Fully automated |
| Same symbols daily | Fresh hot stocks every cycle |

---

## Future Enhancements

1. **Social Sentiment Integration**: Add Twitter/Reddit mention tracking
2. **Sector Rotation**: Identify rotating sectors and scan those specifically
3. **Earnings Calendar**: Pre-load symbols with upcoming earnings
4. **Smarter Ticker Extraction**: Use NER (Named Entity Recognition) for better symbol extraction from news
5. **Historical Hotness Decay**: Reduce scores for symbols that were hot yesterday but cooled off

---

## Troubleshooting

### "No news-hot candidates found"

**Cause**: Finnhub market news may be limited on free tier or no impactful news today.

**Fix**: Lower `MIN_HOTNESS_SCORE` to accept lower-scoring symbols.

### "Quote discovery taking too long"

**Cause**: Scanning 500 symbols at 60 req/min takes ~8 minutes.

**Fix**: Reduce `QUOTE_SCAN_BATCH_SIZE` to 200-300 for faster cycles.

### "Only 10 symbols in universe"

**Cause**: Database has only 10 active symbols seeded.

**Fix**: Run `seed-universe.ts` to populate LIQUID_200 into the database.

---

## Files Modified

1. **NEW**: `services/agents/src/services/universe-builder-v2.service.ts` (618 lines)
2. **UPDATED**: `services/agents/src/queues/workers/data-collector.worker.ts`
3. **UPDATED**: `.env.example` (V2 configuration section)

---

## Summary

Universe Builder V2 provides **fully autonomous symbol discovery** using the best free approach:

✅ **News-First**: Catches breaking stories and high-impact events
✅ **Quote-Wide**: Identifies price/volume movers before news breaks
✅ **Pinned Positions**: Never forgets owned stocks
✅ **Safety Filters**: Avoids penny stocks and low-quality symbols
✅ **Adaptive Scoring**: Symbols in both sources get highest priority

**Result**: A dynamic, market-responsive universe that finds opportunities traditional static lists would miss.
