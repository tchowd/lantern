import { getClient, getProject } from '@/lib/data-source';
import { overview } from '@/lib/queries';
import { formatDuration } from '@/lib/format';
import { Sparkline } from '../components/sparkline';
import { CountTable } from '../components/count-table';
import { ErrorPanel, NoDataPanel } from '../components/data-states';

// Next's static analysis doesn't know getClient()/overview() are dynamic (no
// cookies()/uncached fetch it recognizes), so it would otherwise prerender
// this once at build time and freeze the numbers — wrong for live analytics.
export const dynamic = 'force-dynamic';

export default async function OverviewPage() {
  let client;
  try {
    client = getClient();
  } catch (err) {
    return <ErrorPanel message={(err as Error).message} />;
  }

  const project = await getProject(client);
  if (!project) return <NoDataPanel />;

  const data = await overview(client, project, 30);

  return (
    <>
      <div className="cards">
        <div className="card">
          <div className="label">Pageviews</div>
          <div className="value">{data.pageviews}</div>
        </div>
        <div className="card">
          <div className="label">Unique sessions</div>
          <div className="value">{data.uniqueSessions}</div>
        </div>
        <div className="card">
          <div className="label">Avg duration</div>
          <div className="value">{formatDuration(data.avgDurationSeconds)}</div>
        </div>
      </div>

      <div className="grid2">
        <div className="panel">
          <h3>Pageviews per day (30d)</h3>
          <Sparkline series={data.timeseries} valueKey="views" labelKey="day" />
        </div>
        <div className="panel">
          <h3>Unique visitors per day (30d)</h3>
          <Sparkline series={data.timeseries} valueKey="visitors" labelKey="day" />
        </div>
      </div>

      <div className="panel">
        <h3>Top pages</h3>
        {data.topPages.length === 0 ? (
          <div className="empty">No data.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Page</th>
                <th className="num">Views</th>
                <th className="num">Visitors</th>
                <th className="num">Avg duration</th>
              </tr>
            </thead>
            <tbody>
              {data.topPages.map((p) => (
                <tr key={p.key}>
                  <td>{p.key}</td>
                  <td className="num">{p.count}</td>
                  <td className="num">{p.visitors}</td>
                  <td className="num">{formatDuration(p.avgDuration)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <CountTable title="Top referrers" items={data.topReferrers} />
    </>
  );
}
