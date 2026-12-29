import { useEffect, useState } from 'react';
import { useDataStore } from './data';

/** Re-runs a local (SQLite) query on mount, when deps change, and whenever local data changes. */
export function useLiveQuery<T>(query: () => Promise<T>, deps: unknown[], initial: T): T {
  const version = useDataStore((s) => s.version);
  const [data, setData] = useState<T>(initial);
  useEffect(() => {
    let cancelled = false;
    query()
      .then((result) => {
        if (!cancelled) setData(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, ...deps]);
  return data;
}
