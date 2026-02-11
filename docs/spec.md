# QuickGain AI — Full Project Specification

## Overview

QuickGain AI is an automated short-term stock trading opportunity detection platform.

The system scans market data during trading hours, analyzes signals using technical indicators + AI agents (MCP-based), and performs simulated or real trades.

The application is built with:

* React + Vite frontend
* Node.js (NestJS) backend
* PostgreSQL database
* Docker Compose local environment
* Future deployment on AWS

---

## Core Goals

* Fully automated operation during market hours
* Detect short-term buy/sell opportunities (intraday to weekly)
* Execute trades in simulation first, then real trading
* Track portfolio performance
* Display trades, positions, charts, and analytics in a clean UI

---

## Key Constraints

* Start with small capital (~1000 ILS)
* Fully automated operation (no manual approvals)
* Long-only trading (no shorting)
* Short-term holds: intraday to ~1 week
* Strict risk management is mandatory
* Keep LLM/API usage as cheap as possible while remaining functional

---

## Architecture

```
React Frontend
      |
NestJS Backend API
      |
PostgreSQL + Redis
      |
AI Agent Layer (MCP)
      |
Market Data + News APIs
      |
(Phase 2) Broker API
```

---

## Technology Stack

### Monorepo Structure (recommended)

* `apps/frontend` — React UI
* `apps/backend` — NestJS API
* `services/agents` — Agent runner (Node) + strategy modules
* `packages/shared` — Shared types, DTOs, utilities

### Frontend

* React + Vite + TypeScript
* TailwindCSS
* shadcn/ui components
* Recharts for graphs
* TanStack Query for data fetching
* Zod for schema validation

### Backend

* Node.js + NestJS
* TypeScript
* Prisma ORM
* PostgreSQL
* Redis (caching + job state)
* BullMQ (Redis-backed queues) for background jobs
* OpenAPI/Swagger for API contract

### AI Layer

* MCP Agents architecture
* Hybrid approach for cost and stability:

  * Rule-based candidate filtering (cheap)
  * LLM only for summarization + sentiment + decision rationale (gated)

Recommended cheap model:

* Amazon Nova Lite (Real AWS Bedrock)

---

## Data Sources

### Market Data (Phase 1)

Pick one primary provider for MVP:

* Finnhub (starter-friendly; REST + some realtime)
* Twelve Data (often cost-effective)

Optional upgrade if you need higher quality websockets:

* Polygon.io

### News + Sentiment

* Finnhub company news + sentiment (if available on plan)
* NewsAPI (headlines)
* (Optional) Reddit/X later

### Universe Selection (to control cost)

Start limited and expand later:

* 50–200 highly liquid US stocks/ETFs (e.g., Nasdaq 100 subset)
* Avoid penny stocks

---

## Agents Design

QuickGain AI runs a pipeline of agents during market hours.

### 0) Scheduler (Market Hours Controller)

* Runs only during configured market windows
* Phase 3: add holiday calendar support

### 1) Data Collector Agent

* Polls or subscribes to market data
* Stores snapshots:

  * OHLCV bars (1m/5m)
  * last price
  * volume
* Pulls recent news headlines per symbol

### 2) Signal Analysis Agent (Quant)

Computes features/signals:

* RSI
* MACD
* EMA(9/21) crossover
* VWAP distance
* Bollinger squeeze/break
* Volume spike vs. rolling average
* Gap up/down

Outputs:

* Candidate signals (features JSON + score)

### 3) AI Decision Agent (LLM — gated)

Runs ONLY for top-N candidates to reduce cost.

Inputs (compact JSON):

* technical summary (numbers, not raw candles)
* recent headlines (titles only)
* recent performance summary
* current portfolio exposure + risk limits

Outputs:

* action: BUY | SELL | HOLD
* confidence: 0–1
* rationale: short text
* recommended params: stop_loss_pct, take_profit_pct

### 4) Risk Manager Agent (mandatory)

Hard rules that can override/deny the AI decision:

* Max position size per trade (default 15% of equity)
* Max total exposure (default 60% invested)
* Max open positions (default 5)
* Stop-loss mandatory (default 2%)
* Take-profit optional (default 4%)
* Circuit breaker: max daily loss (default 4%)
* Cooldown after consecutive losses

### 5) Execution Agent

Phase 1:

* Executes simulated orders in DB
  Phase 2:
* Places broker orders

### 6) Portfolio Accounting Agent

* Updates cash, positions, PnL, equity curve, metrics

---

## Database (PostgreSQL) — Entities

### Core

* `users` (optional for MVP; can be single-user)
* `settings` (universe, risk params, schedule)
* `symbols`

### Market + Signals

