import type { CountItem } from '@/lib/queries';

export function CountTable({ title, items }: { title: string; items: CountItem[] }) {
  if (!items.length) {
    return (
      <div className="panel">
        <h3>{title}</h3>
        <div className="empty">No data.</div>
      </div>
    );
  }
  const max = items[0].count || 1;
  return (
    <div className="panel">
      <h3>{title}</h3>
      <table>
        <tbody>
          {items.map((item) => (
            <tr key={item.key}>
              <td>{item.key}</td>
              <td className="num">{item.count}</td>
              <td style={{ width: 120 }}>
                <div className="bar" style={{ width: `${Math.round((item.count / max) * 100)}%` }} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
