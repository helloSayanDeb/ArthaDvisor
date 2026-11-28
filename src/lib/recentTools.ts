export interface RecentToolEntry {
  href: string;
  label: string;
  category: string;
}

const RECENT_TOOLS_KEY = 'ad_recent_tools';
const MAX_RECENT = 5;

export function readRecentTools(): RecentToolEntry[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(RECENT_TOOLS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (x): x is RecentToolEntry =>
          Boolean(x && typeof x.href === 'string' && typeof x.label === 'string'),
      )
      .slice(0, MAX_RECENT);
  } catch {
    return [];
  }
}

export function recordRecentTool(entry: RecentToolEntry): RecentToolEntry[] {
  if (typeof window === 'undefined') return [];
  const cleanHref = entry.href.split('?')[0];
  if (!cleanHref || cleanHref === '/') return readRecentTools();
  const normalized: RecentToolEntry = {
    href: cleanHref,
    label: entry.label,
    category: entry.category || 'Tool',
  };
  const prev = readRecentTools().filter((item) => item.href !== cleanHref);
  const next = [normalized, ...prev].slice(0, MAX_RECENT);
  try {
    window.localStorage.setItem(RECENT_TOOLS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
  return next;
}
