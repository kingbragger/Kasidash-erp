import { useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/context/AuthContext';
import {
  LayoutDashboard,
  Users,
  Building2,
  FileText,
  BarChart3,
  CreditCard,
  Settings as SettingsIcon,
  BadgeCheck,
  MessageCircle,
  LogOut,
  Menu,
  X,
  Search,
  Clock,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar';
import { cn } from '@/lib/utils';

const navItems = [
  { name: 'Dashboard', href: '/dashboard', icon: LayoutDashboard },
  { name: 'CRM', href: '/crm', icon: Users },
  { name: 'WhatsApp', href: '/whatsapp', icon: MessageCircle },
  { name: 'Quotes', href: '/quotes', icon: FileText },
  { name: 'Invoices', href: '/invoices', icon: CreditCard },
  { name: 'Financial', href: '/financial', icon: BarChart3 },
  { name: 'Companies', href: '/companies', icon: Building2 },
  { name: 'Employees', href: '/employees', icon: Users },
  { name: 'Badges', href: '/badges', icon: BadgeCheck },
  { name: 'Settings', href: '/settings', icon: SettingsIcon },
];

export default function Layout() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const location = useLocation();
  const { employee, company, isPlatformOwner, signOut } = useAuth();

  const isMobile = window.innerWidth < 768;

  const activeClass = (href: string) =>
    location.pathname === href ? 'bg-primary/10 text-primary border-r-2 border-primary' : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground';

  const handleLogout = async () => {
    await signOut();
    window.location.href = '/login';
  };

  return (
    <div className="flex h-screen w-full overflow-hidden bg-background">
      {isMobile && sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-black/40 backdrop-blur-sm md:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "fixed left-0 top-0 h-full border-r border-input bg-background z-50 flex flex-col w-64 transition-transform duration-300 transform",
          isMobile && (sidebarOpen ? 'translate-x-0' : '-translate-x-full')
        )}
      >
        <div className="flex items-center justify-between h-14 px-4 shrink-0 border-b border-input">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-blue-600 flex items-center justify-center text-white font-bold shadow-lg shadow-blue-500/30">KB</div>
            <div className="hidden sm:flex flex-col">
              <div className="font-bold text-primary tracking-tight text-sm">KasiDash</div>
              <div className="text-[10px] text-muted-foreground uppercase tracking-wider">Enterprise ERP</div>
            </div>
          </div>
          {isMobile && (
            <button className="text-muted-foreground hover:text-foreground" onClick={() => setSidebarOpen(false)}>
              <X className="h-5 w-5" />
            </button>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-1">
          {navItems.map((item) => {
            if ((item.name === 'Companies' || item.name === 'Badges' || item.name === 'Settings') && !isPlatformOwner) {
              return null;
            }
            const Icon = item.icon;
            return (
              <a
                key={item.name}
                href={item.href}
                onClick={(e) => {
                  e.preventDefault();
                  window.location.href = item.href;
                }}
                className={cn('flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors block', activeClass(item.href))}
              >
                <Icon className="h-4 w-4 shrink-0" />
                {item.name}
              </a>
            );
          })}
        </nav>

        <div className="p-3 border-t border-input">
          <div className="flex items-center gap-3 px-2">
            <Avatar className="h-8 w-8">
              <AvatarImage src={`https://api.dicebear.com/7.x/avataaars/svg?seed=${employee?.email || 'admin'}`} alt="" />
              <AvatarFallback>{employee?.first_name?.[0] || 'H'}{employee?.last_name?.[0] || 'N'}</AvatarFallback>
            </Avatar>
            <div className="hidden sm:flex flex-col min-w-0">
              <div className="text-sm font-medium text-foreground truncate">{employee?.first_name} {employee?.last_name}</div>
              <div className="text-[10px] text-muted-foreground truncate">{employee?.position || 'Employee'}</div>
            </div>
            <div className="ml-auto hidden sm:block">
              {employee?.is_verified && (
                <Badge variant="verified" className="h-6 w-6 min-w-[28px] justify-center">
                  <span className="text-[10px]">✓</span>
                </Badge>
              )}
            </div>
          </div>
          <div className="mt-2 px-2">
            <button
              onClick={handleLogout}
              className="w-full flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-destructive hover:bg-destructive/50 transition-colors"
            >
              <LogOut className="h-4 w-4 shrink-0" />
              Sign out
            </button>
          </div>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col overflow-hidden relative">
        <header className="h-14 border-b border-input bg-background/95 backdrop-blur sticky top-0 z-40 flex items-center justify-between px-4 shrink-0">
          <div className="flex items-center gap-3">
            {!isMobile && (
              <button
                className="text-muted-foreground hover:text-foreground"
                onClick={() => setSidebarOpen((o) => !o)}
                aria-label="Toggle sidebar"
              >
                <Menu className="h-5 w-5" />
              </button>
            )}
            <div className="hidden sm:flex items-center gap-1">
              <div className="h-6 w-px bg-muted" />
              <div className="flex items-center gap-1 text-xs font-medium text-muted-foreground">
                {company?.name || 'KasiDash ERP'}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <Search className="h-4 w-4 text-muted-foreground" />
              <input
                type="text"
                placeholder="Global search"
                className="text-xs border-b border-b-input focus:ring-1 focus:ring-primary px-2 py-1 bg-transparent outline-none w-40 sm:w-64 transition-all"
              />
            </div>
            <div className="h-6 w-px bg-muted hidden sm:block" />
            <Button variant="outline" size="sm" className="hidden sm:flex items-center gap-2 text-xs">
              <Clock className="h-3 w-3" /> Notifications
            </Button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
