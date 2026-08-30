'use server';

import { getDataSource } from './data-source';
import { filterOptions } from './queries';

export async function loadFilterOptions(project: string, days: number) {
  if (!project) {
    return { pages: [], referrers: [], users: [], utmSource: [], utmMedium: [], utmCampaign: [] };
  }
  const { client, readOnly } = getDataSource();
  return filterOptions(client, project, days, readOnly);
}
