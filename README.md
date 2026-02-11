# QuickGain AI

Automated short-term stock trading opportunity detection platform.

## Overview

QuickGain AI scans market data during trading hours, analyzes signals using technical indicators + AI agents (MCP-based), and performs simulated or real trades.

**Current Phase:** Phase 1 - Local MVP + Paper Trading Simulation

## Architecture

- **Frontend:** React + Vite + TypeScript + TailwindCSS
- **Backend:** NestJS + Prisma + PostgreSQL
- **Agent Runner:** Node.js + BullMQ + Redis
- **AI Layer:** MCP Agents + Amazon Nova Lite (AWS Bedrock)

## Project Structure

```
quickgain-ai/
├── apps/
│   ├── frontend/          # React UI application
│   └── backend/           # NestJS API server
├── services/
│   └── agents/            # Agent runner + trading strategies
├── packages/
│   └── shared/            # Shared types, DTOs, utilities
├── docs/
│   └── spec.md            # Full project specification
└── docker-compose.yml     # Local development environment
```

## Getting Started

### Prerequisites

- Node.js >= 20.0.0
- pnpm >= 9.0.0
- Docker & Docker Compose

### Installation

1. Clone the repository
2. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
3. Edit `.env` with your API keys
4. Install dependencies:
   ```bash
   pnpm install
   ```

### Running Locally

#### Option 1: Docker Compose (Recommended)

```bash
# Start all services
pnpm docker:up

# View logs
pnpm docker:logs

# Stop all services
pnpm docker:down
```

#### Option 2: Manual

```bash
# Terminal 1: Start database & redis
docker-compose up postgres redis

# Terminal 2: Run database migrations
pnpm db:migrate

# Terminal 3: Start all apps in development mode
pnpm dev
```

### Database Management

```bash
# Generate Prisma client
pnpm db:generate

# Push schema changes (dev only)
pnpm db:push

# Create and run migrations
pnpm db:migrate

# Open Prisma Studio
pnpm db:studio
```

## Development

### Build all packages
```bash
pnpm build
```

### Run tests
```bash
pnpm test
```

### Lint code
```bash
pnpm lint
```

## API Documentation

Once the backend is running, visit:
- Swagger UI: http://localhost:8081/api/docs
- Health Check: http://localhost:8081/api/health

## Key Features

- ✅ Fully automated operation during market hours
- ✅ Technical indicator analysis (RSI, MACD, EMA, Bollinger, VWAP)
- ✅ AI-powered decision making (cost-optimized)
- ✅ Strict risk management (stop-loss, position limits, circuit breakers)
- ✅ Real-time portfolio tracking
- ✅ Clean, responsive dashboard UI
- ✅ Paper trading simulation

## Risk Parameters (Default)

- **Initial Capital:** 1000 ILS
- **Max Position Size:** 15% per trade
- **Max Total Exposure:** 60%
- **Max Open Positions:** 5
- **Stop Loss:** 2% per trade
- **Take Profit:** 4% per trade
- **Circuit Breaker:** 4% max daily loss

## Roadmap

- [x] Phase 1: Local MVP + Paper Trading
- [ ] Phase 2: Real Trading Integration (Alpaca/IBKR)
- [ ] Phase 3: AWS Cloud Deployment

## Contributing

This is a personal trading project. Please refer to `docs/spec.md` for detailed specifications.

## License

Private - All Rights Reserved

## Disclaimer

This software is for educational and research purposes only. Trading stocks carries risk. Use at your own discretion. The authors are not responsible for any financial losses.
