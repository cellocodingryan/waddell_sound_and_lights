import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Navigate, createBrowserRouter, RouterProvider } from 'react-router-dom';
import './index.css';
import App from './App.tsx';
import Home from './pages/Home';
import PastWork from './pages/Pastwork';
import Packages from './pages/Packages.tsx'
import About from './pages/About.tsx';
import RequestQuote from './pages/RequestQuote.tsx';
import Contact from './pages/Contact.tsx';
import ServicePage from './pages/ServicePage.tsx';
import LoginPage from './pages/login.tsx';
import RegisterPage from './pages/register.tsx';
import NotFound from './pages/404.tsx';
import { AuthProvider } from './AuthContext.tsx';
import LogoutPage from './pages/Logout.tsx';
import Messages from './pages/Messages.tsx';
// Define routes
const router = createBrowserRouter([
  {
    path: '/',
    element: <App />, // layout that includes <Outlet />
    children: [
      { index: true, element: <Home /> },        // /
      { path: 'pastwork', element: <PastWork /> }, // /pastwork
      { path: 'packages', element: <Packages /> },
      { path: 'about', element: <About /> },
      { path: 'request-quote', element: <RequestQuote /> },
      { path: 'services/:slug', element: <ServicePage /> },
      { path: 'contact', element: <Contact /> },
      { path: 'login', element: <LoginPage /> },
      { path: 'register', element: <RegisterPage /> },
      { path: 'logout', element: <LogoutPage /> },
      { path: 'messages', element: <Messages /> },
      { path: 'Packages', element: <Navigate to="/packages" replace /> },
      { path: 'About', element: <Navigate to="/about" replace /> },
      { path: 'RequestQuote', element: <Navigate to="/request-quote" replace /> },
      { path: 'Contact', element: <Navigate to="/contact" replace /> },
      { path: 'Login', element: <Navigate to="/login" replace /> },
      { path: 'Register', element: <Navigate to="/register" replace /> },
      { path: 'Logout', element: <Navigate to="/logout" replace /> },
      { path: 'Messages', element: <Navigate to="/messages" replace /> },
      { path: 'quote', element: <Navigate to="/request-quote" replace /> },
      { path: '*', element: <NotFound /> },


    ],
  },
]);

// Mount router
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  </StrictMode>
);
