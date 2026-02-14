# Fixes Required Before Commit

## Issue 1: Metrics Inconsistency ❌

**Problem**:
- Market Scanner says "Tier 3: 30 symbols qualified for LLM"
- Signal Analysis says "Stage B: 4 AI decisions generated"
- Numbers don't match - confusing!

**Root Cause**:
Two separate pipelines running:
1. **Market Scanner** (Tier1/2/3) - selects 30 candidates but doesn't call LLM
2. **Signal Analysis** (Stage A/B) - independently scores 10 symbols, sends 4 to LLM

**Fix Needed**:
- Add clear counters in both pipelines:
  ```typescript
  metrics: {
    llmCandidatesSelected: number,  // How many qualified
    llmCallsMade: number,           // How many actually called
    decisionsGenerated: number      // How many decisions returned
  }
  ```
- Market Scanner Tier3 should either:
  a) Actually call LLM, OR
  b) Be renamed to "candidates prepared" instead of "qualified for LLM"

---

## Issue 2: Stage A Coverage ❌

**Problem**:
```
Processing 150 symbols...
✅ [Stage A] Scored 10/150 symbols
```
Only 10/150 symbols scored!

**Root Cause**:
Line 174-176 in `stage-a-scorer.service.ts`:
```typescript
if (bars.length < MIN_BARS_REQUIRED) {
  return null; // Insufficient data - SYMBOL NOT SCORED!
}
```

Only 10 symbols have ≥26 cached market bars. The other 140 symbols get skipped.

**Fix Needed**:
Stage A must score ALL symbols. Two options:

**Option A (Quick)**: Fetch quote for symbols without bars
```typescript
if (bars.length < MIN_BARS_REQUIRED) {
  // Fallback: fetch current quote and do basic scoring
  const quote = await finnhubService.getQuote(symbol);
  return this.scoreFromQuote(symbolId, symbol, quote);
}
```

**Option B (Better)**: Use Market Scanner's Tier1 results
- Market Scanner already fetches quotes for all 150 symbols
- Stage A should reuse that data instead of duplicating work
- Requires refactoring to share data between pipelines

**Recommendation**: Implement Option A now (quick fix), refactor to Option B later.

---

## Issue 3: PrismaClientValidationError ❌

**Problem**:
```
❌ [DataCollector] Error: PrismaClientValidationError
    at async UniverseBuilderV2Service.getPinnedSymbols
```

Intermittent error breaking pinned symbol tracking.

**Root Cause**:
Unknown - need to check actual validation error message.

**Fix Needed**:
1. Add try-catch with detailed logging:
```typescript
private async getPinnedSymbols(): Promise<string[]> {
  try {
    const openPositions = await prisma.position.findMany({
      include: { symbol: true },
    });

    const pinnedRecords = await prisma.pinnedSymbol.findMany({
      where: {
        expiresAt: {
          gte: new Date(),
        },
      },
      include: { symbol: true },
    });

    // ... rest of code

  } catch (error) {
    console.error('❌ Error fetching pinned symbols:', error);
    console.error('   Falling back to empty pinned list');
    return []; // Safe fallback - never break the pipeline
  }
}
```

2. Check if `pinnedSymbol.expiresAt` field exists in schema
3. Add validation: ensure all DB queries match schema exactly

---

## Summary

### Must Fix:
1. ✅ Add clear LLM metrics counters
2. ✅ Make Stage A score ALL 150 symbols (not just 10)
3. ✅ Fix/wrap PrismaClientValidationError with safe fallback

### After Fixes, Verify:
```
Expected output:
📊 [Stage A] Scored 150/150 symbols ✅
  Qualified for Stage B: X (score >= 50)

🤖 [Stage B] AI Analysis
  llmCandidatesSelected: X
  llmCallsMade: X
  decisionsGenerated: X

Universe: 0 pinned + 18 hot = 18 total ✅
```

### Then Commit:
- Universe Builder V2
- Scoring variance fixes
- Database seed fix
- All metric improvements
