/** Recent search queries (persisted in localStorage, most recent first). */

const KEY = "singtv:search-recents";
const MAX_RECENTS = 6;

export function loadRecents(): string[] {
  try {
    const raw = localStorage.getItem(KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((v): v is string => typeof v === "string" && v.trim().length > 0)
      .slice(0, MAX_RECENTS);
  } catch {
    return [];
  }
}

function save(list: string[]): string[] {
  const next = list.slice(0, MAX_RECENTS);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    /* best-effort */
  }
  return next;
}

/** Add a query to the front (deduped, case-insensitive). */
export function addRecent(query: string, current: string[] = loadRecents()): string[] {
  const q = query.trim();
  if (!q) return current;
  const lower = q.toLowerCase();
  return save([q, ...current.filter((item) => item.toLowerCase() !== lower)]);
}

export function removeRecent(query: string, current: string[] = loadRecents()): string[] {
  return save(current.filter((item) => item !== query));
}

export function clearRecents(): void {
  save([]);
}
