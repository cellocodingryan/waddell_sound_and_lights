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
      { path: 'Packages', element: <Packages /> }, // /packages
      { path: 'About', element: <About /> }, // /about
      { path: 'RequestQuote', element: <RequestQuote /> }, // RequestQuote
      { path: 'Contact', element: <Contact /> }, // /Contact
      { path: 'Login', element: <LoginPage /> }, // /Login
      { path: 'Register', element: <RegisterPage /> }, // /Register
      { path: 'Logout', element: <LogoutPage /> },
      { path: 'Messages', element: <Messages /> },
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
