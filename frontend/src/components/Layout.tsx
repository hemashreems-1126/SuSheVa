import React, { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, FolderOpen, Bell, FileSpreadsheet, ShieldCheck, BarChart3, SlidersHorizontal,
  Search, LogOut, Sparkles, Menu, X,
} from 'lucide-react';
import { apiClient, isOffline, isWaking, subscribeOffline, subscribeWaking } from '../api/client';
import { DemoSession } from '../auth/demoAuth';

interface LayoutProps {
  session: DemoSession;
  onLogout: () => void;
}

type AutomationStatus = {
  worker: { enabled: boolean; running: boolean; queue: number; investigated: number; current: string[] };
  llm: { enabled: boolean; provider: string; model: string | null; paused?: boolean };
  ai_share: { ai_pct: number | null };
};

const NAV = [
  { to: '/', label: 'Overview', icon: LayoutDashboard, end: true },
  { to: '/cases', label: 'Cases', icon: FolderOpen, countKey: 'review' as const },
  { to: '/alerts', label: 'Alerts', icon: Bell },
  { to: '/reports', label: 'Reports & FIU', icon: FileSpreadsheet },
  { to: '/audit', label: 'Audit Trail', icon: ShieldCheck },
  { to: '/evaluation', label: 'Evaluation', icon: BarChart3 },
];

export const Layout: React.FC<LayoutProps> = ({ session, onLogout }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [offline, setOffline] = useState(isOffline());
  const [waking, setWaking] = useState(isWaking());
  const [connected, setConnected] = useState(false);
  const [auto, setAuto] = useState<AutomationStatus | null>(null);
  const [toReview, setToReview] = useState<number | null>(null);
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const u1 = subscribeWaking(setWaking);
    const u2 = subscribeOffline(setOffline);
    apiClient.getHealth().then(() => setConnected(true)).catch(() => setConnected(false));
    return () => { u1(); u2(); };
  }, []);

  useEffect(() => {
    let alive = true;
    const load = () => {
      apiClient.getAutomationStatus().then((s) => alive && setAuto(s)).catch(() => undefined);
      apiClient.getCaseCounts()
        .then((c) => alive && setToReview(c.pending_review))
        .catch(() => undefined);
    };
    load();
    const t = window.setInterval(load, 15000);
    return () => { alive = false; window.clearInterval(t); };
  }, [location.pathname]);

  useEffect(() => { setMenuOpen(false); }, [location.pathname]);

  const submitSearch = (e: React.FormEvent) => {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `/search?q=${encodeURIComponent(q)}` : '/search');
  };

  const aiLabel = offline
    ? 'Offline snapshot'
    : !auto
      ? 'Connecting…'
      : auto.llm.enabled
        ? auto.llm.paused ? 'AI paused (rate limit)' : `AI live · ${auto.llm.provider === 'groq' ? 'Groq' : 'Custom model'}`
        : 'AI fallback mode';

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 pt-5 pb-6">
        <div className="h-10 w-10 rounded-xl bg-white/10 ring-1 ring-white/20 grid place-items-center font-bold text-white">SB</div>
        <div className="leading-tight">
          <p className="text-white font-semibold">SentinelGraph</p>
          <p className="text-xs text-navy-100/80">Susheva Bank · AML</p>
        </div>
      </div>
      <nav className="flex-1 space-y-1 px-3" aria-label="Main">
        {NAV.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                isActive ? 'bg-white text-navy-900' : 'text-navy-100 hover:bg-white/10 hover:text-white'
              }`
            }
          >
            <item.icon className="h-[18px] w-[18px]" aria-hidden />
            <span className="flex-1">{item.label}</span>
            {item.countKey === 'review' && toReview !== null && toReview > 0 && (
              <span className="rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-navy-900">{toReview}</span>
            )}
          </NavLink>
        ))}
      </nav>
      <div className="space-y-3 px-3 pb-4">
        <NavLink
          to="/demo"
          className={({ isActive }) =>
            `flex items-center gap-3 rounded-lg px-3 py-2 text-sm ${isActive ? 'bg-white text-navy-900' : 'text-navy-100/80 hover:bg-white/10 hover:text-white'}`
          }
        >
          <SlidersHorizontal className="h-4 w-4" aria-hidden /> Demo controls
        </NavLink>
        <div className="rounded-xl bg-white/5 p-3 ring-1 ring-white/10">
          <p className="truncate text-sm font-semibold text-white">{session.analystName}</p>
          <p className="truncate text-xs text-navy-100/80">{session.role} · {session.employeeId}</p>
          <button onClick={onLogout} className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold text-navy-100 hover:text-white">
            <LogOut className="h-3.5 w-3.5" aria-hidden /> Sign out
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-canvas md:flex">
      <aside className="hidden md:block w-64 shrink-0 bg-navy-900 sticky top-0 h-screen">{sidebar}</aside>

      {menuOpen && (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-navy-950/50" onClick={() => setMenuOpen(false)} />
          <aside className="absolute left-0 top-0 h-full w-72 bg-navy-900">{sidebar}</aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
          <div className="flex items-center gap-3 px-4 py-3 md:px-8">
            <button className="md:hidden btn-secondary !px-2.5" onClick={() => setMenuOpen(true)} aria-label="Open menu">
              <Menu className="h-5 w-5" />
            </button>
            <form onSubmit={submitSearch} className="relative flex-1 max-w-xl" role="search">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search accounts, customers or transactions"
                aria-label="Search accounts, customers or transactions"
                className="w-full rounded-lg border border-line bg-slate-50 py-2 pl-9 pr-3 text-sm outline-none focus:border-brand focus:bg-white"
              />
            </form>
            <div
              className={`hidden sm:inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-xs font-semibold ${
                auto?.llm.enabled && !auto.llm.paused ? 'bg-brand-50 text-brand-700' : 'bg-amber-50 text-amber-800'
              }`}
              title={auto?.llm.model ? `Model: ${auto.llm.model}` : 'No LLM configured: AI steps use their built-in fallback'}
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden />
              {aiLabel}
              {auto?.worker.running && <span className="h-2 w-2 rounded-full bg-brand pulse-ring" aria-label="AI is investigating" />}
            </div>
            {auto?.ai_share.ai_pct != null && (
              <div className="hidden lg:block text-right leading-tight">
                <p className="text-sm font-bold text-ink num">{auto.ai_share.ai_pct}% AI</p>
                <p className="text-[11px] text-slate-500">of recorded work</p>
              </div>
            )}
          </div>
          {offline && (
            <div className="bg-amber-50 px-4 py-2 text-xs text-amber-900 md:px-8">
              The server can't be reached, so you're seeing a read-only recorded snapshot. Actions are turned off.
            </div>
          )}
          {!offline && (waking || !connected) && (
            <div className="flex items-center gap-2 bg-sky-50 px-4 py-2 text-xs text-sky-900 md:px-8">
              <span className="h-3 w-3 animate-spin rounded-full border-2 border-sky-700 border-t-transparent" />
              Waking up the server. The free hosting tier can take up to a minute.
            </div>
          )}
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 md:px-8 md:py-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
};

export const CloseIcon = X;
