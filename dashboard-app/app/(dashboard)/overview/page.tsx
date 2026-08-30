import { overview } from '@/lib/queries';
import { resolveScope } from '@/lib/scope';
import type { DashboardSearch } from '@/lib/params';
import { formatDuration } from '@/lib/format';
import { TimeseriesChart } from '../components/timeseries-chart';
import { CountTable } from '../components/count-table';
import { ErrorPanel, NoDataPanel } from '../components/data-states';

export const dynamic = 'force-dynamic';

export default async function OverviewPage({ searchParams }: { searchParams: Promise<DashboardSearch> }) {
  const sp = await searchParams;
  let scope;
  try {
    scope = await resolveScope(sp);
  } catch (err) {
    return <ErrorPanel message={(err as Error).message} />;
  }
  if (!scope.project) return <NoDataPanel />;

  const data = await overview(scope.client, scope.project, scope.days, scope.filters);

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
          <h3>Pageviews per day</h3>
          <TimeseriesChart series={data.timeseries} valueKey="views" />
        </div>
        <div className="panel">
          <h3>Unique visitors per day</h3>
          <TimeseriesChart series={data.timeseries} valueKey="visitors" color="#f5a623" />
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
