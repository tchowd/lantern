import { getClient, getProject } from '@/lib/data-source';
import { demographics } from '@/lib/queries';
import { CountTable } from '../components/count-table';
import { ErrorPanel, NoDataPanel } from '../components/data-states';

export const dynamic = 'force-dynamic';

export default async function AudiencePage() {
  let client;
  try {
    client = getClient();
  } catch (err) {
    return <ErrorPanel message={(err as Error).message} />;
  }

  const project = await getProject(client);
  if (!project) return <NoDataPanel />;

  const data = await demographics(client, project, 30);

  return (
    <>
      <p className="muted" style={{ marginBottom: 14 }}>
        Geo is from pageviews in the last 30 days. Device / browser / OS / screen sampled from{' '}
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
