import React, { useEffect } from 'react';
import './index.css';
import GISMapPage from './pages/GISMapPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import MyPropertiesPage from './pages/MyPropertiesPage.jsx';
import PropertyCollectionsPage from './pages/PropertyCollectionsPage.jsx';
import AdminDashboardPage from './pages/AdminDashboardPage.jsx';
import AdminUsersPage from './pages/AdminUsersPage.jsx';
import BlockchainLedgerPage from './pages/BlockchainLedgerPage.jsx';
import ReceivedInquiriesPage from './pages/ReceivedInquiriesPage.jsx';
import PropertyDetailPage from './pages/PropertyDetailPage.jsx';
import TransfersPage from './pages/TransfersPage.jsx';

const supportedRoutes = new Set(['/', '/gis', '/login', '/register', '/profile', '/my-properties', '/inquiries', '/transfers', '/recent', '/saved', '/dashboard', '/admin/overview', '/admin/users', '/admin/ledger']);

export default function App() {
  const path = window.location.pathname.replace(/\/$/, '') || '/';
  const propertyMatch = path.match(/^\/properties\/([^/]+)$/);
  const propertyCode = propertyMatch ? decodeURIComponent(propertyMatch[1]) : null;
  const initialAuthMode = path === '/login' ? 'login' : path === '/register' ? 'register' : null;

  useEffect(() => {
    if (!propertyCode && !supportedRoutes.has(path)) {
      window.history.replaceState(null, '', '/');
    }
  }, [propertyCode, path]);

  if (propertyCode) return <PropertyDetailPage code={propertyCode} />;
  if (path === '/profile') return <ProfilePage />;
  if (path === '/my-properties') return <MyPropertiesPage />;
  if (path === '/inquiries') return <ReceivedInquiriesPage />;
  if (path === '/transfers') return <TransfersPage />;
  if (path === '/recent' || path === '/saved') return <PropertyCollectionsPage mode={path === '/recent' ? 'recent' : 'saved'} />;
  if (path === '/dashboard' || path === '/admin/overview') return <AdminDashboardPage />;
  if (path === '/admin/users') return <AdminUsersPage />;
  if (path === '/admin/ledger') return <BlockchainLedgerPage />;
  return <GISMapPage initialAuthMode={initialAuthMode} />;
}
