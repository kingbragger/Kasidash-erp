import { createBrowserRouter, RouterProvider, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { Toast } from '@/components/ui/sonner';

// Pages (lazy-ish imports)
import Login from '@/pages/Login';
import ChangePassword from '@/pages/ChangePassword';
import Layout from '@/pages/Layout';
import Dashboard from '@/pages/Dashboard';
import Companies from '@/pages/Companies';
import Employees from '@/pages/Employees';
import Badges from '@/pages/Badges';
import CRM from '@/pages/CRM';
import WhatsApp from '@/pages/WhatsApp';
import Quotes from '@/pages/Quotes';
import Invoices from '@/pages/Invoices';
import Financial from '@/pages/Financial';
import Settings from '@/pages/Settings';

function PrivateRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading, mustChangePassword } = useAuth();
  if (isLoading) return null;
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (mustChangePassword) return <Navigate to="/change-password" replace />;
  return <>{children}</>;
}

function MustChangeRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, mustChangePassword } = useAuth();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (!mustChangePassword) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

function PublicRoute({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  if (isLoading) return null;
  if (isAuthenticated) return <Navigate to="/dashboard" replace />;
  return <>{children}</>;
}

const router = createBrowserRouter([
  {
    path: '/',
    element: (
      <AuthProvider>
        <Toast />
        <Layout />
      </AuthProvider>
    ),
    children: [
      {
        index: false,
        path: 'login',
        element: (
          <PublicRoute>
            <Login />
          </PublicRoute>
        ),
      },
      {
        path: 'change-password',
        element: (
          <MustChangeRoute>
            <ChangePassword />
          </MustChangeRoute>
        ),
      },
      {
        path: 'dashboard',
        element: (
          <PrivateRoute>
            <Dashboard />
          </PrivateRoute>
        ),
      },
      {
        path: 'companies',
        element: (
          <PrivateRoute>
            <Companies />
          </PrivateRoute>
        ),
      },
      {
        path: 'employees',
        element: (
          <PrivateRoute>
            <Employees />
          </PrivateRoute>
        ),
      },
      {
        path: 'badges',
        element: (
          <PrivateRoute>
            <Badges />
          </PrivateRoute>
        ),
      },
      {
        path: 'crm',
        element: (
          <PrivateRoute>
            <CRM />
          </PrivateRoute>
        ),
      },
      {
        path: 'whatsapp',
        element: (
          <PrivateRoute>
            <WhatsApp />
          </PrivateRoute>
        ),
      },
      {
        path: 'quotes',
        element: (
          <PrivateRoute>
            <Quotes />
          </PrivateRoute>
        ),
      },
      {
        path: 'invoices',
        element: (
          <PrivateRoute>
            <Invoices />
          </PrivateRoute>
        ),
      },
      {
        path: 'financial',
        element: (
          <PrivateRoute>
            <Financial />
          </PrivateRoute>
        ),
      },
      {
        path: 'settings',
        element: (
          <PrivateRoute>
            <Settings />
          </PrivateRoute>
        ),
      },
      { path: '*', element: <Navigate to="/dashboard" replace /> },
    ],
  },
]);

export default function App() {
  return <RouterProvider router={router} />;
}
