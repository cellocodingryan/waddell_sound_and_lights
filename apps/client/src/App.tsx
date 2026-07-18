import { Outlet } from 'react-router-dom';
import Nav from './components/Nav';
import { CompressionQueue } from './components/CompressionQueue';
import { CompressionJobsProvider } from './CompressionJobsContext';

export default function App() {
  return (
    <CompressionJobsProvider>
      <div className="min-h-screen flex flex-col">
        <Nav />
        <main className="site-main flex-1 print:pt-0" style={{ paddingTop: 'var(--site-nav-height, 4rem)' }}>
          <Outlet />
        </main>
        <CompressionQueue />
      </div>
    </CompressionJobsProvider>
  );
}
