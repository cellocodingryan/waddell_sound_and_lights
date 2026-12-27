import { Link, Outlet } from 'react-router-dom';
import Nav from './components/Nav';
import { CompressionQueue } from './components/CompressionQueue';
import { CompressionJobsProvider } from './CompressionJobsContext';
import AnalyticsTracker from './components/AnalyticsTracker';

export default function App() {
  return (
    <CompressionJobsProvider>
      <AnalyticsTracker />
      <div className="min-h-screen flex flex-col">
        <a
          href="/__analytics/honeypot"
          aria-hidden="true"
          tabIndex={-1}
          rel="nofollow"
          style={{ display: 'none' }}
        >
          analytics
        </a>
        <Nav />
        <main className="site-main flex-1 print:pt-0" style={{ paddingTop: 'var(--site-nav-height, 4rem)' }}>
          <Outlet />
        </main>
        <footer className="no-print border-t border-white/10 bg-neutral-950 px-5 py-6 text-center text-sm text-neutral-600"><Link to="/privacy" className="no-underline transition-colors hover:text-neutral-200 hover:underline focus-visible:text-neutral-100 focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-amber-300">Privacy policy</Link></footer>
        <CompressionQueue />
      </div>
    </CompressionJobsProvider>
  );
}
