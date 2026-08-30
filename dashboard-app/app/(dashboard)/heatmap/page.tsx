import { Suspense } from 'react';
import { heatmap, heatmapPaths } from '@/lib/queries';
import { resolveScope } from '@/lib/scope';
import { pickHeatPath, type DashboardSearch } from '@/lib/params';
import { CountTable } from '../components/count-table';
import { ErrorPanel, NoDataPanel } from '../components/data-states';
import { HeatmapCanvas } from '../components/heatmap-canvas';
import { HeatmapPathSelect } from '../components/heatmap-path-select';

export const dynamic = 'force-dynamic';

export default async function HeatmapPage({ searchParams }: { searchParams: Promise<DashboardSearch> }) {
  const sp = await searchParams;
  let scope;
  try {
    scope = await resolveScope(sp);
  } catch (err) {
    return <ErrorPanel message={(err as Error).message} />;
  }
  if (!scope.project) return <NoDataPanel />;

  const paths = await heatmapPaths(scope.client, scope.project);
  if (!paths.length) {
    return (
      <div className="panel">
        <div className="empty">No heatmap data. Enable heatmaps on the provider and handler.</div>
      </div>
    );
  }

  const path = pickHeatPath(sp.heat, paths);
  if (!path) {
    return (
      <div className="panel">
        <div className="empty">No heatmap data. Enable heatmaps on the provider and handler.</div>
      </div>
    );
  }

  const data = await heatmap(scope.client, scope.project, path);

  return (
    <>
      <div className="panel">
        <div className="flex">
          <h3 style={{ margin: 0 }}>Page</h3>
          <Suspense
            fallback={
              <select disabled aria-label="Heatmap page">
                <option>{path}</option>
              </select>
            }
          >
            <HeatmapPathSelect paths={paths} current={path} />
          </Suspense>
          <span className="pill">
            {data.clickCount} clicks · avg scroll depth {data.avgScrollDepthPct}%
          </span>
        </div>
      </div>
      <div className="panel">
        <HeatmapCanvas clicks={data.clicks} />
      </div>
      <CountTable title="Most-clicked selectors" items={data.topSelectors} />
    </>
  );
}
