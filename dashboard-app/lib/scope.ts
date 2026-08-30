import { getDataSource, resolveProject } from './data-source';
import { parseDays, parseFilters, firstParam, type DashboardSearch } from './params';

export async function resolveScope(sp: DashboardSearch) {
  const { client, readOnly } = getDataSource();
  const project = await resolveProject(client, firstParam(sp.project));
  const days = parseDays(sp.days);
  const filters = parseFilters(sp, readOnly);
  return { client, readOnly, project, days, filters };
}
