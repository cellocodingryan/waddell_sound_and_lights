import ServicesNavigation from "./ServicesNavigation";
import { useEffect, useRef, useState } from 'react';
import { NavLink, Link, type To } from 'react-router-dom';
import { Menu, X, ArrowRight, Mic } from 'lucide-react';
import { motion } from 'framer-motion';
import { useAuth } from '../AuthContext';

type Item = { type: 'route' | 'link'; to: To; label: string; end?: boolean };

export default function Nav() {
  const [open, setOpen] = useState(false);
  const navRef = useRef<HTMLElement | null>(null);
  const { user } = useAuth();

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;

    const updateNavHeight = () => {
      document.documentElement.style.setProperty('--site-nav-height', `${nav.offsetHeight}px`);
    };

    updateNavHeight();
    const resizeObserver = new ResizeObserver(updateNavHeight);
    resizeObserver.observe(nav);
    window.addEventListener('resize', updateNavHeight);

    return () => {
      resizeObserver.disconnect();
      window.removeEventListener('resize', updateNavHeight);
      document.documentElement.style.removeProperty('--site-nav-height');
    };
  }, [open, user]);

  const items: Item[] = [
    { type: 'route', to: '/', label: 'Home', end: true },
    { type: 'route', to: '/pastwork', label: 'Past Work' },
    { type: 'route', to: '/packages', label: 'Packages' },
    { type: 'route', to: '/ballpark-quote', label: 'Ballpark Quote' },
    { type: 'route', to: '/learn', label: 'Learn' },
    { type: 'route', to: '/about', label: 'About' },
    { type: 'route', to: '/contact', label: 'Contact' },
  ];

  const renderLink = (i: Item, cls = '') =>
    i.type === 'route' ? (
      <NavLink
        key={i.label}
        to={i.to}
        end={i.end}
        className={({ isActive }) =>
          `${cls} whitespace-nowrap ${isActive ? 'text-white font-medium underline' : 'text-gray-200 hover:text-white'}`
        }
        onClick={() => setOpen(false)}
      >
        {i.label}
      </NavLink>
    ) : (
      <Link
        key={i.label}
        to={i.to}
        className={`${cls} whitespace-nowrap text-gray-200 hover:text-white`}
        onClick={() => setOpen(false)}
      >
        {i.label}
      </Link>
    );

  return (
    <header ref={navRef} className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-black/65 shadow-[0_1rem_3rem_rgba(0,0,0,0.32)] backdrop-blur-xl supports-[backdrop-filter]:bg-black/65">
      <nav className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 md:px-6">
        <NavLink to="/" end className="flex items-center gap-2 text-white">
          <Mic className="h-6 w-6" aria-hidden />
          <span className="font-semibold tracking-wide">Waddell Sound & Lights</span>
        </NavLink>

        {/* Desktop */}
        <div className="hidden md:flex md:max-w-[70%] md:flex-wrap md:items-center md:justify-end md:gap-x-6 md:gap-y-2 text-sm">
          {items.map(i => renderLink(i))}
          <ServicesNavigation onSelect={() => setOpen(false)}/>
          {user && (
            <>
              <Link
                to="/upcoming-shows"
                className="whitespace-nowrap text-gray-200 hover:text-white"
                onClick={() => setOpen(false)}
              >
                Shows
              </Link>
              <Link
                to="/messages"
                className="whitespace-nowrap text-gray-200 hover:text-white"
                onClick={() => setOpen(false)}
              >
                Messages
              </Link>
              {user.is_master && <Link
                to="/media-marketing"
                className="whitespace-nowrap text-gray-200 hover:text-white"
                onClick={() => setOpen(false)}
              >
                Media & Marketing
              </Link>}
              <Link
                to="/settings"
                className="whitespace-nowrap text-gray-200 hover:text-white"
                onClick={() => setOpen(false)}
              >
                Settings
              </Link>
              <Link to="/expenses" className="whitespace-nowrap text-gray-200 hover:text-white" onClick={() => setOpen(false)}>Expenses</Link>
              <Link
                to="/analytics"
                className="whitespace-nowrap text-gray-200 hover:text-white"
                onClick={() => setOpen(false)}
              >
                Analytics
              </Link>
            </>
          )}
          <Link
            to={{ pathname: '/request-quote', hash: '' }}
            className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white shadow-lg backdrop-blur hover:bg-white/20"
            onClick={() => setOpen(false)}
          >
            Get a quote <ArrowRight className="h-4 w-4" />
          </Link>
          {user && (
            <Link
              to="/logout"
              className="inline-flex items-center rounded-2xl border border-white/15 bg-white/5 px-3 py-2 text-xs text-gray-200 hover:bg-white/10 hover:text-white"
              onClick={() => setOpen(false)}
            >
              Logout
            </Link>
          )}
        </div>

        {/* Mobile toggle */}
        <button
          className="grid place-items-center rounded-xl border border-white/15 bg-white/10 p-2 text-white md:hidden"
          onClick={() => setOpen(v => !v)}
          aria-label="Toggle menu"
          aria-expanded={open}
        >
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </nav>

      {/* Mobile menu */}
      {open && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="mx-auto max-w-7xl px-4 pb-4 md:hidden"
        >
          <div className="grid gap-2 rounded-2xl border border-white/10 bg-black/30 p-4 backdrop-blur">
            {items.map(i => renderLink(i, 'rounded-xl px-3 py-2'))}
            <ServicesNavigation onSelect={() => setOpen(false)}/>
            {user && (
              <>
                <Link
                  to="/upcoming-shows"
                  className="rounded-xl px-3 py-2 text-gray-200 hover:text-white"
                  onClick={() => setOpen(false)}
                >
                  Shows
                </Link>
                <Link
                  to="/messages"
                  className="rounded-xl px-3 py-2 text-gray-200 hover:text-white"
                  onClick={() => setOpen(false)}
                >
                  Messages
                </Link>
                {user.is_master && <Link
                  to="/media-marketing"
                  className="rounded-xl px-3 py-2 text-gray-200 hover:text-white"
                  onClick={() => setOpen(false)}
                >
                  Media & Marketing
                </Link>}
                <Link
                  to="/settings"
                  className="rounded-xl px-3 py-2 text-gray-200 hover:text-white"
                  onClick={() => setOpen(false)}
                >
                  Settings
                </Link>
                <Link to="/expenses" className="rounded-xl px-3 py-2 text-gray-200 hover:text-white" onClick={() => setOpen(false)}>Expenses</Link>
                <Link
                  to="/analytics"
                  className="rounded-xl px-3 py-2 text-gray-200 hover:text-white"
                  onClick={() => setOpen(false)}
                >
                  Analytics
                </Link>
              </>
            )}
            <Link
              to={{ pathname: '/request-quote', hash: '#contact' }}
              className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-center font-medium text-white"
              onClick={() => setOpen(false)}
            >
              Get a quote
            </Link>
            {user && (
              <Link
                to="/logout"
                className="rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-center text-sm text-gray-200 hover:bg-white/10 hover:text-white"
                onClick={() => setOpen(false)}
              >
                Logout
              </Link>
            )}
          </div>
        </motion.div>
      )}
    </header>
  );
}
