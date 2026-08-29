interface SparklineProps<T> {
  series: T[];
  valueKey: keyof T;
  labelKey: keyof T;
}

// Pure server-rendered CSS bars — no client JS, no chart library yet
// (that's a separate piece of work). Good enough to show a trend shape.
export function Sparkline<T extends Record<string, unknown>>({ series, valueKey, labelKey }: SparklineProps<T>) {
  if (!series.length) return null;
  const max = Math.max(1, ...series.map((s) => Number(s[valueKey]) || 0));
  return (
    <div className="spark">
      {series.map((s, i) => {
        const value = Number(s[valueKey]) || 0;
        const height = Math.round((value / max) * 100);
        return <div key={i} style={{ height: `${height}%` }} title={`${String(s[labelKey])}: ${value}`} />;
      })}
    </div>
  );
}
