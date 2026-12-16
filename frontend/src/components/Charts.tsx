import React from 'react';

export interface ChartDatum {
  label: string;
  value: number;
  color?: string;
}

export interface TrendPoint {
  month: string;
  contracts_created: number;
  payments_scheduled?: number;
  payments_paid?: number;
  obligations_due?: number;
}

const DEFAULT_PALETTE = [
  '#7c3aed',
  '#2563eb',
  '#059669',
  '#d97706',
  '#dc2626',
  '#0891b2',
  '#4f46e5',
  '#db2777',
];

export const DonutChart: React.FC<{
  data: ChartDatum[];
  title: string;
  emptyLabel?: string;
  size?: number;
}> = ({ data, title, emptyLabel = 'No data', size = 156 }) => {
  const nonZero = data.filter(d => d.value > 0);
  const total = nonZero.reduce((acc, d) => acc + d.value, 0);

  if (total === 0) {
    return (
      <div style={{ padding: '16px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
        {emptyLabel}
      </div>
    );
  }

  const strokeWidth = 22;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  let cumulative = 0;

  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '20px', flexWrap: 'wrap' }}>
      <svg
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        aria-label={`${title}: ${total}`}
        style={{ flexShrink: 0 }}
      >
        <title>{`${title}: ${total}`}</title>
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="#f1f5f9"
          strokeWidth={strokeWidth}
        />
        {nonZero.map((d, idx) => {
          const fraction = d.value / total;
          const dashLength = fraction * circumference;
          const dashOffset = -cumulative * circumference;
          cumulative += fraction;
          const color = d.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
          return (
            <circle
              key={d.label}
              cx={size / 2}
              cy={size / 2}
              r={radius}
              fill="none"
              stroke={color}
              strokeWidth={strokeWidth}
              strokeDasharray={`${dashLength} ${circumference - dashLength}`}
              strokeDashoffset={dashOffset}
              transform={`rotate(-90 ${size / 2} ${size / 2})`}
            />
          );
        })}
        <text
          x="50%"
          y="50%"
          textAnchor="middle"
          dominantBaseline="central"
          style={{ fontSize: '22px', fontWeight: 700, fill: '#0f172a' }}
        >
          {total}
        </text>
      </svg>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: 1, minWidth: '140px' }}>
        {nonZero.map((d, idx) => {
          const pct = Math.round((d.value / total) * 100);
          const color = d.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
          return (
            <div
              key={d.label}
              style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', gap: '8px' }}
            >
              <span style={{ display: 'flex', alignItems: 'center', gap: '6px', color: '#334155' }}>
                <span style={{ width: '10px', height: '10px', borderRadius: '3px', background: color, display: 'inline-block', flexShrink: 0 }} />
                <span>{d.label}</span>
              </span>
              <span style={{ color: '#475569', fontWeight: 600, whiteSpace: 'nowrap' }}>
                {d.value} ({pct}%)
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export const HorizontalBarChart: React.FC<{
  data: ChartDatum[];
  title: string;
  emptyLabel?: string;
  formatValue?: (v: number) => string;
}> = ({ data, title, emptyLabel = 'No data', formatValue = v => v.toLocaleString() }) => {
  const max = Math.max(...data.map(d => d.value), 0);

  if (data.length === 0 || max === 0) {
    return (
      <div style={{ padding: '16px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
        {emptyLabel}
      </div>
    );
  }

  return (
    <figure aria-label={title} style={{ display: 'flex', flexDirection: 'column', gap: '10px', margin: 0 }}>
      {data.map((d, idx) => {
        const widthPct = max > 0 ? Math.max((d.value / max) * 100, d.value > 0 ? 4 : 0) : 0;
        const color = d.color || DEFAULT_PALETTE[idx % DEFAULT_PALETTE.length];
        return (
          <div key={d.label}>
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', marginBottom: '4px' }}>
              <span style={{ color: '#334155', fontWeight: 500 }}>{d.label}</span>
              <span style={{ color: '#0f172a', fontWeight: 600 }}>{formatValue(d.value)}</span>
            </div>
            <div style={{ height: '8px', background: '#f1f5f9', borderRadius: '4px', overflow: 'hidden' }}>
              <div style={{ width: `${widthPct}%`, height: '100%', background: color, borderRadius: '4px', transition: 'width 0.3s ease' }} />
            </div>
          </div>
        );
      })}
    </figure>
  );
};

export const TrendBarChart: React.FC<{
  trends: TrendPoint[];
  title: string;
  emptyLabel?: string;
  contractsLabel?: string;
  obligationsLabel?: string;
}> = ({
  trends,
  title,
  emptyLabel = 'No trend data',
  contractsLabel = 'Contracts',
  obligationsLabel = 'Obligations',
}) => {
  if (!trends || trends.length === 0) {
    return (
      <div style={{ padding: '20px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
        {emptyLabel}
      </div>
    );
  }

  const maxVal = Math.max(
    1,
    ...trends.map(t => Math.max(t.contracts_created || 0, t.obligations_due || 0)),
  );
  const barAreaHeight = 120;

  return (
    <figure aria-label={title} style={{ margin: 0 }}>
      <div style={{ display: 'flex', gap: '16px', marginBottom: '12px', fontSize: '12px', color: '#475569' }}>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#7c3aed', display: 'inline-block' }} />
          {contractsLabel}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <span style={{ width: '10px', height: '10px', borderRadius: '2px', background: '#0ea5e9', display: 'inline-block' }} />
          {obligationsLabel}
        </span>
      </div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: '12px', height: `${barAreaHeight + 28}px`, overflowX: 'auto', paddingBottom: '4px' }}>
        {trends.map(point => {
          const cHeight = Math.round(((point.contracts_created || 0) / maxVal) * barAreaHeight);
          const oHeight = Math.round(((point.obligations_due || 0) / maxVal) * barAreaHeight);
          return (
            <div
              key={point.month}
              style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: '1 0 48px', gap: '4px' }}
            >
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: '4px', height: `${barAreaHeight}px` }}>
                <div
                  title={`${contractsLabel}: ${point.contracts_created || 0}`}
                  style={{
                    width: '14px',
                    height: `${Math.max(cHeight, point.contracts_created ? 4 : 0)}px`,
                    background: '#7c3aed',
                    borderRadius: '3px 3px 0 0',
                  }}
                />
                <div
                  title={`${obligationsLabel}: ${point.obligations_due || 0}`}
                  style={{
                    width: '14px',
                    height: `${Math.max(oHeight, point.obligations_due ? 4 : 0)}px`,
                    background: '#0ea5e9',
                    borderRadius: '3px 3px 0 0',
                  }}
                />
              </div>
              <span style={{ fontSize: '11px', color: '#64748b', whiteSpace: 'nowrap' }}>{point.month}</span>
            </div>
          );
        })}
      </div>
    </figure>
  );
};
