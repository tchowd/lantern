import { getClient, getProject } from '@/lib/data-source';
import { sessions } from '@/lib/queries';
import { formatDuration } from '@/lib/format';
import { ErrorPanel, NoDataPanel } from '../components/data-states';

export const dynamic = 'force-dynamic';

export default async function SessionsPage() {
  let client;
  try {
    client = getClient();
  } catch (err) {
    return <ErrorPanel message={(err as Error).message} />;
  }

  const project = await getProject(client);
  if (!project) return <NoDataPanel />;

  const rows = await sessions(client, project, 100);

  if (!rows.length) {
    return (
      <div className="panel">
        <div className="empty">No sessions yet.</div>
      </div>
    );
  }

  return (
    <div className="panel">
      <h3>Recent sessions</h3>
      <table>
        <thead>
          <tr>
            <th>Device</th>
            <th>Browser / OS</th>
            <th>Location</th>
            <th className="num">Views</th>
            <th className="num">Duration</th>
            <th>Referrer</th>
            <th>Started</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((s, i) => {
            const geo = [s.city, s.region, s.country].filter(Boolean).join(', ');
            return (
              <tr key={String(s.session_id ?? i)}>
                <td>{String(s.device_type ?? '?')}</td>
                <td>
                  {String(s.browser ?? '?')} / {String(s.os ?? '?')}
                </td>
                <td>{geo || '—'}</td>
                <td className="num">{Number(s.page_views ?? 0)}</td>
                <td className="num">{formatDuration(Number(s.total_duration ?? 0))}</td>
                <td>{String(s.referrer ?? '—')}</td>
                <td className="muted">{String(s.session_start ?? '').slice(0, 16).replace('T', ' ')}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
