import type { Metadata } from 'next';
import { Providers } from '@/components/providers';
import './globals.css';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Tekzow Workforce — Enterprise Time & Activity Platform',
  description:
    'Tekzow Virtual Employee Time & Activity Tracking System (SRS V1.0) Administrator Portal',
};

const GOOGLE_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400..700&family=Playfair+Display:wght@600;700;800&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Silkscreen:wght@400;700&family=Space+Grotesk:wght@500;600;700&display=swap';

function isLoopbackOrInternalHost(urlOrHost: string): boolean {
  const withoutProto = urlOrHost.replace(/^https?:\/\//i, '');
  const host = withoutProto.split('/')[0] ?? '';
  const hostname = host.startsWith('[')
    ? host.slice(1, host.indexOf(']'))
    : (host.split(':')[0] ?? '');
  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '0.0.0.0' ||
    hostname === '::1'
  ) {
    return true;
  }
  // Private/internal service hostnames without a TLD dot (e.g. "tekzow-api:10000")
  if (host.includes(':') && !hostname.includes('.')) {
    return true;
  }
  return false;
}

function resolveRuntimeWsOrigin(): string | null {
  const explicitWs = process.env.NEXT_PUBLIC_WS_URL?.trim().replace(/\/+$/, '') ?? '';
  if (explicitWs) {
    if (explicitWs.startsWith('http://') || explicitWs.startsWith('https://')) {
      return explicitWs;
    }
    const isLocal = isLoopbackOrInternalHost(explicitWs);
    return `${isLocal ? 'http' : 'https'}://${explicitWs}`;
  }

  const apiInternal = process.env.API_INTERNAL_URL?.trim().replace(/\/+$/, '') ?? '';
  // Never leak loopback or internal private hostnames (e.g. http://127.0.0.1:4000 in
  // single-service mode) to browsers — let client fall back to window.location.origin.
  if (!apiInternal || isLoopbackOrInternalHost(apiInternal)) {
    return null;
  }
  if (apiInternal.startsWith('http://') || apiInternal.startsWith('https://')) {
    return apiInternal;
  }
  return `https://${apiInternal}`;
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const runtimeWsUrl = resolveRuntimeWsOrigin();
  const runtimeScript = runtimeWsUrl
    ? `window.__TEKZOW_WS_URL__=${JSON.stringify(runtimeWsUrl)};`
    : '';

  return (
    <html lang="en" className="theme-light" suppressHydrationWarning>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link id="tekzow-gfonts" rel="stylesheet" href={GOOGLE_FONTS_HREF} media="print" />
        <script
          dangerouslySetInnerHTML={{
            __html: `var l=document.getElementById('tekzow-gfonts');if(l){l.onload=function(){l.media='all'};if(l.sheet)l.media='all';}`,
          }}
        />
        <noscript>
          <link rel="stylesheet" href={GOOGLE_FONTS_HREF} />
        </noscript>
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem('tekzow-theme-mode')==='dark'){document.documentElement.classList.remove('theme-light');}}catch(e){}`,
          }}
        />
        {runtimeScript ? (
          <script dangerouslySetInnerHTML={{ __html: runtimeScript }} />
        ) : null}
      </head>
      <body className="min-h-screen bg-[var(--bg-canvas)] font-sans text-[var(--text-primary)] antialiased">
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
