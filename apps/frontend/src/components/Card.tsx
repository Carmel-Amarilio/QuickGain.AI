import { ReactNode } from 'react';

interface CardProps {
  title?: string;
  subtitle?: string;
  children: ReactNode;
  className?: string;
  headerAction?: ReactNode;
}

export function Card({ title, subtitle, children, className = '', headerAction }: CardProps) {
  return (
    <div className={`bg-slate-900 rounded-lg border border-slate-800 ${className}`}>
      {(title || subtitle || headerAction) && (
        <div className="p-4 border-b border-slate-800 flex items-center justify-between">
          <div>
            {title && <h3 className="text-lg font-semibold text-white">{title}</h3>}
            {subtitle && <p className="text-sm text-slate-400">{subtitle}</p>}
          </div>
          {headerAction && <div>{headerAction}</div>}
        </div>
      )}
      <div className="p-6">
        {children}
      </div>
    </div>
  );
}

interface StatCardProps {
  label: string;
  value: string | number;
  subtitle?: string;
  icon?: string;
  trend?: 'up' | 'down' | 'neutral';
  color?: 'emerald' | 'red' | 'blue' | 'yellow' | 'slate';
}

export function StatCard({ label, value, subtitle, icon, trend, color = 'slate' }: StatCardProps) {
  const colorClasses = {
    emerald: 'text-emerald-400 bg-emerald-500/10',
    red: 'text-red-400 bg-red-500/10',
    blue: 'text-blue-400 bg-blue-500/10',
    yellow: 'text-yellow-400 bg-yellow-500/10',
    slate: 'text-slate-400 bg-slate-500/10',
  };

  const trendIcons = {
    up: '↗',
    down: '↘',
    neutral: '→',
  };

  return (
    <div className="bg-slate-900 rounded-lg p-4 border border-slate-800">
      <div className="flex items-start justify-between mb-2">
        <span className="text-sm text-slate-400">{label}</span>
        {icon && (
          <span className={`text-2xl ${colorClasses[color]}`}>
            {icon}
          </span>
        )}
      </div>
      <div className="flex items-baseline gap-2">
        <span className={`text-2xl font-bold ${colorClasses[color].split(' ')[0]}`}>
          {value}
        </span>
        {trend && (
          <span className={`text-sm ${
            trend === 'up' ? 'text-emerald-400' :
            trend === 'down' ? 'text-red-400' :
            'text-slate-400'
          }`}>
            {trendIcons[trend]}
          </span>
        )}
      </div>
      {subtitle && (
        <p className="text-xs text-slate-500 mt-1">{subtitle}</p>
      )}
    </div>
  );
}

interface ProgressBarProps {
  label: string;
  value: number;
  max: number;
  color?: 'emerald' | 'red' | 'blue' | 'yellow';
  showPercentage?: boolean;
}

export function ProgressBar({ label, value, max, color = 'blue', showPercentage = true }: ProgressBarProps) {
  const percentage = max > 0 ? (value / max) * 100 : 0;

  const colorClasses = {
    emerald: 'bg-emerald-500',
    red: 'bg-red-500',
    blue: 'bg-blue-500',
    yellow: 'bg-yellow-500',
  };

  return (
    <div>
      <div className="flex justify-between text-sm mb-1">
        <span className="text-slate-300">{label}</span>
        {showPercentage && (
          <span className="text-slate-400">
            {percentage.toFixed(1)}%
          </span>
        )}
      </div>
      <div className="flex items-center gap-2">
        <div className="flex-1 bg-slate-800 rounded-full h-2 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${colorClasses[color]}`}
            style={{ width: `${Math.min(percentage, 100)}%` }}
          />
        </div>
        <span className="text-xs text-slate-500 min-w-[80px] text-right">
          {value.toLocaleString()} / {max.toLocaleString()}
        </span>
      </div>
    </div>
  );
}
