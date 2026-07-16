import { Outlet } from 'react-router-dom';
import Nav from './components/Nav';
import { CompressionJobsProvider } from './CompressionJobsContext';

export default function App() {
  return (
    <CompressionJobsProvider>
      <div className="min-h-screen flex flex-col">
        <Nav />
        <main>
          <Outlet />
        </main>
      </div>
    </CompressionJobsProvider>
  );
}
