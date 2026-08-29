import { getClient, getProject } from '@/lib/data-source';
import { heatmap, heatmapPaths } from '@/lib/queries';
import { CountTable } from '../components/count-table';
import { ErrorPanel, NoDataPanel } from '../components/data-states';

export const dynamic = 'force-dynamic';

export default async function HeatmapPage() {
  let client;
  try {
    client = getClient();
  } catch (err) {
    return <ErrorPanel message={(err as Error).message} />;
  }

  const project = await getProject(client);
  if (!project) return <NoDataPanel />;

  const paths = await heatmapPaths(client, project);
  if (!paths.length) {
    return (
      <div className="panel">
        <div className="empty">No heatmap data. Enable heatmaps on the provider and handler.</div>
      </div>
    );
  }

  // No path switcher yet — that needs a client component (piece 5 territory,
  // alongside the actual visual click-overlay canvas the vanilla dashboard
  // has). This shows the busiest page by default.
  const path = paths.includes('/') ? '/' : paths[0];
  const data = await heatmap(client, project, path);

  return (
    <>
      <div className="panel">
        <div className="flex" style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          <h3 style={{ margin: 0 }}>Page: {path}</h3>
          <span className="pill">
            {data.clickCount} clicks · avg scroll depth {data.avgScrollDepthPct}%
          </span>
        </div>
      </div>
      <CountTable title="Most-clicked selectors" items={data.topSelectors} />
      <p className="muted">
        {paths.length > 1
          ? `${paths.length} pages have heatmap data; a page switcher isn't wired up yet.`
          : null}
      </p>
    </>
  );
}
