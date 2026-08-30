'use client';

import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { hrefWithParams, withParam } from '@/lib/search';

export function HeatmapPathSelect({ paths, current }: { paths: string[]; current: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  return (
    <select
      id="heatPath"
      value={current}
      aria-label="Heatmap page"
      onChange={(e) => router.push(hrefWithParams(pathname, withParam(searchParams, 'heat', e.target.value)))}
    >
      {paths.map((p) => (
        <option key={p} value={p}>
          {p}
        </option>
      ))}
    </select>
  );
}
