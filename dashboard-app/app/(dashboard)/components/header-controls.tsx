'use client';

import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import { DAY_OPTIONS } from '@/lib/params';
import { hrefWithParams, withParam } from '@/lib/search';

export function HeaderControls({ projects }: { projects: string[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const project = searchParams.get('project') || projects[0] || '';
  const days = searchParams.get('days') || '7';

  function set(key: string, value: string) {
    router.push(hrefWithParams(pathname, withParam(searchParams, key, value)));
  }

  return (
    <>
      {projects.length > 0 && (
        <label className="muted">
          project
          <select value={project} onChange={(e) => set('project', e.target.value)}>
            {projects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="muted">
        range
        <select value={days} onChange={(e) => set('days', e.target.value)}>
          {DAY_OPTIONS.map((opt) => (
            <option key={opt.value} value={String(opt.value)}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}

export function HeaderControlsFallback({ projects }: { projects: string[] }) {
  return (
    <>
      {projects.length > 0 && (
        <label className="muted">
          project
          <select defaultValue={projects[0]} disabled>
            {projects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="muted">
        range
        <select defaultValue="7" disabled>
          {DAY_OPTIONS.map((opt) => (
            <option key={opt.value} value={String(opt.value)}>
              {opt.label}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
