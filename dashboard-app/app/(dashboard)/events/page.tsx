import { getClient, getProject } from '@/lib/data-source';
import { events } from '@/lib/queries';
import { Sparkline } from '../components/sparkline';
import { CountTable } from '../components/count-table';
import { ErrorPanel, NoDataPanel } from '../components/data-states';

export const dynamic = 'force-dynamic';

export default async function EventsPage() {
  let client;
  try {
    client = getClient();
  } catch (err) {
    return <ErrorPanel message={(err as Error).message} />;
  }

  const project = await getProject(client);
  if (!project) return <NoDataPanel />;

  const data = await events(client, project, 30);

  return (
    <>
      <div className="cards">
        <div className="card">
          <div className="label">Events</div>
          <div className="value">{data.total}</div>
        </div>
      </div>

      <div className="panel">
        <h3>Events per day (30d)</h3>
        <Sparkline series={data.timeseries} valueKey="count" labelKey="day" />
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
