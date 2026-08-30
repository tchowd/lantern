import { events } from '@/lib/queries';
import { resolveScope } from '@/lib/scope';
import type { DashboardSearch } from '@/lib/params';
import { TimeseriesChart } from '../components/timeseries-chart';
import { CountTable } from '../components/count-table';
import { ErrorPanel, NoDataPanel } from '../components/data-states';

export const dynamic = 'force-dynamic';

export default async function EventsPage({ searchParams }: { searchParams: Promise<DashboardSearch> }) {
  const sp = await searchParams;
  let scope;
  try {
    scope = await resolveScope(sp);
  } catch (err) {
    return <ErrorPanel message={(err as Error).message} />;
  }
  if (!scope.project) return <NoDataPanel />;

  const data = await events(scope.client, scope.project, scope.days, scope.filters);

  return (
    <>
      <div className="cards">
        <div className="card">
          <div className="label">Events</div>
          <div className="value">{data.total}</div>
        </div>
      </div>

      <div className="panel">
        <h3>Events per day</h3>
        <TimeseriesChart series={data.timeseries} valueKey="count" />
      </div>

      <div className="grid2">
        <CountTable title="By name" items={data.byName} />
        <CountTable title="By page" items={data.byPage} />
      </div>

      <div className="panel">
        <h3>Recent events</h3>
        {data.recent.length === 0 ? (
          <div className="empty">No events.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Page</th>
                <th>Props</th>
                <th>Time</th>
              </tr>
            </thead>
            <tbody>
              {data.recent.map((e, i) => (
                <tr key={i}>
                  <td>{String(e.event_name)}</td>
                  <td>{String(e.page_path ?? '—')}</td>
                  <td className="muted">{e.event_props ? JSON.stringify(e.event_props) : ''}</td>
                  <td className="muted">{String(e.created_at ?? '').slice(0, 16).replace('T', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}
