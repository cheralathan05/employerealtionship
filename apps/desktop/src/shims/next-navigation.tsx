import React, { createContext, useContext, useEffect, useMemo, useState } from 'react';

interface NavigationContextValue {
  pathname: string;
  search: string;
  push: (href: string) => void;
  replace: (href: string) => void;
  back: () => void;
  refresh: () => void;
}

const NavigationContext = createContext<NavigationContextValue | null>(null);

function normalizeRoute(href: string): { pathname: string; search: string } {
  const trimmed = (href || '/').trim();
  const qIdx = trimmed.indexOf('?');
  if (qIdx >= 0) {
    return {
      pathname: trimmed.slice(0, qIdx) || '/',
      search: trimmed.slice(qIdx),
    };
  }
  return { pathname: trimmed || '/', search: '' };
}

export function DesktopNavigationProvider({
  initialPath = '/login',
  children,
}: {
  initialPath?: string;
  children: React.ReactNode;
}) {
  const [loc, setLoc] = useState<{ pathname: string; search: string }>(() => {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname;
      if (p && p !== '/' && p !== '/index.html') {
        return { pathname: p, search: window.location.search };
      }
    }
    return normalizeRoute(initialPath);
  });

  useEffect(() => {
    const onPopState = () => {
      if (typeof window === 'undefined') return;
      const p = window.location.pathname;
      setLoc({
        pathname: p === '/index.html' ? '/login' : p || '/login',
        search: window.location.search,
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const value = useMemo<NavigationContextValue>(
    () => ({
      pathname: loc.pathname,
      search: loc.search,
      push: (href: string) => {
        const next = normalizeRoute(href);
        if (typeof window !== 'undefined') {
          try {
            window.history.pushState({}, '', `${next.pathname}${next.search}`);
          } catch {
            // ignore history errors
          }
        }
        setLoc(next);
      },
      replace: (href: string) => {
        const next = normalizeRoute(href);
        if (typeof window !== 'undefined') {
          try {
            window.history.replaceState({}, '', `${next.pathname}${next.search}`);
          } catch {
            // ignore history errors
          }
        }
        setLoc(next);
      },
      back: () => {
        if (typeof window !== 'undefined') {
          window.history.back();
        }
      },
      refresh: () => {
        setLoc((prev) => ({ ...prev }));
      },
    }),
    [loc.pathname, loc.search],
  );

  return <NavigationContext.Provider value={value}>{children}</NavigationContext.Provider>;
}

export function useRouter() {
  const ctx = useContext(NavigationContext);
  if (!ctx) {
    return {
      push: (href: string) => {
        if (typeof window !== 'undefined') window.history.pushState({}, '', href);
      },
      replace: (href: string) => {
        if (typeof window !== 'undefined') window.history.replaceState({}, '', href);
      },
      back: () => {
        if (typeof window !== 'undefined') window.history.back();
      },
      refresh: () => {},
      prefetch: (_href: string) => {},
    };
  }
  return {
    push: ctx.push,
    replace: ctx.replace,
    back: ctx.back,
    refresh: ctx.refresh,
    prefetch: (_href: string) => {},
  };
}

export function usePathname(): string {
  const ctx = useContext(NavigationContext);
  if (ctx) return ctx.pathname;
  if (typeof window !== 'undefined') {
    const p = window.location.pathname;
    return p === '/index.html' ? '/login' : p || '/login';
  }
  return '/login';
}

export function useSearchParams(): URLSearchParams {
  const ctx = useContext(NavigationContext);
  const search = ctx ? ctx.search : typeof window !== 'undefined' ? window.location.search : '';
  return useMemo(() => new URLSearchParams(search), [search]);
}

export function useParams<T extends Record<string, string> = Record<string, string>>(): T {
  const pathname = usePathname();
  return useMemo(() => {
    const clean = pathname.replace(/\/+$/, '');
    const empMatch = clean.match(/^\/(?:admin\/)?employees\/([^/]+)$/);
    if (empMatch) return { id: empMatch[1] } as unknown as T;
    const sessMatch = clean.match(/^\/employee\/sessions\/([^/]+)$/);
    if (sessMatch) return { id: sessMatch[1] } as unknown as T;
    return {} as T;
  }, [pathname]);
}
