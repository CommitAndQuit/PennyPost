import React from 'react';
import { calculateBudgetPieLayout } from '../lib/txnTheme';

interface SpendDonutProps {
  fraction: number;
  size?: number;
  color: string;
  trackColor: string;
  /** Enables concentric multi-turn layout when fraction > 1 and isOverBudget is true. */
  budgetMode?: boolean;
  isOverBudget?: boolean;
  label?: string;
}

export const SpendDonut: React.FC<SpendDonutProps> = ({
  fraction,
  size = 112,
  color,
  trackColor,
  budgetMode = false,
  isOverBudget = false,
  label,
}) => {
  const layout = budgetMode
    ? calculateBudgetPieLayout(fraction, isOverBudget)
    : {
        ringCount: 1,
        percentage: Math.round(Math.min(1, Math.max(0, fraction)) * 100),
        ringProgresses: [Math.min(1, Math.max(0, fraction))],
      };

  const center = size / 2;

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      aria-label={label ?? `${layout.percentage}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {layout.ringCount === 1 ? (
          (() => {
            const strokeWidth = size * 0.155;
            const radius = (size - strokeWidth) / 2;
            const circumference = 2 * Math.PI * radius;
            const progress = layout.ringProgresses[0] ?? 0;
            const dashOffset = circumference * (1 - progress);
            return (
              <g transform={`rotate(-90 ${center} ${center})`}>
                <circle
                  cx={center}
                  cy={center}
                  r={radius}
                  fill="none"
                  stroke={trackColor}
                  strokeWidth={strokeWidth}
                />
                {progress > 0 && (
                  <circle
                    cx={center}
                    cy={center}
                    r={radius}
                    fill="none"
                    stroke={color}
                    strokeWidth={strokeWidth}
                    strokeLinecap="round"
                    strokeDasharray={circumference}
                    strokeDashoffset={dashOffset}
                  />
                )}
              </g>
            );
          })()
        ) : (
          (() => {
            const strokeWidth = layout.ringCount === 2 ? size * 0.095 : size * 0.075;
            const gap = layout.ringCount === 2 ? size * 0.035 : size * 0.025;
            return Array.from({ length: layout.ringCount }, (_, i) => {
              const radius = (size - strokeWidth) / 2 - i * (strokeWidth + gap);
              if (radius <= 0) return null;
              const circumference = 2 * Math.PI * radius;
              const progress = layout.ringProgresses[i] ?? 0;
              const dashOffset = circumference * (1 - progress);
              return (
                <g key={i} transform={`rotate(-90 ${center} ${center})`}>
                  <circle
                    cx={center}
                    cy={center}
                    r={radius}
                    fill="none"
                    stroke={trackColor}
                    strokeWidth={strokeWidth}
                  />
                  {progress > 0 && (
                    <circle
                      cx={center}
                      cy={center}
                      r={radius}
                      fill="none"
                      stroke={color}
                      strokeWidth={strokeWidth}
                      strokeLinecap="round"
                      strokeDasharray={circumference}
                      strokeDashoffset={dashOffset}
                    />
                  )}
                </g>
              );
            });
          })()
        )}
      </svg>
      <span
        className="absolute font-bold font-tabular text-center leading-none"
        style={{
          color,
          fontSize: layout.ringCount >= 2 ? '16px' : size >= 115 ? '20px' : '18px',
        }}
      >
        {layout.percentage}%
      </span>
    </div>
  );
};
