import { NavLink, Link, Outlet, useNavigate } from 'react-router-dom';
import {
  Activity,
  Home,
  Target,
  Trophy,
  MessageSquare,
  Shield,
  LogOut,
  User,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const navItemClass = ({ isActive }: { isActive: boolean }) =>
  `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
    isActive
      ? 'bg-volt-500/15 text-volt-400'
      : 'text-slate-300 hover:bg-white/5 hover:text-white'
  }`;

const mobileItemClass = ({ isActive }: { isActive: boolean }) =>
  `flex flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition ${
    isActive ? 'text-volt-400' : 'text-slate-400 hover:text-white'
  }`;

export function AppLayout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <div className="flex min-h-screen flex-col pb-16 md:pb-0">
      {/* Desktop / Top header */}
      <header className="sticky top-0 z-40 border-b border-white/10 bg-navy-950/85 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-volt-400 to-volt-600 text-navy-950 shadow-glow">
              <Activity className="h-5 w-5" aria-hidden="true" />
            </span>
            <span className="text-lg font-extrabold tracking-tight text-white">
              Krik<span className="text-volt-400">buzz</span>{' '}
              <span className="hidden text-xs font-semibold uppercase tracking-widest text-slate-400 sm:inline">
                Live
              </span>
            </span>
          </Link>

          <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
            <NavLink to="/match/demo" className={navItemClass}>
              <Activity className="h-4 w-4" aria-hidden="true" />
              Live Match
            </NavLink>
            <NavLink to="/predictions" className={navItemClass}>
              <Target className="h-4 w-4" aria-hidden="true" />
              Predict
            </NavLink>
            <NavLink to="/leaderboard" className={navItemClass}>
              <Trophy className="h-4 w-4" aria-hidden="true" />
              Leaderboard
            </NavLink>
            <NavLink to="/chat" className={navItemClass}>
              <MessageSquare className="h-4 w-4" aria-hidden="true" />
              Chat
            </NavLink>
            {user?.role === 'admin' && (
              <NavLink to="/admin" className={navItemClass}>
                <Shield className="h-4 w-4" aria-hidden="true" />
                Admin
              </NavLink>
            )}
          </nav>

          <div className="flex items-center gap-2">
            {user ? (
              <>
                <span className="hidden items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs text-slate-200 sm:inline-flex">
                  <User className="h-3.5 w-3.5 text-volt-400" aria-hidden="true" />
                  <span className="max-w-[120px] truncate">{user.name}</span>
                  {user.role === 'admin' && (
                    <span className="rounded bg-volt-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase text-volt-400">
                      Admin
                    </span>
                  )}
                </span>
                <button
                  type="button"
                  onClick={handleLogout}
                  className="btn-secondary px-3 py-1.5 text-xs"
                  aria-label="Log out"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                  <span className="hidden sm:inline">Logout</span>
                </button>
              </>
            ) : (
              <>
                <Link to="/login" className="btn-secondary px-3 py-1.5 text-xs">
                  Log in
                </Link>
                <Link to="/signup" className="btn-primary px-3 py-1.5 text-xs">
                  Sign up
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="hidden border-t border-white/5 py-6 text-center text-xs text-slate-500 md:block">
        Krikbuzz Live · Real-Time Cricket Match Centre · WebSocket Sequence Replay · DB-Grounded AI
      </footer>

      {/* Mobile bottom navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-white/10 bg-navy-950/95 backdrop-blur-md md:hidden"
      >
        <NavLink to="/" end className={mobileItemClass}>
          <Home className="h-5 w-5" aria-hidden="true" />
          Home
        </NavLink>
        <NavLink to="/match/demo" className={mobileItemClass}>
          <Activity className="h-5 w-5" aria-hidden="true" />
          Live
        </NavLink>
        <NavLink to="/predictions" className={mobileItemClass}>
          <Target className="h-5 w-5" aria-hidden="true" />
          Predict
        </NavLink>
        <NavLink to="/leaderboard" className={mobileItemClass}>
          <Trophy className="h-5 w-5" aria-hidden="true" />
          Ranks
        </NavLink>
        <NavLink to="/chat" className={mobileItemClass}>
          <MessageSquare className="h-5 w-5" aria-hidden="true" />
          Chat
        </NavLink>
      </nav>
    </div>
  );
}
