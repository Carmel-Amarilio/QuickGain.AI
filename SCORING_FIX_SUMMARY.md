# Scoring & Universe Discovery Fix Summary

## Date: 2026-02-14

## 🔴 Problems Identified

1. **Only 10 symbols scanned** (should be hundreds)
2. **Scores stuck at 55-60** (no meaningful variance)
3. **Tier2 never triggered** (0/225 deep scans)
4. **Hot discovery not working** (universe never rebuilt)

---

## ✅ Changes Made

### 1. **Completely Rewrote Tier1 Scoring Function** (PRIORITY FIX)

**File**: `services/agents/src/services/market-scanner.service.ts:302-370`

**OLD Scoring**:
- Base score = 50
- Discrete buckets (if/else)
- Result: Everyone gets 50-60

**NEW Scoring**:
- Base score = 0
- Continuous scoring across 0-100 range
- Multiple weighted signals:
  - Price change momentum: 0-35 points (continuous: 1% = 7pts, 5% = 35pts)
  - Directional strength bonus: 0-10 points (rewards strong trends)
  - Gap analysis: 0-15 points (continuous: 1% gap = 7.5pts)
  - Intraday range/volatility: 0-25 points (continuous: 5% range = 25pts)
  - Volume estimation: 0-20 points (cached data, 2x volume = 20pts)
  - Price position in range: 0-10 points (close near high/low)
  - Penalties for dead stocks (-5 to -10 points)

**Expected Score Distribution**:
- Quiet stocks: 5-20 points
- Normal stocks: 20-40 points
- Active stocks: 40-65 points
- Hot stocks: 65-90+ points

---

### 2. **Fixed Universe Builder Not Rebuilding**

**File**: `services/agents/src/queues/workers/data-collector.worker.ts:10-23`

**OLD Behavior**:
- Build universe only if it doesn't exist
- Never rebuild → hot symbols never discovered
- Discovery strategies (movers, volume, news, volatility) only run once

**NEW Behavior**:
- Rebuild every `UNIVERSE_SCAN_INTERVAL_MINUTES` (default: 15 min)
- Continuously discovers hot symbols using 4 strategies:
  - Movers (top gainers/losers)
  - Volume spikes (unusual volume)
  - News-triggered (fresh headlines)
  - Volatility breakouts (ATR spikes, Bollinger squeezes)
- Logs universe age and auto-rebuilds when stale

---

### 3. **Lowered Tier2 Threshold** (TEMPORARY FOR TESTING)

**File**: `services/agents/src/services/market-scanner.service.ts:99`

**Change**: 60 → 55

**Purpose**: Validate that Tier2 deep scans actually run now that scores have variance

**Note**: This is temporary. Once scoring is validated, we can raise it back to 60-65.

---

### 4. **Added Better Logging**

**Files**:
- `services/agents/src/services/market-scanner.service.ts`
- `services/agents/src/queues/workers/data-collector.worker.ts`

**New Logs**:
- Priority queue breakdown (pinned + hot + discovery counts)
- Tier1 queue size vs budget
- Score distribution (min, max, avg)
- Universe rebuild status and age
- Budget allocation visibility

---

## 📊 Expected Results After Fix

### Tier1 Scan:
- **Symbols scanned**: 400-630 (uses 70% of 900 req budget)
- **Score range**: 0-100 with real dispersion
- **Budget utilization**: ~70% for Tier1 (up from 1.1%)

### Tier2 Deep Scan:
- **Candidates qualified**: Top 20% OR score ≥ 55
- **Expected count**: 80-150 symbols (vs current 0)
- **Budget allocation**: ~25% of 900 = 225 requests

### Tier3 LLM:
- **Top candidates**: 30 symbols (configurable via `TOP_N_TO_LLM`)
- **Expected increase**: From 2 LLM calls → 30+ per cycle

### Hot Discovery:
- **Universe refresh**: Every 15 minutes
- **Discovery strategies**: 4 active strategies finding new symbols
- **Hot symbol count**: 50-100 (vs current ~0)

---

## 🧪 Testing Checklist

After restarting the system, verify:

1. ✅ **Score Variance**: Check logs for score range (should be 0-100, not 55-60)
2. ✅ **Tier1 Count**: Verify hundreds of symbols scanned (not 10)
3. ✅ **Tier2 Activation**: Confirm Tier2 deep scans run (>0 symbols)
4. ✅ **Universe Discovery**: Check hot symbols discovered (>0 after 15 min)
5. ✅ **LLM Calls**: Verify 20-30 symbols sent to LLM (not 2)
6. ✅ **Budget Usage**: Confirm 60-80% budget utilization (not 1.1%)

---

## 🔧 Configuration

Relevant env vars (already set in `.env.example`):

```bash
# Tier2 Threshold (TEMP: lowered for testing)
TIER2_SCORE_THRESHOLD="55"              # Raise to 60-65 after validation

# Universe Discovery
UNIVERSE_SCAN_INTERVAL_MINUTES="15"     # Hot symbol refresh rate
UNIVERSE_MIN_HOTNESS="40"               # Minimum score to include in universe
UNIVERSE_MAX_HOT_SYMBOLS="100"          # Max hot symbols to track

# Scanner Budget
SCAN_CYCLE_MINUTES="15"                 # 15 min = 900 requests available
TIER2_TOP_PCT="0.20"                    # Top 20% get deep scan
TOP_N_TO_LLM="30"                       # Top 30 get LLM analysis
```

---

## 📝 Next Steps

1. **Restart the system** to apply changes
2. **Monitor logs** for score distribution and scan counts
3. **Validate Tier2 runs** (check for >0 deep scans)
4. **After validation**: Consider raising `TIER2_SCORE_THRESHOLD` back to 60-65
5. **Tune scoring weights** if needed (currently weighted toward price change)

---

## 🚨 Rollback Instructions

If scoring creates issues:

1. Revert `computeTier1Score()` to use base score of 30-40 (middle ground)
2. Keep universe rebuild logic (that's a critical fix)
3. Raise `TIER2_SCORE_THRESHOLD` back to 60

---

## Technical Debt Notes

- Volume scoring still uses cached bars (not live quote volume) - acceptable for Tier1
- Score weights may need tuning based on actual market data distribution
- Consider adding volatility percentile scoring in future iteration
