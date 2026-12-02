import React, { useState } from 'react';
import {
  LayoutDashboard,
  Laptop,
  ShieldAlert,
  CalendarClock,
  Settings,
  Search,
  Menu,
  X,
  Bot,
  MessageSquare,
} from 'lucide-react';
import type { HealthInfo, NavSection } from '../types/asset';

interface LayoutProps {
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
  openIssuesCount: number;
  warrantyRiskCount: number;
  health: HealthInfo | null;
  globalSearch: string;
  onGlobalSearchSubmit: (query: string) => void;
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({
  activeSection,
  onNavigate,
  openIssuesCount,
  warrantyRiskCount,
  health,
  globalSearch,
  onGlobalSearchSubmit,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchDraft, setSearchDraft] = useState(globalSearch);

  const navItems: {
    id: NavSection;
    label: string;
    icon: React.ReactNode;
    badge?: number;
    badgeTone?: 'amber' | 'red';
  }[] = [
    { id: 'overview', label: 'Overview', icon: <LayoutDashboard className="w-4 h-4" /> },
    { id: 'devices', label: 'Devices', icon: <Laptop className="w-4 h-4" /> },
    {
      id: 'data-quality',
      label: 'Data Quality',
      icon: <ShieldAlert className="w-4 h-4" />,
      badge: openIssuesCount > 0 ? openIssuesCount : undefined,
      badgeTone: 'amber',
    },
    { id: 'copilot', label: 'Copilot', icon: <MessageSquare className="w-4 h-4" /> },
    {
      id: 'warranty',
      label: 'Warranty',
      icon: <CalendarClock className="w-4 h-4" />,
      badge: warrantyRiskCount > 0 ? warrantyRiskCount : undefined,
      badgeTone: 'red',
    },
    { id: 'settings', label: 'Audit & Settings', icon: <Settings className="w-4 h-4" /> },
  ];

  const handleNavClick = (id: NavSection) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  const handleSearchFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onGlobalSearchSubmit(searchDraft);
  };

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="h-16 px-5 flex items-center gap-3 border-b border-slate-200">
        <div className="w-8 h-8 rounded-lg bg-blue-600 text-white flex items-center justify-center font-bold text-sm">
          AD
        </div>
        <div>
          <div className="font-semibold text-slate-900 text-sm leading-tight">Asset Desk</div>
          <div className="text-[11px] text-slate-500">Global IT Operations</div>
        </div>
      </div>

      <nav aria-label="Primary Navigation" className="flex-1 px-3 py-4 space-y-1">
        {navItems.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? 'bg-blue-50 text-blue-700'
                  : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5">
                {item.icon}
                <span>{item.label}</span>
              </span>
              {item.badge !== undefined && (
                <span
                  className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                    item.badgeTone === 'red'
                      ? 'bg-red-50 text-red-700 border border-red-200'
                      : 'bg-amber-50 text-amber-800 border border-amber-200'
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-4 border-t border-slate-200 bg-slate-50/70">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
          <Bot className="w-4 h-4 text-blue-600 shrink-0" />
          <span>
            AI Mode:{' '}
            {health?.ai_is_mock === false ? (
              <span className="text-emerald-700 font-semibold capitalize">
                {health.ai_provider} Live
              </span>
            ) : (
              <span className="text-slate-800 font-semibold">Mock (Offline Safe)</span>
            )}
          </span>
        </div>
        <p className="text-[11px] text-slate-500 mt-1">
          Human approval required before any record changes.
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-900">
      {/* Desktop persistent left sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile slide-over sidebar */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/30"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 w-64 max-w-xs h-full">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-4 right-3 p-1.5 rounded-md text-slate-500 hover:bg-slate-100"
            >
              <X className="w-5 h-5" />
            </button>
            {sidebarContent}
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 h-16 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 max-w-xl">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 hover:bg-slate-100"
            >
              <Menu className="w-5 h-5" />
            </button>

            <form onSubmit={handleSearchFormSubmit} className="relative flex-1">
              <label htmlFor="global-device-search" className="sr-only">
                Quick search devices
              </label>
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="global-device-search"
                type="search"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search asset tag, serial, model, or assignee..."
                className="w-full pl-9 pr-3 py-1.5 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-blue-500"
              />
            </form>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`hidden sm:inline-flex items-center gap-1.5 text-xs font-medium px-2.5 py-1 rounded-md border ${
                health?.ai_is_mock === false
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : 'bg-slate-100 text-slate-700 border-slate-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  health?.ai_is_mock === false ? 'bg-emerald-600' : 'bg-slate-500'
                }`}
              />
              {health?.ai_is_mock === false
                ? `${health.ai_provider.toUpperCase()} Live`
                : 'Mock AI Mode'}
            </span>
            <div className="flex items-center gap-2 pl-2 border-l border-slate-200">
              <div className="w-7 h-7 rounded-full bg-slate-200 text-slate-700 text-xs font-semibold flex items-center justify-center">
                IT
              </div>
              <span className="hidden md:inline text-xs font-medium text-slate-700">
                IT Asset Manager
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
};
