import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext.jsx";
import { Skeleton } from "./ui.jsx";

export function Logo({ className = "" }) {
  return (
    <Link to="/" className={`flex items-center gap-2 ${className}`} aria-label="FlashSale home">
      <span className="grid size-8 place-items-center rounded-[10px] bg-brand shadow-lg shadow-hot-500/30">
        <svg viewBox="0 0 24 24" className="size-4.5 fill-white"><path d="M13.5 2 5 14h5.5L9 22l9.5-13H13z" /></svg>
      </span>
      <span className="font-display text-lg font-bold text-white">Flash<span className="text-gradient">Sale</span></span>
    </Link>
  );
}

const navClass = ({ isActive }) =>
  `rounded-lg px-3 py-2 text-sm font-medium transition ${isActive ? "text-white" : "text-zinc-400 hover:text-white"}`;

function UserMenu({ user, logout }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  useEffect(() => {
    const close = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);
  const isOrganizer = user.role === "organizer" || user.role === "admin";
  return (
    <div className="relative" ref={ref}>
      <button
        onClick={() => setOpen(!open)}
        className="flex items-center gap-2 rounded-full bg-white/[0.06] py-1 pr-3 pl-1 ring-1 ring-white/10 hover:bg-white/[0.1]"
        aria-label="Account menu"
      >
        <span className="grid size-7 place-items-center rounded-full bg-brand text-xs font-bold text-white">{user.name.slice(0, 1).toUpperCase()}</span>
        <span className="hidden text-sm font-medium text-white sm:inline">{user.name.split(" ")[0]}</span>
      </button>
      {open && (
        <div className="absolute right-0 mt-2 w-56 overflow-hidden rounded-2xl border border-white/10 bg-ink-850 shadow-2xl animate-rise">
          <div className="border-b border-white/10 px-4 py-3">
            <p className="text-sm font-semibold text-white">{user.name}</p>
            <p className="truncate text-xs text-zinc-400">{user.email}</p>
          </div>
          <Link to="/tickets" className="block px-4 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.05]">🎟️ My tickets</Link>
          {isOrganizer && <Link to="/organizer" className="block px-4 py-2.5 text-sm text-zinc-300 hover:bg-white/[0.05]">📊 Organizer dashboard</Link>}
          <button onClick={logout} className="block w-full border-t border-white/10 px-4 py-2.5 text-left text-sm text-zinc-300 hover:bg-white/[0.05]">Log out</button>
        </div>
      )}
    </div>
  );
}

export function Layout() {
  const { user, ready, logout } = useAuth();
  const navigate = useNavigate();
  const isOrganizer = user && (user.role === "organizer" || user.role === "admin");

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-30 border-b border-white/[0.06] bg-ink-950/75 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
          <Logo />
          <nav className="hidden items-center gap-1 md:flex">
            <NavLink to="/" end className={navClass}>Discover</NavLink>
            {user && <NavLink to="/tickets" className={navClass}>My tickets</NavLink>}
            {isOrganizer && <NavLink to="/organizer" className={navClass}>Organizer</NavLink>}
          </nav>
          <div className="ml-auto flex items-center gap-2">
            {!ready ? (
              <Skeleton className="h-9 w-24 rounded-full" />
            ) : user ? (
              <UserMenu user={user} logout={async () => { await logout(); navigate("/"); }} />
            ) : (
              <>
                <Link to="/login" className="rounded-lg px-3 py-2 text-sm font-medium text-zinc-300 hover:text-white">Log in</Link>
                <Link to="/register" className="rounded-xl bg-white px-4 py-2 text-sm font-semibold text-ink-950 hover:bg-zinc-200">Sign up</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="mt-20 border-t border-white/[0.06]">
        <div className="mx-auto grid max-w-6xl gap-8 px-4 py-10 text-sm text-zinc-400 sm:grid-cols-3">
          <div>
            <Logo />
            <p className="mt-3 max-w-xs">Tickets for the nights you'll talk about. Fair queues, instant e-tickets, no double charges.</p>
          </div>
          <div className="space-y-2">
            <p className="font-semibold text-white">How it works</p>
            <p>Pick your tickets and tap Book now. We keep them for you for 5 minutes while you pay.</p>
          </div>
          <div className="space-y-2">
            <p className="font-semibold text-white">Demo project</p>
            <p>Payments are simulated. Test card <span className="font-mono text-zinc-300">4242 4242 4242 4242</span> succeeds, <span className="font-mono text-zinc-300">4000 0000 0000 0002</span> is declined.</p>
          </div>
        </div>
      </footer>
    </div>
  );
}

// Route guard. The real checks are on the server; this only avoids showing pages that would fail.
export function RequireAuth({ roles, children }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <div className="mx-auto max-w-6xl px-4 py-10"><Skeleton className="h-64" /></div>;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}
