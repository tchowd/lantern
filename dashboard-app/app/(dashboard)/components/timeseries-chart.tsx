'use client';

import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

type Row = Record<string, string | number>;

const AXIS = { fontSize: 11, fill: '#8b95a7', tickLine: false, axisLine: false };
const GRID_STROKE = '#232a38';

export function TimeseriesChart({
  series,
  valueKey,
  color = '#4c8bf5',
}: {
  series: Row[];
  valueKey: string;
  color?: string;
}) {
  if (!series.length) return null;
  const gradientId = `fill-${valueKey}`;
  return (
    <div className="chart">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <XAxis
            dataKey="day"
            {...AXIS}
            tickFormatter={(d: string) => (typeof d === 'string' && d.length >= 10 ? d.slice(5) : d)}
            interval="preserveStartEnd"
            minTickGap={24}
          />
          <YAxis {...AXIS} width={36} allowDecimals={false} />
          <Tooltip
            contentStyle={{
              background: '#1b2130',
              border: `1px solid ${GRID_STROKE}`,
              borderRadius: 8,
              fontSize: 12,
              color: '#e6e9ef',
            }}
            labelStyle={{ color: '#8b95a7' }}
          />
          <Area type="monotone" dataKey={valueKey} stroke={color} fill={`url(#${gradientId})`} strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
