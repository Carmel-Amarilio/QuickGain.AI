export interface TradingConfig {
  max_open_positions: number;
  max_position_size_pct: number;
  max_total_exposure_pct: number;
  default_stop_loss_pct: number;
  default_take_profit_pct: number;
  max_daily_loss_pct: number;
  is_trading_paused: boolean;
}

export interface PipelineConfig {
  // Symbol Universe
  universe_size: number;
  universe_source: string;

  // Pipeline Settings
  top_n_to_llm: number;
  min_quant_score_for_llm: number;

  // Budget Management
  llm_daily_budget_tokens: number;
  llm_enable_budget_enforcement: boolean;

  // Event Triggers
  volume_spike_threshold: number;
  volatility_breakout_threshold: number;
  fresh_news_hours: number;
  enable_volume_trigger: boolean;
  enable_volatility_trigger: boolean;
  enable_news_trigger: boolean;

  // Caching & Optimization
  news_cache_enabled: boolean;
  news_cache_ttl_seconds: number;
  skip_llm_if_no_change: boolean;
  indicator_change_threshold: number;
}
