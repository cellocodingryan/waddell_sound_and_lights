import { useState } from 'react';
import { NavLink, Link } from 'react-router-dom';
import { Menu, X, ArrowRight, Mic } from 'lucide-react';
import { motion } from 'framer-motion';

export default function Nav() {
  const [open, setOpen] = useState(false);

  const items = [
    { type: 'route', to: '/', label: 'Home', end: true },
    { type: 'route', to: '/pastwork', label: 'Past Work' },
    { type: 'route', to: '/packages', label: 'Packages' },
    { type: 'route', to: '/about', label: 'About' },
    { type: 'hash', to: { pathname: '/', hash: '#about' }, label: 'About' },
    { type: 'hash', to: { pathname: '/', hash: '#contact' }, label: 'Contact' },
  ];

  const renderLink = (i: any, cls = '') =>
    i.type === 'route' ? (
      <NavLink
        key={i.label}
        to={i.to}
        end={i.end}
        className={({ isActive }) =>
          `${cls} ${isActive ? 'text-white font-medium underline' : 'text-gray-200 hover:text-white'}`
        }
        onClick={() => setOpen(false)}
      >
        {i.label}
      </NavLink>
    ) : (
      <Link
        key={i.label}
        to={i.to}
        className={`${cls} text-gray-200 hover:text-white`}
        onClick={() => setOpen(false)}
      >
        {i.label}
      </Link>
    );

  return (
    <header className="fixed inset-x-0 top-0 z-50 border-b border-white/10 bg-black/30 backdrop-blur supports-[backdrop-filter]:bg-black/30">
      <nav className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 md:px-6">
        <NavLink to="/" end className="flex items-center gap-2 text-white">
          <Mic className="h-6 w-6" aria-hidden />
          <span className="font-semibold tracking-wide">Waddell Sound & Lights</span>
        </NavLink>

        <div className="hidden items-center gap-8 text-sm md:flex">
          {items.slice(0, 4).map(i => renderLink(i))}
          <Link
            to={{ pathname: '/RequestQuote', hash: '' }}
            className="inline-flex items-center gap-2 rounded-2xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-medium text-white shadow-lg backdrop-blur hover:bg-white/20"
            onClick={() => setOpen(false)}
          >
            Get a quote <ArrowRight className="h-4 w-4" />
          </Link>
        </div>

        <button
          className="grid place-items-center rounded-xl border border-white/15 bg-white/10 p-2 text-white md:hidden"
          onClick={() => setOpen(v => !v)}
          aria-label="Toggle menu"
        >
          {open ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </nav>

      {open && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -10 }}
          className="mx-auto max-w-7xl px-4 pb-4 md:hidden"
        >
          <div className="grid gap-2 rounded-2xl border border-white/10 bg-black/30 p-4 backdrop-blur">
            {items.map(i => renderLink(i, 'rounded-xl px-3 py-2'))}
            <Link
              to={{ pathname: '/RequestQuote', hash: '#contact' }}
              className="rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-center font-medium text-white"
              onClick={() => setOpen(false)}
            >
              Get a quote
            </Link>
          </div>
        </motion.div>
      )}
    </header>
  );
}
