# QuickGain AI - Agent Runner

This service orchestrates the automated trading pipeline.

## Architecture

The agent runner uses BullMQ (Redis-backed queues) to process jobs in a pipeline:

1. **Scheduler** - Controls execution during market hours
2. **Data Collector** - Fetches market data & news
3. **Signal Analysis** - Computes technical indicators
4. **AI Decision** - LLM-powered trade decisions (Phase 1 implementation)
5. **Risk Manager** - Validates decisions against risk rules
6. **Execution** - Executes trades (simulation or live)
7. **Portfolio Accounting** - Updates positions & metrics

## Development

```bash
# Install dependencies
pnpm install

# Run in development mode
pnpm dev

# Build
pnpm build

# Production
pnpm start
```

## Environment Variables

See `.env.example` in the root directory.

## Queue Structure

- `collect-market-data` - Market data ingestion
- `compute-signals` - Technical analysis
- `ai-decisions` - LLM decision making
- `execute-orders` - Trade execution
- `accounting` - Portfolio updates

## Next Steps

1. Implement data collector agent (Finnhub/Twelve Data integration)
2. Implement signal analysis (technical indicators)
3. Implement AI decision agent (Amazon Nova Lite)
4. Implement risk manager
5. Implement execution engine (simulation)
6. Implement portfolio accounting
