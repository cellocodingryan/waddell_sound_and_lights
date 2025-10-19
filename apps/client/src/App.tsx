import { Outlet } from 'react-router-dom';
import Nav from './components/Nav';

export default function App() {
  return (
    <div className="min-h-screen flex flex-col">
      <Nav />
      <main>
        <Outlet />
      </main>
    </div>
  );
}
