import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router";
import { useAuth } from "../auth/AuthContext.jsx";
import { Spinner } from "./ui.jsx";

const navClass = ({ isActive }) =>
  `rounded-lg px-3 py-2 text-sm font-medium ${isActive ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:text-slate-900"}`;

export function Layout() {
  const { user, ready, logout } = useAuth();
  const isOrganizer = user && (user.role === "organizer" || user.role === "admin");

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-2 px-4 py-3">
          <Link to="/" className="mr-4 text-lg font-bold text-slate-900">
            🎟️ Flash<span className="text-brand-600">Sale</span>
          </Link>
          <nav className="flex flex-1 flex-wrap items-center gap-1">
            <NavLink to="/" end className={navClass}>Events</NavLink>
            {user && <NavLink to="/bookings" className={navClass}>My bookings</NavLink>}
            {isOrganizer && <NavLink to="/organizer" className={navClass}>Organizer</NavLink>}
          </nav>
          {ready &&
            (user ? (
              <div className="flex items-center gap-3 text-sm">
                <span className="hidden text-slate-500 sm:inline">
                  {user.name} · <span className="capitalize">{user.role}</span>
                </span>
                <button onClick={logout} className="font-medium text-slate-600 hover:text-slate-900">Log out</button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <NavLink to="/login" className={navClass}>Log in</NavLink>
                <Link to="/register" className="rounded-lg bg-brand-600 px-3 py-2 text-sm font-semibold text-white hover:bg-brand-700">
                  Sign up
                </Link>
              </div>
            ))}
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}

// Route guard. The real checks are on the server; this only avoids showing pages that would fail.
export function RequireAuth({ roles, children }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Spinner />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}
