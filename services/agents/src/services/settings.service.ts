import { prismaClient as prisma } from '../lib/prisma.js';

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

  // Universe Builder Settings
  universe_movers_top_n: number;
  universe_volume_threshold: number;
  universe_news_hours: number;
  universe_atr_threshold: number;
  universe_min_hotness: number;
  universe_max_hot_symbols: number;
  universe_scan_interval_minutes: number;

  // Market Scanner Settings (Multi-Tier)
  scan_cycle_minutes: number;
  tier2_score_threshold: number;
  tier2_top_pct: number;

  // Pinned Symbols Settings
  pinned_closed_expiry_days: number;
}

const DEFAULT_CONFIG: TradingConfig = {
  max_open_positions: 5,
  max_position_size_pct: 15,
  max_total_exposure_pct: 60,
  default_stop_loss_pct: 2,
  default_take_profit_pct: 4,
  max_daily_loss_pct: 4,
  is_trading_paused: false,
};

const DEFAULT_PIPELINE_CONFIG: PipelineConfig = {
  // Symbol Universe
  universe_size: 200,
  universe_source: 'LIQUID_200',

  // Pipeline Settings
  top_n_to_llm: 30,
  min_quant_score_for_llm: 65,

  // Budget Management
  llm_daily_budget_tokens: 100000,
  llm_enable_budget_enforcement: true,

  // Event Triggers
  volume_spike_threshold: 2.0,
  volatility_breakout_threshold: 1.5,
  fresh_news_hours: 4,
  enable_volume_trigger: true,
  enable_volatility_trigger: true,
  enable_news_trigger: true,

  // Caching & Optimization
  news_cache_enabled: true,
  news_cache_ttl_seconds: 3600,
  skip_llm_if_no_change: true,
  indicator_change_threshold: 15,

  // Universe Builder Settings
  universe_movers_top_n: 50,
  universe_volume_threshold: 2.0,
  universe_news_hours: 24,
  universe_atr_threshold: 1.5,
  universe_min_hotness: 40,
  universe_max_hot_symbols: 100,
  universe_scan_interval_minutes: 15,

  // Market Scanner Settings (Multi-Tier)
  scan_cycle_minutes: 15,
  tier2_score_threshold: 60,
  tier2_top_pct: 0.20,

  // Pinned Symbols Settings
  pinned_closed_expiry_days: 30,
};

export class SettingsService {
  /**
   * Get trading configuration
   */
  async getTradingConfig(): Promise<TradingConfig> {
    const settings = await prisma.settings.findUnique({
      where: { key: 'trading_config' },
    });

    if (!settings) {
      return DEFAULT_CONFIG;
    }

    return settings.value as unknown as TradingConfig;
  }

  /**
   * Update trading configuration
   */
  async updateTradingConfig(config: Partial<TradingConfig>): Promise<void> {
    const currentConfig = await this.getTradingConfig();
    const newConfig = { ...currentConfig, ...config };

    await prisma.settings.upsert({
      where: { key: 'trading_config' },
      update: { value: newConfig as any },
      create: {
        key: 'trading_config',
        value: newConfig as any,
      },
    });
  }

  /**
   * Pause trading (circuit breaker)
   */
  async pauseTrading(): Promise<void> {
    await this.updateTradingConfig({ is_trading_paused: true });
  }

  /**
   * Resume trading
   */
  async resumeTrading(): Promise<void> {
    await this.updateTradingConfig({ is_trading_paused: false });
  }

  /**
   * Get pipeline configuration
   */
  async getPipelineConfig(): Promise<PipelineConfig> {
    const settings = await prisma.settings.findUnique({
      where: { key: 'pipeline_config' },
    });

    if (!settings) {
      return DEFAULT_PIPELINE_CONFIG;
    }

    return settings.value as unknown as PipelineConfig;
  }

  /**
   * Update pipeline configuration
   */
  async updatePipelineConfig(config: Partial<PipelineConfig>): Promise<void> {
    const currentConfig = await this.getPipelineConfig();
    const newConfig = { ...currentConfig, ...config };

    await prisma.settings.upsert({
      where: { key: 'pipeline_config' },
      update: { value: newConfig as any },
      create: {
        key: 'pipeline_config',
        value: newConfig as any,
      },
    });

    console.log('✅ Pipeline configuration updated:', config);
  }

  /**
   * Get all settings (combined)
   */
  async getAllSettings(): Promise<{
    trading: TradingConfig;
    pipeline: PipelineConfig;
  }> {
    const [trading, pipeline] = await Promise.all([
      this.getTradingConfig(),
      this.getPipelineConfig(),
    ]);

    return { trading, pipeline };
  }

  /**
   * Reset pipeline config to defaults
   */
  async resetPipelineConfig(): Promise<void> {
    await prisma.settings.upsert({
      where: { key: 'pipeline_config' },
      update: { value: DEFAULT_PIPELINE_CONFIG as any },
      create: {
        key: 'pipeline_config',
        value: DEFAULT_PIPELINE_CONFIG as any,
      },
    });

    console.log('✅ Pipeline configuration reset to defaults');
  }
}
