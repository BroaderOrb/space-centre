import { useEffect, useState, type MouseEvent } from 'react';

import { About } from './About';
import { TimelineWindow } from './TimelineWindow';

function pathOf(url: string): string {
  return new URL(url, window.location.origin).pathname;
}

export function App() {
  const [path, setPath] = useState(() => window.location.pathname);

  useEffect(() => {
    const onPop = (): void => setPath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const go = (event: MouseEvent<HTMLAnchorElement>): void => {
    const href = event.currentTarget.getAttribute('href');
    if (!href || href.startsWith('http') || event.metaKey || event.ctrlKey) {
      return;
    }
    event.preventDefault();
    const next = pathOf(href);
    if (next === window.location.pathname) return;
    window.history.pushState({}, '', next);
    setPath(next);
  };

  const about = path === '/about';

  return (
    <div className="shell">
      <header className="header">
        <a className="brand" href="/" onClick={go}>
          Space Centre
        </a>
        <nav className="nav" aria-label="Site">
          <a href="/about" aria-current={about ? 'page' : undefined} onClick={go}>
            About
          </a>
          <a href="/docs">API docs</a>
        </nav>
      </header>
      {about ? <About /> : <TimelineWindow />}
    </div>
  );
}
