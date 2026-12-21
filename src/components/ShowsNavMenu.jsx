import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ChevronDown, ChevronRight, Loader2, LayoutDashboard, Users, Star } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/lib/supabaseClient';
import { useAuth } from '@/contexts/SupabaseAuthContext';
import { withoutArchived } from '@/lib/archivedProjects';
import { getShowAccess } from '@/lib/showAccess';
import { SHOW_SECTION_TITLES, SHOW_SECTION_ROUTES, DASHBOARD_BUCKETS, sectionAllowed } from '@/lib/showSections';
import { loadDashboardPrefs, orderBuckets, orderTools } from '@/lib/dashboardPrefs';
import { cn } from '@/lib/utils';

// Newest shows first; the full list stays one click away on the Horse Show Manager page.
export const MAX_SHOWS = 8;
const REFRESH_AFTER_MS = 60 * 1000;
const CLOSE_DELAY_MS = 180;

// Menu wording and links for tools that are not in the Manage Access picker or need their own link.
const TOOL_TITLES = { ...SHOW_SECTION_TITLES, patternBook: 'Pattern Book Builder', publicBranding: 'Event & Public Branding Links' };
const TOOL_ROUTES = {
  ...SHOW_SECTION_ROUTES,
  patternBook: () => '/pattern-book-builder',
  publicBranding: (showId) => `/horse-show-manager/public-branding/${showId}`,
};

/**
 * Links shown for one show, limited to what this person may open.
 * With a saved dashboard setup: "Your dashboard" tools first (same order as the dashboard,
 * favorites marked), then "More tools". Without one, every tool in the default order.
 */
export const toolsFor = (show, user, prefs = null) => {
  const access = getShowAccess(show, user);
  const items = [
    { key: 'workspace', title: 'Show Workspace', to: `/horse-show-manager/show/${show.id}`, icon: LayoutDashboard },
  ];
  if (access.canManage) {
    items.push({ key: 'access', title: 'Access Management', to: `/horse-show-manager/show/${show.id}?access=1`, icon: Users });
  }
  const allowed = (key) => access.role !== 'section_admin' || sectionAllowed(key, access.sections);
  const toolItem = (key) => ({
    key,
    title: TOOL_TITLES[key],
    to: TOOL_ROUTES[key](show.id),
    favorite: !!prefs?.favorites?.includes(key),
  });

  const names = orderBuckets(DASHBOARD_BUCKETS.map((b) => b.name), prefs);
  const ordered = names.flatMap((name) => {
    const bucket = DASHBOARD_BUCKETS.find((b) => b.name === name);
    return orderTools(bucket.keys, prefs, name);
  }).filter(allowed);

  if (!prefs) return [...items, ...ordered.map(toolItem)];

  const mine = ordered.filter((k) => prefs.added.includes(k));
  const more = ordered.filter((k) => !prefs.added.includes(k));
  if (mine.length) items.push({ key: 'h-dashboard', heading: 'Your dashboard' }, ...mine.map(toolItem));
  if (more.length) items.push({ key: 'h-more', heading: 'More tools' }, ...more.map(toolItem));
  return items;
};

/** This person's saved dashboard setup (null = never customized). Reloaded each time a menu opens. */
const useDashboardPrefs = (user) => {
  const [prefs, setPrefs] = useState(null);
  const refresh = useCallback(() => {
    if (!user?.id) { setPrefs(null); return; }
    loadDashboardPrefs(supabase, user.id).then(setPrefs).catch(() => {});
  }, [user?.id]);
  return [prefs, refresh];
};

/** One row of a show's tool list: a heading, or a link (favorites in green). */
const ToolRow = ({ item, onNavigate, drawer }) => {
  if (item.heading) {
    return (
      <p className={cn('px-3 pb-0.5 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground', drawer && 'pt-3')}>
        {item.heading}
      </p>
    );
  }
  const ItemIcon = item.icon;
  return (
    <Link
      to={item.to}
      onClick={onNavigate}
      className={cn(
        drawer ? 'flex min-h-[40px] items-center rounded-md px-3 py-1.5 text-sm text-foreground hover:bg-accent/50' : 'flex items-center gap-2 px-3 py-1.5 text-sm hover:bg-accent',
        (item.icon || item.favorite) && 'font-medium',
        item.favorite && 'text-green-700 dark:text-green-400',
      )}
    >
      {!drawer && ItemIcon && <ItemIcon className="h-3.5 w-3.5 text-muted-foreground" />}
      {!drawer && item.favorite && <Star className="h-3.5 w-3.5 fill-green-500 text-green-500" />}
      <span className="truncate">{item.title}</span>
      {drawer && item.favorite && <Star className="ml-1.5 h-3.5 w-3.5 fill-green-500 text-green-500" />}
    </Link>
  );
};

