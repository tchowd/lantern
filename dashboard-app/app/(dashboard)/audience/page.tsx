import { demographics } from '@/lib/queries';
import { resolveScope } from '@/lib/scope';
import { formatDaysLabel, type DashboardSearch } from '@/lib/params';
import { CountTable } from '../components/count-table';
import { ErrorPanel, NoDataPanel } from '../components/data-states';

export const dynamic = 'force-dynamic';

export default async function AudiencePage({ searchParams }: { searchParams: Promise<DashboardSearch> }) {
  const sp = await searchParams;
  let scope;
  try {
    scope = await resolveScope(sp);
  } catch (err) {
    return <ErrorPanel message={(err as Error).message} />;
  }
  if (!scope.project) return <NoDataPanel />;

  const data = await demographics(scope.client, scope.project, scope.days, scope.filters);

  return (
    <>
      <p className="muted" style={{ marginBottom: 14 }}>
        Geo is from pageviews in the last {formatDaysLabel(scope.days)}. Device / browser / OS / screen sampled from{' '}
        {data.sampledSessions} recent sessions.
      </p>
      <div className="grid2">
        <CountTable title="Countries" items={data.countries} />
        <CountTable title="Devices" items={data.devices} />
        <CountTable title="Browsers" items={data.browsers} />
        <CountTable title="Operating systems" items={data.os} />
        <CountTable title="Screen width" items={data.screens} />
        <CountTable title="Regions" items={data.regions} />
        <CountTable title="Cities" items={data.cities} />
      </div>
    </>
  );
}
