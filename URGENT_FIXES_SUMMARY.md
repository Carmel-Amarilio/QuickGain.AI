# Urgent Fixes Applied - 2026-02-14

## Issues Identified:
1. Only 10 symbols in database (not 200!)
2. Tier1 scanning only 10-16 symbols (should be 300-600)
3. LLM threshold too high (65 vs scores of ~60)
4. No hot discovery beyond static symbols

---

## Fixes Applied:

### ✅ 1. Lowered LLM Threshold: 65 → 50
**File**: `.env`
```
MIN_QUANT_SCORE_FOR_LLM=50
```
**Impact**: Symbols with scores 50-64 will now qualify for LLM analysis

---

### ✅ 2. Increased Tier1 Coverage: 300+ symbols minimum
**File**: `services/agents/src/services/market-scanner.service.ts:154-158`

**Before**:
```typescript
const tier1Budget = Math.floor(remainingBudget * 0.7); // 70% only
```

**After**:
```typescript
const tier1Budget = Math.max(
  300, // MINIMUM: Always scan at least 300 symbols
  Math.floor(remainingBudget * 0.85) // Use 85% of budget
);
```

**Impact**: Scanner will now scan 300-600 symbols per cycle instead of 10-90

---

### ✅ 3. Reduced Tier2 Budget (API limitation workaround)
**File**: `services/agents/src/services/market-scanner.service.ts:166-170`

**Before**:
```typescript
const tier2Budget = Math.floor(remainingBudget * 0.25); // 25%
```

**After**:
```typescript
const tier2Budget = Math.floor(remainingBudget * 0.10); // 10% (limited by 403 Forbidden)
```

**Reason**: Finnhub free tier doesn't support candles, so reduce wasted budget allocation

---

### ⚠️ 4. CRITICAL: Database Only Has 10 Symbols!

**Root Cause**: Symbol universe was never fully seeded

**Current State**:
```
📊 Priority queue: 10 symbols (0 pinned, 10 hot)
✅ [Stage A] Scored 10/10 symbols
```

**Required Action**: Run seed script to populate 200 symbols

**Script Location**: `services/agents/src/seed-universe.ts`

**Manual Workaround**:
```bash
# Option 1: Run seed script (if accessible)
docker-compose exec agents npm run seed

# Option 2: Add symbols via backend API
# Option 3: Import LIQUID_200 directly into database
```

---

## Expected Results After Database Seed:

| Metric | Current | After Seed |
|--------|---------|------------|
| Symbols in DB | **10** | **200** |
| Tier1 scans | 10 | **300-500** |
| Stage A qualified | 2 | **40-80** |
| LLM candidates | 2 | **30-50** |
| Budget usage | 1-5% | **60-85%** |

---

## Next Steps:

1. **URGENT**: Seed database with LIQUID_200 symbols
   - Currently only 10 symbols total
   - Need 200 for proper market coverage

2. **Verify** after seeding:
   - Priority queue should show ~200 symbols
   - Tier1 should scan 300+ symbols
   - Stage A should qualify 40-80 candidates
   - LLM should receive 30-50 symbols

3. **Monitor** for 1-2 cycles:
   - Score distribution (should be wider with more symbols)
   - Budget utilization (should hit 60-85%)
   - Universe discovery (hot movers being found)

---

## Code Changes Summary:

### Files Modified:
1. `.env` - MIN_QUANT_SCORE_FOR_LLM: 65 → 50
2. `services/agents/src/services/market-scanner.service.ts`:
   - Tier1 budget: minimum 300 symbols, use 85% of budget
   - Tier2 budget: reduced to 10% (API limitation)
   - Added Tier1 fallback for LLM selection

### Files Created:
1. `SCORING_FIX_SUMMARY.md` - Original scoring variance fixes
2. `URGENT_FIXES_SUMMARY.md` - This file

---

## Rollback Instructions:

If issues arise:

1. **Revert .env threshold**:
   ```
   MIN_QUANT_SCORE_FOR_LLM=65
   ```

2. **Revert Tier1 budget** (market-scanner.service.ts:154):
   ```typescript
   const tier1Budget = Math.floor(remainingBudget * 0.7);
   ```

3. **Database seed is safe** - can't be rolled back, but won't break anything

---

## Status: ⚠️ PARTIALLY DEPLOYED

✅ Code changes deployed (restart required)
✅ Environment variables updated
❌ **Database seed REQUIRED** - only 10 symbols present
⏳ Awaiting restart + seed

---

## Technical Debt:

1. Finnhub free tier doesn't support candles (403 Forbidden)
   - Consider upgrading API tier OR
   - Use alternative data source for Tier2

2. Seed script not accessible in container
   - Add npm script to package.json OR
   - Create database migration for initial seed

3. Stage A and Market Scanner are separate pipelines
   - May want to consolidate or clarify which one is primary
   - Dashboard currently shows Stage A metrics, not Market Scanner
