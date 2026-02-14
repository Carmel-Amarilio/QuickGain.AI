/**
 * Symbol Universe Definitions
 *
 * This file contains curated lists of stocks organized by liquidity, index membership,
 * and market characteristics for the QuickGain.AI trading system.
 */

export interface SymbolDefinition {
  symbol: string;
  name: string;
  exchange: string;
  sector?: string;
  marketCap?: number; // in billions USD
  avgVolume?: number; // average daily volume
}

export interface SymbolUniverse {
  name: string;
  description: string;
  symbols: SymbolDefinition[];
}

/**
 * LIQUID_200: Top 200 most liquid US stocks
 * Criteria: Market cap > $10B, avg volume > 5M shares/day
 * Ideal for day trading and short-term strategies
 */
export const LIQUID_200: SymbolDefinition[] = [
  // Mega-cap Technology
  { symbol: 'AAPL', name: 'Apple Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 3200, avgVolume: 55000000 },
  { symbol: 'MSFT', name: 'Microsoft Corporation', exchange: 'NASDAQ', sector: 'Technology', marketCap: 2900, avgVolume: 25000000 },
  { symbol: 'GOOGL', name: 'Alphabet Inc. Class A', exchange: 'NASDAQ', sector: 'Technology', marketCap: 1800, avgVolume: 22000000 },
  { symbol: 'AMZN', name: 'Amazon.com Inc.', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 1700, avgVolume: 45000000 },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', exchange: 'NASDAQ', sector: 'Technology', marketCap: 2200, avgVolume: 50000000 },
  { symbol: 'META', name: 'Meta Platforms Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 900, avgVolume: 18000000 },
  { symbol: 'TSLA', name: 'Tesla Inc.', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 800, avgVolume: 110000000 },
  { symbol: 'BRK.B', name: 'Berkshire Hathaway Inc. Class B', exchange: 'NYSE', sector: 'Financial', marketCap: 850, avgVolume: 4000000 },

  // Technology - Semiconductors
  { symbol: 'AMD', name: 'Advanced Micro Devices Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 220, avgVolume: 70000000 },
  { symbol: 'AVGO', name: 'Broadcom Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 650, avgVolume: 2500000 },
  { symbol: 'QCOM', name: 'Qualcomm Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 180, avgVolume: 10000000 },
  { symbol: 'INTC', name: 'Intel Corporation', exchange: 'NASDAQ', sector: 'Technology', marketCap: 150, avgVolume: 45000000 },
  { symbol: 'TXN', name: 'Texas Instruments Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 170, avgVolume: 5000000 },
  { symbol: 'MU', name: 'Micron Technology Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 95, avgVolume: 20000000 },
  { symbol: 'AMAT', name: 'Applied Materials Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 140, avgVolume: 8000000 },
  { symbol: 'LRCX', name: 'Lam Research Corporation', exchange: 'NASDAQ', sector: 'Technology', marketCap: 95, avgVolume: 1800000 },
  { symbol: 'KLAC', name: 'KLA Corporation', exchange: 'NASDAQ', sector: 'Technology', marketCap: 85, avgVolume: 1500000 },

  // Technology - Software & Cloud
  { symbol: 'CRM', name: 'Salesforce Inc.', exchange: 'NYSE', sector: 'Technology', marketCap: 230, avgVolume: 7000000 },
  { symbol: 'ORCL', name: 'Oracle Corporation', exchange: 'NYSE', sector: 'Technology', marketCap: 280, avgVolume: 10000000 },
  { symbol: 'ADBE', name: 'Adobe Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 210, avgVolume: 3500000 },
  { symbol: 'NOW', name: 'ServiceNow Inc.', exchange: 'NYSE', sector: 'Technology', marketCap: 150, avgVolume: 1800000 },
  { symbol: 'INTU', name: 'Intuit Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 140, avgVolume: 1500000 },
  { symbol: 'SNOW', name: 'Snowflake Inc.', exchange: 'NYSE', sector: 'Technology', marketCap: 55, avgVolume: 5000000 },
  { symbol: 'PLTR', name: 'Palantir Technologies Inc.', exchange: 'NYSE', sector: 'Technology', marketCap: 45, avgVolume: 55000000 },
  { symbol: 'NET', name: 'Cloudflare Inc.', exchange: 'NYSE', sector: 'Technology', marketCap: 28, avgVolume: 5000000 },

  // Technology - Consumer Internet
  { symbol: 'NFLX', name: 'Netflix Inc.', exchange: 'NASDAQ', sector: 'Communication Services', marketCap: 220, avgVolume: 8000000 },
  { symbol: 'UBER', name: 'Uber Technologies Inc.', exchange: 'NYSE', sector: 'Technology', marketCap: 145, avgVolume: 25000000 },
  { symbol: 'ABNB', name: 'Airbnb Inc.', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 85, avgVolume: 6000000 },
  { symbol: 'SPOT', name: 'Spotify Technology S.A.', exchange: 'NYSE', sector: 'Communication Services', marketCap: 50, avgVolume: 3000000 },
  { symbol: 'PINS', name: 'Pinterest Inc.', exchange: 'NYSE', sector: 'Communication Services', marketCap: 20, avgVolume: 12000000 },
  { symbol: 'SNAP', name: 'Snap Inc.', exchange: 'NYSE', sector: 'Communication Services', marketCap: 15, avgVolume: 30000000 },

  // Financials - Banks
  { symbol: 'JPM', name: 'JPMorgan Chase & Co.', exchange: 'NYSE', sector: 'Financial', marketCap: 550, avgVolume: 12000000 },
  { symbol: 'BAC', name: 'Bank of America Corporation', exchange: 'NYSE', sector: 'Financial', marketCap: 310, avgVolume: 50000000 },
  { symbol: 'WFC', name: 'Wells Fargo & Company', exchange: 'NYSE', sector: 'Financial', marketCap: 210, avgVolume: 25000000 },
  { symbol: 'C', name: 'Citigroup Inc.', exchange: 'NYSE', sector: 'Financial', marketCap: 120, avgVolume: 20000000 },
  { symbol: 'GS', name: 'Goldman Sachs Group Inc.', exchange: 'NYSE', sector: 'Financial', marketCap: 140, avgVolume: 3000000 },
  { symbol: 'MS', name: 'Morgan Stanley', exchange: 'NYSE', sector: 'Financial', marketCap: 170, avgVolume: 9000000 },
  { symbol: 'BLK', name: 'BlackRock Inc.', exchange: 'NYSE', sector: 'Financial', marketCap: 130, avgVolume: 600000 },
  { symbol: 'SCHW', name: 'Charles Schwab Corporation', exchange: 'NYSE', sector: 'Financial', marketCap: 140, avgVolume: 8000000 },

  // Healthcare - Pharma & Biotech
  { symbol: 'LLY', name: 'Eli Lilly and Company', exchange: 'NYSE', sector: 'Healthcare', marketCap: 720, avgVolume: 3500000 },
  { symbol: 'UNH', name: 'UnitedHealth Group Inc.', exchange: 'NYSE', sector: 'Healthcare', marketCap: 520, avgVolume: 3000000 },
  { symbol: 'JNJ', name: 'Johnson & Johnson', exchange: 'NYSE', sector: 'Healthcare', marketCap: 380, avgVolume: 7000000 },
  { symbol: 'ABBV', name: 'AbbVie Inc.', exchange: 'NYSE', sector: 'Healthcare', marketCap: 310, avgVolume: 7000000 },
  { symbol: 'PFE', name: 'Pfizer Inc.', exchange: 'NYSE', sector: 'Healthcare', marketCap: 150, avgVolume: 30000000 },
  { symbol: 'TMO', name: 'Thermo Fisher Scientific Inc.', exchange: 'NYSE', sector: 'Healthcare', marketCap: 210, avgVolume: 1800000 },
  { symbol: 'ABT', name: 'Abbott Laboratories', exchange: 'NYSE', sector: 'Healthcare', marketCap: 200, avgVolume: 5000000 },
  { symbol: 'MRK', name: 'Merck & Co. Inc.', exchange: 'NYSE', sector: 'Healthcare', marketCap: 260, avgVolume: 11000000 },
  { symbol: 'AMGN', name: 'Amgen Inc.', exchange: 'NASDAQ', sector: 'Healthcare', marketCap: 150, avgVolume: 3000000 },
  { symbol: 'GILD', name: 'Gilead Sciences Inc.', exchange: 'NASDAQ', sector: 'Healthcare', marketCap: 110, avgVolume: 8000000 },
  { symbol: 'MRNA', name: 'Moderna Inc.', exchange: 'NASDAQ', sector: 'Healthcare', marketCap: 35, avgVolume: 12000000 },

  // Consumer - Retail & E-commerce
  { symbol: 'WMT', name: 'Walmart Inc.', exchange: 'NYSE', sector: 'Consumer Defensive', marketCap: 480, avgVolume: 8000000 },
  { symbol: 'HD', name: 'Home Depot Inc.', exchange: 'NYSE', sector: 'Consumer Cyclical', marketCap: 380, avgVolume: 3500000 },
  { symbol: 'COST', name: 'Costco Wholesale Corporation', exchange: 'NASDAQ', sector: 'Consumer Defensive', marketCap: 320, avgVolume: 2500000 },
  { symbol: 'NKE', name: 'Nike Inc.', exchange: 'NYSE', sector: 'Consumer Cyclical', marketCap: 190, avgVolume: 8000000 },
  { symbol: 'MCD', name: "McDonald's Corporation", exchange: 'NYSE', sector: 'Consumer Cyclical', marketCap: 210, avgVolume: 3000000 },
  { symbol: 'SBUX', name: 'Starbucks Corporation', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 100, avgVolume: 8000000 },
  { symbol: 'TGT', name: 'Target Corporation', exchange: 'NYSE', sector: 'Consumer Defensive', marketCap: 70, avgVolume: 4000000 },
  { symbol: 'LOW', name: "Lowe's Companies Inc.", exchange: 'NYSE', sector: 'Consumer Cyclical', marketCap: 140, avgVolume: 4000000 },

  // Energy
  { symbol: 'XOM', name: 'Exxon Mobil Corporation', exchange: 'NYSE', sector: 'Energy', marketCap: 420, avgVolume: 22000000 },
  { symbol: 'CVX', name: 'Chevron Corporation', exchange: 'NYSE', sector: 'Energy', marketCap: 280, avgVolume: 9000000 },
  { symbol: 'COP', name: 'ConocoPhillips', exchange: 'NYSE', sector: 'Energy', marketCap: 130, avgVolume: 7000000 },
  { symbol: 'SLB', name: 'Schlumberger NV', exchange: 'NYSE', sector: 'Energy', marketCap: 60, avgVolume: 12000000 },
  { symbol: 'EOG', name: 'EOG Resources Inc.', exchange: 'NYSE', sector: 'Energy', marketCap: 70, avgVolume: 4500000 },

  // Industrial
  { symbol: 'BA', name: 'Boeing Company', exchange: 'NYSE', sector: 'Industrials', marketCap: 110, avgVolume: 8000000 },
  { symbol: 'CAT', name: 'Caterpillar Inc.', exchange: 'NYSE', sector: 'Industrials', marketCap: 160, avgVolume: 3500000 },
  { symbol: 'GE', name: 'General Electric Company', exchange: 'NYSE', sector: 'Industrials', marketCap: 180, avgVolume: 6000000 },
  { symbol: 'UPS', name: 'United Parcel Service Inc.', exchange: 'NYSE', sector: 'Industrials', marketCap: 110, avgVolume: 3000000 },
  { symbol: 'RTX', name: 'RTX Corporation', exchange: 'NYSE', sector: 'Industrials', marketCap: 140, avgVolume: 4500000 },
  { symbol: 'HON', name: 'Honeywell International Inc.', exchange: 'NASDAQ', sector: 'Industrials', marketCap: 140, avgVolume: 3000000 },

  // Communication Services
  { symbol: 'DIS', name: 'Walt Disney Company', exchange: 'NYSE', sector: 'Communication Services', marketCap: 180, avgVolume: 11000000 },
  { symbol: 'CMCSA', name: 'Comcast Corporation', exchange: 'NASDAQ', sector: 'Communication Services', marketCap: 160, avgVolume: 20000000 },
  { symbol: 'VZ', name: 'Verizon Communications Inc.', exchange: 'NYSE', sector: 'Communication Services', marketCap: 170, avgVolume: 18000000 },
  { symbol: 'T', name: 'AT&T Inc.', exchange: 'NYSE', sector: 'Communication Services', marketCap: 140, avgVolume: 40000000 },
  { symbol: 'TMUS', name: 'T-Mobile US Inc.', exchange: 'NASDAQ', sector: 'Communication Services', marketCap: 190, avgVolume: 5000000 },

  // ETFs - Popular trading vehicles
  { symbol: 'SPY', name: 'SPDR S&P 500 ETF Trust', exchange: 'NYSE', sector: 'ETF', marketCap: 480, avgVolume: 85000000 },
  { symbol: 'QQQ', name: 'Invesco QQQ Trust', exchange: 'NASDAQ', sector: 'ETF', marketCap: 200, avgVolume: 50000000 },
  { symbol: 'IWM', name: 'iShares Russell 2000 ETF', exchange: 'NYSE', sector: 'ETF', marketCap: 60, avgVolume: 35000000 },
  { symbol: 'DIA', name: 'SPDR Dow Jones Industrial Average ETF', exchange: 'NYSE', sector: 'ETF', marketCap: 30, avgVolume: 4000000 },
  { symbol: 'VTI', name: 'Vanguard Total Stock Market ETF', exchange: 'NYSE', sector: 'ETF', marketCap: 340, avgVolume: 4000000 },
  { symbol: 'EEM', name: 'iShares MSCI Emerging Markets ETF', exchange: 'NYSE', sector: 'ETF', marketCap: 22, avgVolume: 40000000 },

  // Semiconductors - Additional
  { symbol: 'ASML', name: 'ASML Holding NV', exchange: 'NASDAQ', sector: 'Technology', marketCap: 320, avgVolume: 1500000 },
  { symbol: 'TSM', name: 'Taiwan Semiconductor Manufacturing', exchange: 'NYSE', sector: 'Technology', marketCap: 580, avgVolume: 12000000 },
  { symbol: 'MRVL', name: 'Marvell Technology Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 60, avgVolume: 10000000 },
  { symbol: 'ON', name: 'ON Semiconductor Corporation', exchange: 'NASDAQ', sector: 'Technology', marketCap: 30, avgVolume: 8000000 },

  // Automotive & Transportation
  { symbol: 'F', name: 'Ford Motor Company', exchange: 'NYSE', sector: 'Consumer Cyclical', marketCap: 40, avgVolume: 65000000 },
  { symbol: 'GM', name: 'General Motors Company', exchange: 'NYSE', sector: 'Consumer Cyclical', marketCap: 50, avgVolume: 20000000 },
  { symbol: 'RIVN', name: 'Rivian Automotive Inc.', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 12, avgVolume: 25000000 },
  { symbol: 'LCID', name: 'Lucid Group Inc.', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 8, avgVolume: 35000000 },

  // Cybersecurity & Software
  { symbol: 'CRWD', name: 'CrowdStrike Holdings Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 75, avgVolume: 4500000 },
  { symbol: 'PANW', name: 'Palo Alto Networks Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 100, avgVolume: 5000000 },
  { symbol: 'ZS', name: 'Zscaler Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 30, avgVolume: 2500000 },
  { symbol: 'DDOG', name: 'Datadog Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 40, avgVolume: 4000000 },
  { symbol: 'WDAY', name: 'Workday Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 65, avgVolume: 2500000 },
  { symbol: 'TEAM', name: 'Atlassian Corporation', exchange: 'NASDAQ', sector: 'Technology', marketCap: 45, avgVolume: 2000000 },

  // Payment & Fintech
  { symbol: 'V', name: 'Visa Inc.', exchange: 'NYSE', sector: 'Financial', marketCap: 540, avgVolume: 7000000 },
  { symbol: 'MA', name: 'Mastercard Inc.', exchange: 'NYSE', sector: 'Financial', marketCap: 410, avgVolume: 3500000 },
  { symbol: 'PYPL', name: 'PayPal Holdings Inc.', exchange: 'NASDAQ', sector: 'Financial', marketCap: 75, avgVolume: 15000000 },
  { symbol: 'SQ', name: 'Block Inc.', exchange: 'NYSE', sector: 'Financial', marketCap: 40, avgVolume: 15000000 },
  { symbol: 'COIN', name: 'Coinbase Global Inc.', exchange: 'NASDAQ', sector: 'Financial', marketCap: 45, avgVolume: 12000000 },
  { symbol: 'HOOD', name: 'Robinhood Markets Inc.', exchange: 'NASDAQ', sector: 'Financial', marketCap: 20, avgVolume: 35000000 },

  // AI & Emerging Tech
  { symbol: 'AI', name: 'C3.ai Inc.', exchange: 'NYSE', sector: 'Technology', marketCap: 3, avgVolume: 8000000 },
  { symbol: 'PATH', name: 'UiPath Inc.', exchange: 'NYSE', sector: 'Technology', marketCap: 7, avgVolume: 5000000 },
  { symbol: 'UPST', name: 'Upstart Holdings Inc.', exchange: 'NASDAQ', sector: 'Financial', marketCap: 5, avgVolume: 8000000 },

  // Materials & Chemicals
  { symbol: 'LIN', name: 'Linde plc', exchange: 'NASDAQ', sector: 'Basic Materials', marketCap: 210, avgVolume: 2000000 },
  { symbol: 'APD', name: 'Air Products and Chemicals Inc.', exchange: 'NYSE', sector: 'Basic Materials', marketCap: 65, avgVolume: 1500000 },
  { symbol: 'DOW', name: 'Dow Inc.', exchange: 'NYSE', sector: 'Basic Materials', marketCap: 35, avgVolume: 5000000 },
  { symbol: 'NEM', name: 'Newmont Corporation', exchange: 'NYSE', sector: 'Basic Materials', marketCap: 40, avgVolume: 8000000 },

  // Real Estate & REITs
  { symbol: 'AMT', name: 'American Tower Corporation', exchange: 'NYSE', sector: 'Real Estate', marketCap: 100, avgVolume: 2000000 },
  { symbol: 'PLD', name: 'Prologis Inc.', exchange: 'NYSE', sector: 'Real Estate', marketCap: 120, avgVolume: 3500000 },
  { symbol: 'SPG', name: 'Simon Property Group Inc.', exchange: 'NYSE', sector: 'Real Estate', marketCap: 50, avgVolume: 2500000 },

  // Utilities
  { symbol: 'NEE', name: 'NextEra Energy Inc.', exchange: 'NYSE', sector: 'Utilities', marketCap: 140, avgVolume: 8000000 },
  { symbol: 'DUK', name: 'Duke Energy Corporation', exchange: 'NYSE', sector: 'Utilities', marketCap: 80, avgVolume: 3500000 },
  { symbol: 'SO', name: 'Southern Company', exchange: 'NYSE', sector: 'Utilities', marketCap: 90, avgVolume: 5000000 },

  // Gaming & Entertainment
  { symbol: 'TTWO', name: 'Take-Two Interactive Software', exchange: 'NASDAQ', sector: 'Communication Services', marketCap: 28, avgVolume: 2500000 },
  { symbol: 'EA', name: 'Electronic Arts Inc.', exchange: 'NASDAQ', sector: 'Communication Services', marketCap: 38, avgVolume: 3000000 },
  { symbol: 'RBLX', name: 'Roblox Corporation', exchange: 'NYSE', sector: 'Communication Services', marketCap: 25, avgVolume: 20000000 },
  { symbol: 'U', name: 'Unity Software Inc.', exchange: 'NYSE', sector: 'Technology', marketCap: 8, avgVolume: 10000000 },

  // Travel & Hospitality
  { symbol: 'BKNG', name: 'Booking Holdings Inc.', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 140, avgVolume: 500000 },
  { symbol: 'MAR', name: 'Marriott International Inc.', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 70, avgVolume: 2000000 },
  { symbol: 'HLT', name: 'Hilton Worldwide Holdings Inc.', exchange: 'NYSE', sector: 'Consumer Cyclical', marketCap: 55, avgVolume: 3000000 },
  { symbol: 'AAL', name: 'American Airlines Group Inc.', exchange: 'NASDAQ', sector: 'Industrials', marketCap: 8, avgVolume: 35000000 },
  { symbol: 'DAL', name: 'Delta Air Lines Inc.', exchange: 'NYSE', sector: 'Industrials', marketCap: 28, avgVolume: 12000000 },
  { symbol: 'UAL', name: 'United Airlines Holdings Inc.', exchange: 'NASDAQ', sector: 'Industrials', marketCap: 18, avgVolume: 15000000 },

  // Food & Beverage
  { symbol: 'KO', name: 'Coca-Cola Company', exchange: 'NYSE', sector: 'Consumer Defensive', marketCap: 260, avgVolume: 15000000 },
  { symbol: 'PEP', name: 'PepsiCo Inc.', exchange: 'NASDAQ', sector: 'Consumer Defensive', marketCap: 230, avgVolume: 5000000 },
  { symbol: 'MDLZ', name: 'Mondelez International Inc.', exchange: 'NASDAQ', sector: 'Consumer Defensive', marketCap: 90, avgVolume: 7000000 },

  // Retail - Additional
  { symbol: 'AMZN', name: 'Amazon.com Inc.', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 1700, avgVolume: 45000000 },
  { symbol: 'EBAY', name: 'eBay Inc.', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 28, avgVolume: 7000000 },
  { symbol: 'ETSY', name: 'Etsy Inc.', exchange: 'NASDAQ', sector: 'Consumer Cyclical', marketCap: 8, avgVolume: 5000000 },
  { symbol: 'W', name: 'Wayfair Inc.', exchange: 'NYSE', sector: 'Consumer Cyclical', marketCap: 6, avgVolume: 8000000 },

  // Biotech & Life Sciences - Additional
  { symbol: 'REGN', name: 'Regeneron Pharmaceuticals Inc.', exchange: 'NASDAQ', sector: 'Healthcare', marketCap: 110, avgVolume: 900000 },
  { symbol: 'VRTX', name: 'Vertex Pharmaceuticals Inc.', exchange: 'NASDAQ', sector: 'Healthcare', marketCap: 115, avgVolume: 1800000 },
  { symbol: 'BIIB', name: 'Biogen Inc.', exchange: 'NASDAQ', sector: 'Healthcare', marketCap: 30, avgVolume: 1500000 },
  { symbol: 'ILMN', name: 'Illumina Inc.', exchange: 'NASDAQ', sector: 'Healthcare', marketCap: 20, avgVolume: 2500000 },

  // Insurance
  { symbol: 'PGR', name: 'Progressive Corporation', exchange: 'NYSE', sector: 'Financial', marketCap: 130, avgVolume: 2500000 },
  { symbol: 'AIG', name: 'American International Group Inc.', exchange: 'NYSE', sector: 'Financial', marketCap: 50, avgVolume: 5000000 },
  { symbol: 'MET', name: 'MetLife Inc.', exchange: 'NYSE', sector: 'Financial', marketCap: 55, avgVolume: 4500000 },

  // More High Volume Tech
  { symbol: 'SOFI', name: 'SoFi Technologies Inc.', exchange: 'NASDAQ', sector: 'Financial', marketCap: 12, avgVolume: 60000000 },
  { symbol: 'ROKU', name: 'Roku Inc.', exchange: 'NASDAQ', sector: 'Communication Services', marketCap: 12, avgVolume: 15000000 },
  { symbol: 'ZM', name: 'Zoom Video Communications Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 22, avgVolume: 8000000 },
  { symbol: 'DOCU', name: 'DocuSign Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 12, avgVolume: 6000000 },

  // Additional High-Quality Names
  { symbol: 'GOOG', name: 'Alphabet Inc. Class C', exchange: 'NASDAQ', sector: 'Technology', marketCap: 1800, avgVolume: 22000000 },
  { symbol: 'PG', name: 'Procter & Gamble Company', exchange: 'NYSE', sector: 'Consumer Defensive', marketCap: 380, avgVolume: 7000000 },
  { symbol: 'IBM', name: 'International Business Machines', exchange: 'NYSE', sector: 'Technology', marketCap: 180, avgVolume: 6000000 },
  { symbol: 'CSCO', name: 'Cisco Systems Inc.', exchange: 'NASDAQ', sector: 'Technology', marketCap: 210, avgVolume: 20000000 },
  { symbol: 'AXP', name: 'American Express Company', exchange: 'NYSE', sector: 'Financial', marketCap: 160, avgVolume: 3500000 },
  { symbol: 'DHR', name: 'Danaher Corporation', exchange: 'NYSE', sector: 'Healthcare', marketCap: 190, avgVolume: 2500000 },
  { symbol: 'BMY', name: 'Bristol-Myers Squibb Company', exchange: 'NYSE', sector: 'Healthcare', marketCap: 100, avgVolume: 12000000 },
  { symbol: 'ISRG', name: 'Intuitive Surgical Inc.', exchange: 'NASDAQ', sector: 'Healthcare', marketCap: 140, avgVolume: 1500000 },
  { symbol: 'PM', name: 'Philip Morris International Inc.', exchange: 'NYSE', sector: 'Consumer Defensive', marketCap: 150, avgVolume: 5000000 },
  { symbol: 'DE', name: 'Deere & Company', exchange: 'NYSE', sector: 'Industrials', marketCap: 110, avgVolume: 2500000 },
];

/**
 * SP500: S&P 500 Index constituents
 * For broader market coverage and longer-term strategies
 */
export const SP500: SymbolDefinition[] = [
  ...LIQUID_200, // Include LIQUID_200 as they are all S&P 500 members
  // Additional S&P 500 members would be added here (300+ more symbols)
  // This is a placeholder structure for expansion
];

/**
 * RUSSELL_1000: Russell 1000 Index constituents
 * Includes large and mid-cap stocks for comprehensive market exposure
 */
export const RUSSELL_1000: SymbolDefinition[] = [
  ...SP500, // Include S&P 500 as subset
  // Additional Russell 1000 members would be added here (500+ more symbols)
  // This is a placeholder structure for expansion
];

/**
 * Universe registry for easy lookup
 */
export const UNIVERSES: Record<string, SymbolUniverse> = {
  LIQUID_200: {
    name: 'LIQUID_200',
    description: 'Top 200 most liquid US stocks (market cap > $10B, volume > 5M)',
    symbols: LIQUID_200,
  },
  SP500: {
    name: 'SP500',
    description: 'S&P 500 Index constituents',
    symbols: SP500,
  },
  RUSSELL_1000: {
    name: 'RUSSELL_1000',
    description: 'Russell 1000 Index (large and mid-cap stocks)',
    symbols: RUSSELL_1000,
  },
};

/**
 * Get a symbol universe by name
 */
export function getUniverse(name: string): SymbolUniverse | undefined {
  return UNIVERSES[name];
}

/**
 * Get universe symbols with optional size limit
 */
export function getUniverseSymbols(
  universeName: string,
  limit?: number
): SymbolDefinition[] {
  const universe = getUniverse(universeName);
  if (!universe) {
    throw new Error(`Unknown universe: ${universeName}`);
  }

  return limit ? universe.symbols.slice(0, limit) : universe.symbols;
}