* `market_bars` (symbol, timeframe, ts, ohlcv)
* `news_items` (symbol, ts, title, source, url, sentiment?)
* `candidate_signals` (symbol, ts, features JSON, score)
* `agent_decisions` (symbol, ts, action, confidence, rationale, params)

### Trading

* `orders` (sim/real): type, qty, limit/market, status
* `fills`
* `positions`
* `trades` (closed-trade summary)

### Portfolio + Analytics

* `portfolio_snapshots` (ts, equity, cash, exposure)
* `performance_metrics` (daily metrics)
* `events_log` (structured logs for UI)

---

# Phase Plan

---

## Phase 1 — Local MVP + Paper Trading Simulation

### Goal

Build a full local system with real market data and simulated trading using a starting balance of **1000 ILS** (or USD equivalent).

### Deliverables

#### 1) Docker Compose Environment

Services:

* `frontend`
* `backend`
* `postgres`
* `redis`
* `agents` (runner)

#### 2) Backend API (NestJS)

Core endpoints:

* `GET /api/health`
* `GET /api/symbols`
* `POST /api/symbols` (set universe)
* `GET /api/portfolio`
* `GET /api/positions`
* `GET /api/trades`
* `GET /api/orders`
* `GET /api/metrics` (equity curve, drawdown)
* `GET /api/signals` (recent candidates)
* `GET /api/decisions` (LLM outputs)
* `POST /api/settings` (risk params, schedule)

Include Swagger/OpenAPI docs.

#### 3) Agent Runner

* BullMQ queues:

  * `collect-market-data`
  * `compute-signals`
  * `ai-decisions`
  * `execute-orders`
  * `accounting`

Scheduling:

* runs every 1–5 minutes (configurable)

#### 4) Simulation Engine

* Market orders for MVP
* Optional slippage + fees model
* Stop-loss + take-profit handled by engine

#### 5) Frontend Dashboard

Pages:

* Dashboard (equity curve, PnL)
* Positions (table)
* Trades history (table)
* Signals (table)
* Decisions (LLM rationale)
* Settings (risk + schedule)

Charts:

* Equity curve
* Daily returns
* Drawdown

### Success Criteria

* Runs daily without crashes
* Risk rules always enforced
* Clear logs and reproducible results

---

## Phase 2 — Real Trading Integration

### Goal

Replace simulated execution with real broker execution while keeping all risk controls.

### Broker Options

* Alpaca (developer-friendly)
* Interactive Brokers (IBKR) (more complex, very powerful)

### Added Requirements

* Secrets handling: env vars + `.env` (never commit)
* Idempotent order placement
* Order status reconciliation loop
* Better market-hours/holiday handling

### Risk Controls (hard limits)

Suggested defaults for a small account:

* Max position per trade: 10–20% of equity
* Max open positions: 3–5
* Max daily loss: 3–5% (circuit breaker)
* Stop-loss: 1.5–3% per trade

### Success Criteria

* No duplicate orders
* Correct reconciliation
* Circuit breaker stops trading correctly

---

## Phase 3 — Cloud Deployment (AWS)

### Goal

Run QuickGain AI automatically and reliably during all market hours.

### Target AWS Services

* ECS Fargate (containers)
* RDS Postgres
* ElastiCache Redis
* EventBridge (scheduling)
* CloudWatch (logs/alarms)
* Secrets Manager (API keys)
* S3 (optional: exports)

### Deployment Notes

* Separate environments: `dev` and `prod`
* Observability:

  * health checks
  * alerts on failures
  * dashboard for agent status

### Success Criteria

* Automatic recovery on restarts
* Safe secrets handling
* System idles outside market hours

---

## Next Steps (Implementation Order)

1. Initialize monorepo + tooling (pnpm recommended)
2. Build DB schema (Prisma) + migrations
3. Implement backend core endpoints + Swagger
4. Implement agent runner + queues
5. Implement market data ingestion + candles storage
6. Implement signal computation + candidate scoring
7. Implement LLM decision gating + prompts
8. Implement risk manager + execution simulator
9. Build frontend dashboard pages + charts
10. Run multi-day paper simulations, tune risk params
11. Integrate real broker (Phase 2)
12. Deploy to AWS (Phase 3)

---

## Appendix A — LLM Prompt (Template)

**System:** You are a trading assistant. You must be conservative. Output strict JSON only.

**User JSON includes:**

* symbol
* timeframe summary
* technical indicators
* top headlines
* current portfolio exposure and risk limits

**Assistant JSON output:**

* action: BUY | SELL | HOLD
* confidence: number 0..1
* rationale: short string
* stop_loss_pct: number
* take_profit_pct: number

---

End of Specification