/**
 * "Horse Show Manager" in the top bar. Click the label = the normal page.
 * Hover (mouse) or tap the arrow (touch) = list of shows; hover/tap a show = its tools.
 * Every entry is a real link, so right-click / Cmd-click opens a new tab.
 */
const ShowsNavMenu = ({ label, to, isActive }) => {
  const { user } = useAuth();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const [activeShowId, setActiveShowId] = useState(null);
  const [shows, setShows] = useState([]);
  const [loading, setLoading] = useState(false);
  const loadedAt = useRef(0);
  const closeTimer = useRef(null);
  const [dashPrefs, refreshPrefs] = useDashboardPrefs(user);

  const load = useCallback(async () => {
    if (!user) return;
    if (Date.now() - loadedAt.current < REFRESH_AFTER_MS) return;
    setLoading(true);
    const { data, error } = await supabase.rpc('get_my_horse_shows');
    if (error) console.error('get_my_horse_shows error:', error);
    const list = await withoutArchived(supabase, data);
    setShows(
      (list || [])
        .slice()
        .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')))
    );
    loadedAt.current = Date.now();
    setLoading(false);
  }, [user]);

  const openMenu = () => {
    clearTimeout(closeTimer.current);
    setOpen(true);
    load();
    refreshPrefs();
  };
  const closeSoon = () => {
    clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => { setOpen(false); setActiveShowId(null); }, CLOSE_DELAY_MS);
  };
  const closeNow = () => {
    clearTimeout(closeTimer.current);
    setOpen(false);
    setActiveShowId(null);
  };

  useEffect(() => { closeNow(); }, [location.pathname, location.search]);
  useEffect(() => () => clearTimeout(closeTimer.current), []);
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closeNow(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const visibleShows = shows.slice(0, MAX_SHOWS);

  return (
    <div className="relative flex items-center" onMouseEnter={openMenu} onMouseLeave={closeSoon}>
      <Link to={to}>
        <Button
          variant={isActive ? 'secondary' : 'ghost'}
          className="font-medium whitespace-nowrap pl-3 pr-1"
        >
          {label}
        </Button>
      </Link>
      <Button
        variant={isActive ? 'secondary' : 'ghost'}
        size="icon"
        className="h-10 w-7 -ml-1 rounded-l-none"
        aria-label={open ? 'Close shows menu' : 'Open shows menu'}
        aria-expanded={open}
        onClick={() => (open ? closeNow() : openMenu())}
      >
        <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
      </Button>

      {open && (
        <div className="absolute left-0 top-full z-50 pt-1">
          <div className="w-72 rounded-lg border border-border bg-popover text-popover-foreground shadow-lg py-1">
            {loading && shows.length === 0 && (
              <div className="flex items-center gap-2 px-3 py-3 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" /> Loading shows...
              </div>
            )}
            {!loading && shows.length === 0 && (
              <p className="px-3 py-3 text-sm text-muted-foreground">No shows yet.</p>
            )}

            {visibleShows.map((show) => {
              const pd = show.project_data || {};
              const name = `${show.project_name || 'Untitled Show'}${pd.showNumber ? ` #${pd.showNumber}` : ''}`;
              const isActiveShow = activeShowId === show.id;
              return (
                <div
                  key={show.id}
                  className="relative"
                  onMouseEnter={() => setActiveShowId(show.id)}
                >
                  <div className={cn('flex items-center', isActiveShow && 'bg-accent')}>
                    <Link
                      to={`/horse-show-manager/show/${show.id}`}
                      className="min-w-0 flex-1 truncate px-3 py-2 text-sm font-medium"
                      title={name}
                    >
                      {name}
                    </Link>
                    <button
                      type="button"
                      className="flex h-9 w-9 shrink-0 items-center justify-center text-muted-foreground hover:text-foreground"
                      aria-label={`Show tools for ${name}`}
                      aria-expanded={isActiveShow}
                      onClick={() => setActiveShowId(isActiveShow ? null : show.id)}
                    >
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>

                  {isActiveShow && (
                    <div className="absolute left-full top-0 -mt-1 pl-1 z-50">
                      <div className="w-64 max-h-[calc(100vh-8rem)] overflow-y-auto rounded-lg border border-border bg-popover text-popover-foreground shadow-lg py-1">
                        {toolsFor(show, user, dashPrefs).map((item) => (
                          <ToolRow key={item.key} item={item} />
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <div className="mt-1 border-t border-border">
              <Link to={to} className="block px-3 py-2 text-sm text-blue-600 hover:bg-accent">
                {shows.length > MAX_SHOWS ? `View all ${shows.length} shows` : 'All shows'}
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/**
 * Same menu for the phone / tablet drawer: tap the arrow for the shows,
 * tap a show's arrow for its tools. Plain expanding lists (no hover).
 */
export const ShowsDrawerMenu = ({ label, to, isActive, onNavigate }) => {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [openShowId, setOpenShowId] = useState(null);
  const [shows, setShows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [dashPrefs, refreshPrefs] = useDashboardPrefs(user);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (!next || !user) return;
    refreshPrefs();
    setLoading(true);
    const { data, error } = await supabase.rpc('get_my_horse_shows');
    if (error) console.error('get_my_horse_shows error:', error);
    const list = await withoutArchived(supabase, data);
    setShows((list || []).slice().sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))));
    setLoading(false);
  };

  const rowClass = 'flex min-h-[44px] items-center rounded-md text-base font-medium';
  return (
    <div>
      <div className={cn(rowClass, isActive ? 'bg-accent text-accent-foreground' : 'text-foreground hover:bg-accent/50')}>
        <Link to={to} className="flex min-h-[44px] flex-1 items-center px-3 py-2" onClick={onNavigate}>{label}</Link>
        <button
          type="button"
          className="flex h-11 w-11 items-center justify-center"
          aria-label={open ? 'Hide shows' : 'Show my shows'}
          aria-expanded={open}
          onClick={toggle}
        >
          <ChevronDown className={cn('h-4 w-4 transition-transform', open && 'rotate-180')} />
        </button>
      </div>

      {open && (
        <div className="ml-3 border-l border-border pl-2">
          {loading && shows.length === 0 && (
            <div className="flex items-center gap-2 px-3 py-2 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading shows...
            </div>
          )}
          {!loading && shows.length === 0 && <p className="px-3 py-2 text-sm text-muted-foreground">No shows yet.</p>}
          {shows.slice(0, MAX_SHOWS).map((show) => {
            const pd = show.project_data || {};
            const name = `${show.project_name || 'Untitled Show'}${pd.showNumber ? ` #${pd.showNumber}` : ''}`;
            const isOpen = openShowId === show.id;
            return (
              <div key={show.id}>
                <div className="flex min-h-[44px] items-center rounded-md text-sm font-medium hover:bg-accent/50">
                  <Link to={`/horse-show-manager/show/${show.id}`} className="min-w-0 flex-1 truncate px-3 py-2" onClick={onNavigate}>{name}</Link>
                  <button
                    type="button"
                    className="flex h-11 w-11 shrink-0 items-center justify-center"
                    aria-label={`Tools for ${name}`}
                    aria-expanded={isOpen}
                    onClick={() => setOpenShowId(isOpen ? null : show.id)}
                  >
                    <ChevronDown className={cn('h-4 w-4 transition-transform', isOpen && 'rotate-180')} />
                  </button>
                </div>
                {isOpen && (
                  <div className="ml-3 border-l border-border pl-2 pb-1">
                    {toolsFor(show, user, dashPrefs).map((item) => (
                      <ToolRow key={item.key} item={item} onNavigate={onNavigate} drawer />
                    ))}
                  </div>
                )}
              </div>
            );
          })}
          <Link to={to} onClick={onNavigate} className="flex min-h-[44px] items-center px-3 py-2 text-sm text-blue-600">
            {shows.length > MAX_SHOWS ? `View all ${shows.length} shows` : 'All shows'}
          </Link>
        </div>
      )}
    </div>
  );
};

export default ShowsNavMenu;
