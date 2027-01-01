import { StrictMode, Suspense, lazy, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { Navigate, createBrowserRouter, RouterProvider } from 'react-router-dom';
import './index.css';
import App from './App.tsx';
import Home from './pages/Home';
import { AuthProvider, useAuth } from './AuthContext.tsx';
import RouteErrorBoundary from './components/RouteErrorBoundary.tsx';

const Privacy = lazy(() => import('./pages/Privacy'));
const PastWork = lazy(() => import('./pages/Pastwork'));
const EventPages = lazy(() => import('./pages/EventPages.tsx'));
const EventPage = lazy(() => import('./pages/EventPage.tsx'));
const Packages = lazy(() => import('./pages/Packages.tsx'));
const About = lazy(() => import('./pages/About.tsx'));
const RequestQuote = lazy(() => import('./pages/RequestQuote.tsx'));
const BallparkQuote = lazy(() => import('./pages/BallparkQuote.tsx'));
const Contact = lazy(() => import('./pages/Contact.tsx'));
const EventTypePage = lazy(() => import('./pages/EventTypePage'));
const ServicePage = lazy(() => import('./pages/ServicePage.tsx'));
const LearnMore = lazy(() => import('./pages/LearnMore.tsx'));
const LoginPage = lazy(() => import('./pages/login.tsx'));
const RegisterPage = lazy(() => import('./pages/register.tsx'));
const NotFound = lazy(() => import('./pages/404.tsx'));
const LogoutPage = lazy(() => import('./pages/Logout.tsx'));
const Messages = lazy(() => import('./pages/Messages.tsx'));
const Shows = lazy(() => import('./pages/Shows.tsx'));
const ShowDetail = lazy(() => import('./pages/ShowDetail.tsx'));
const ShowDocument = lazy(() => import('./pages/ShowDocument.tsx'));
const SignContract = lazy(() => import('./pages/SignContract.tsx'));
const ShowImport = lazy(() => import('./pages/ShowImport.tsx'));
const AutoMatchMedia = lazy(() => import('./pages/AutoMatchMedia.tsx'));
const EmailCampaigns = lazy(() => import("./pages/EmailCampaigns"));
const Unsubscribe = lazy(() => import("./pages/Unsubscribe"));
const Prospects = lazy(() => import("./pages/Prospects"));
const MediaMarketing = lazy(() => import('./pages/MediaMarketing.tsx'));
const MediaMarketingShow = lazy(() => import('./pages/MediaMarketingShow.tsx'));
const AddQuote = lazy(() => import('./pages/AddQuote.tsx'));
const Settings = lazy(() => import('./pages/Settings.tsx'));
const Expenses = lazy(() => import('./pages/Expenses.tsx'));
const Analytics = lazy(() => import('./pages/Analytics.tsx'));

function withSuspense(element: ReactNode) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[50vh] items-center justify-center px-4 text-sm text-white/60">
          Loading...
        </div>
      }
    >
      {element}
    </Suspense>
  );
}

function MasterOnly({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) return <p>Loading...</p>;
  if (!user?.is_master) return <main className="p-6"><h1>Administrator access required</h1><p>Only the business owner can manage shows and marketing.</p></main>;
  return children;
}

