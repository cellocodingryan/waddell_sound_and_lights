import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import './index.css';
import App from './App.tsx';
import Home from './pages/Home';
import PastWork from './pages/Pastwork';
import Packages from './pages/Packages.tsx'
import About from './pages/About.tsx';
import RequestQuote from './pages/RequestQuote.tsx';
import Contact from './pages/Contact.tsx';
// Define routes
const router = createBrowserRouter([
  {
    path: '/',
    element: <App />, // layout that includes <Outlet />
    children: [
      { index: true, element: <Home /> },        // /
      { path: 'pastwork', element: <PastWork /> }, // /pastwork
      { path: 'Packages', element: <Packages /> }, // /packages
      { path: 'About', element: <About /> }, // /about
      { path: 'RequestQuote', element: <RequestQuote /> }, // /about
      { path: 'Contact', element: <Contact /> } // /about


    ],
  },
]);

// Mount router
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>
);
