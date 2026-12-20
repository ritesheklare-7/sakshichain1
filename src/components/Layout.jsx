import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard,
  FolderLock,
  FolderPlus,
  ShieldCheck,
  LogOut,
  Menu,
  X,
} from 'lucide-react';
import { Banner } from './Banner.jsx';
import { Brand } from './Brand.jsx';
import { useAuth } from './AuthContext.jsx';
import { useToast } from './Toast.jsx';

export function Layout({ children }) {
  const { user, logout } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [drawerOpen, setDrawerOpen] = useState(false);

  const handleLogout = async () => {
    await logout();
    addToast('Signed out safely.', 'success');
    navigate('/login', { replace: true });
  };

  // STRICT: ONLY these 5 nav items are permitted.
  const renderNavItems = (onSelect) => (
    <>
      <NavLink
        to="/dashboard"
        onClick={onSelect}
        className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
      >
        <LayoutDashboard size={18} aria-hidden="true" />
        <span>Dashboard</span>
      </NavLink>
      <NavLink
        to="/evidence"
        onClick={onSelect}
        className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
      >
        <FolderLock size={18} aria-hidden="true" />
        <span>My Evidence</span>
      </NavLink>
      <NavLink
        to="/cases/new"
        onClick={onSelect}
        className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
      >
        <FolderPlus size={18} aria-hidden="true" />
        <span>Create Case</span>
      </NavLink>
      <NavLink
        to="/verify"
        onClick={onSelect}
        className={({ isActive }) => `nav-item ${isActive ? 'active' : ''}`}
      >
        <ShieldCheck size={18} aria-hidden="true" />
        <span>Verify (Public)</span>
      </NavLink>
      <button type="button" onClick={handleLogout} className="nav-item nav-item-logout">
        <LogOut size={18} aria-hidden="true" />
        <span>Logout</span>
      </button>
    </>
  );

  return (
    <div>
      <Banner />
      <div className="mobile-topbar">
        <Brand light to="/dashboard" />
        <button
          type="button"
          className="mobile-menu-btn"
          aria-expanded={drawerOpen}
          aria-label={drawerOpen ? 'Close navigation menu' : 'Open navigation menu'}
          onClick={() => setDrawerOpen((v) => !v)}
        >
          {drawerOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
      <nav
        className={`mobile-drawer ${drawerOpen ? 'open' : ''}`}
        aria-label="Mobile navigation"
      >
        {renderNavItems(() => setDrawerOpen(false))}
      </nav>

      <div className="app-shell">
        <aside className="sidebar" aria-label="Main navigation">
          <div className="sidebar-brand">
            <Brand light to="/dashboard" />
          </div>
          <nav className="sidebar-nav">{renderNavItems(undefined)}</nav>
        </aside>

        <main className="app-main">
          {user && (
            <div className="app-topbar-user">
              <span>{user.name}</span>
              <span className="badge badge-blue">{user.role}</span>
            </div>
          )}
          {children}
        </main>
      </div>
    </div>
  );
}