// Define routes
const router = createBrowserRouter([
  { path: '/sign-contract/:token', element: withSuspense(<SignContract />), errorElement: <RouteErrorBoundary /> },
  {
    path: '/',
    element: <App />, // layout that includes <Outlet />
    errorElement: <RouteErrorBoundary />,
    children: [
      { index: true, element: <Home /> },        // /
      { path: 'pastwork', element: withSuspense(<PastWork />) }, // /pastwork
      { path: 'events', element: withSuspense(<EventPages />) },
      { path: 'events/:slug', element: withSuspense(<EventPage />) },
      { path: 'packages', element: withSuspense(<Packages />) },
      { path: 'about', element: withSuspense(<About />) },
      { path: 'request-quote', element: withSuspense(<RequestQuote />) },
      { path: 'ballpark-quote', element: withSuspense(<BallparkQuote />) },
      { path: 'event-types/:slug', element: withSuspense(<EventTypePage />) },
      { path: 'services/:slug', element: withSuspense(<ServicePage />) },
      { path: 'learn', element: withSuspense(<LearnMore />) },
      { path: 'learn/:slug', element: withSuspense(<LearnMore />) },
      { path: 'privacy', element: withSuspense(<Privacy />) },
      { path: 'contact', element: withSuspense(<Contact />) },
      { path: 'login', element: withSuspense(<LoginPage />) },
      { path: 'register', element: withSuspense(<RegisterPage />) },
      { path: 'logout', element: withSuspense(<LogoutPage />) },
      { path: 'messages', element: withSuspense(<Messages />) },
      { path: 'quotes', element: withSuspense(<Shows view="quotes" />) },
      { path: 'upcoming-shows', element: withSuspense(<Shows view="upcoming" />) },
      { path: 'past-shows', element: withSuspense(<Shows view="past" />) },
      { path: 'cancelled-shows', element: withSuspense(<Shows view="cancelled" />) },
      { path: 'deleted-shows', element: withSuspense(<Shows view="deleted" />) },
      { path: 'shows/import', element: withSuspense(<MasterOnly><ShowImport /></MasterOnly>) },
      { path: 'unsubscribe/:token', element: withSuspense(<Unsubscribe />) },
      { path: 'media-marketing/campaigns', element: withSuspense(<MasterOnly><EmailCampaigns /></MasterOnly>) },
      { path: 'media-marketing/contacts', element: withSuspense(<MasterOnly><Prospects /></MasterOnly>) },
      { path: 'media-marketing', element: withSuspense(<MasterOnly><MediaMarketing /></MasterOnly>) },
      { path: 'media-marketing/shows/:id', element: withSuspense(<MasterOnly><MediaMarketingShow /></MasterOnly>) },
      { path: 'media-marketing/auto-match', element: withSuspense(<MasterOnly><AutoMatchMedia /></MasterOnly>) },
      { path: 'shows/media/auto-match', element: <Navigate to="/media-marketing/auto-match" replace /> },
      { path: 'shows/new', element: withSuspense(<MasterOnly><AddQuote /></MasterOnly>) },
      { path: 'shows/:id', element: withSuspense(<ShowDetail />) },
      { path: 'shows/:id/document', element: withSuspense(<ShowDocument />) },
      { path: 'settings', element: withSuspense(<Settings />) },
      { path: 'expenses', element: withSuspense(<Expenses />) },
      { path: 'analytics', element: withSuspense(<Analytics />) },
      { path: 'Packages', element: <Navigate to="/packages" replace /> },
      { path: 'About', element: <Navigate to="/about" replace /> },
      { path: 'RequestQuote', element: <Navigate to="/request-quote" replace /> },
      { path: 'Learn', element: <Navigate to="/learn" replace /> },
      { path: 'Contact', element: <Navigate to="/contact" replace /> },
      { path: 'Login', element: <Navigate to="/login" replace /> },
      { path: 'Register', element: <Navigate to="/register" replace /> },
      { path: 'Logout', element: <Navigate to="/logout" replace /> },
      { path: 'Messages', element: <Navigate to="/messages" replace /> },
      { path: 'Quotes', element: <Navigate to="/quotes" replace /> },
      { path: 'UpcomingShows', element: <Navigate to="/upcoming-shows" replace /> },
      { path: 'PastShows', element: <Navigate to="/past-shows" replace /> },
      { path: 'CancelledShows', element: <Navigate to="/cancelled-shows" replace /> },
      { path: 'DeletedShows', element: <Navigate to="/deleted-shows" replace /> },
      { path: 'ImportShows', element: <Navigate to="/shows/import" replace /> },
      { path: 'MediaMarketing', element: <Navigate to="/media-marketing" replace /> },
      { path: 'AutoMatchMedia', element: <Navigate to="/media-marketing/auto-match" replace /> },
      { path: 'AddQuote', element: <Navigate to="/shows/new" replace /> },
      { path: 'Settings', element: <Navigate to="/settings" replace /> },
      { path: 'Analytics', element: <Navigate to="/analytics" replace /> },
      { path: 'quote', element: <Navigate to="/request-quote" replace /> },
      { path: '*', element: withSuspense(<NotFound />) },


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
