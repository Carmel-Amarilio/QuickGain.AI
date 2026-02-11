export const RISK_DEFAULTS = {
  MAX_POSITION_SIZE_PCT: 15,
  MAX_TOTAL_EXPOSURE_PCT: 60,
  MAX_OPEN_POSITIONS: 5,
  DEFAULT_STOP_LOSS_PCT: 2,
  DEFAULT_TAKE_PROFIT_PCT: 4,
  MAX_DAILY_LOSS_PCT: 4,
  CONSECUTIVE_LOSS_COOLDOWN: 3, // Number of losses before cooldown
  COOLDOWN_MINUTES: 60, // Minutes to wait after consecutive losses
} as const;

export const MARKET_HOURS = {
  US: {
    open: '09:30',
    close: '16:00',
    timezone: 'America/New_York',
  },
  PRE_MARKET: {
    open: '04:00',
    close: '09:30',
    timezone: 'America/New_York',
  },
  AFTER_MARKET: {
    open: '16:00',
    close: '20:00',
    timezone: 'America/New_York',
  },
} as const;

export const SIGNAL_THRESHOLDS = {
  RSI_OVERSOLD: 30,
  RSI_OVERBOUGHT: 70,
  VOLUME_SPIKE_MIN: 2.0, // 2x average volume
  MIN_SIGNAL_SCORE: 60, // 0-100 scale
  MIN_AI_CONFIDENCE: 0.6, // 0-1 scale
} as const;

export const SIMULATION = {
  DEFAULT_SLIPPAGE_PCT: 0.05, // 0.05% slippage
  DEFAULT_COMMISSION: 0, // Commission per trade (ILS/USD)
  FILL_DELAY_MS: 100, // Simulated fill delay
} as const;
