import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Lock, LogIn, AlertCircle } from 'lucide-react';
import { Banner } from '../components/Banner.jsx';
import { Brand } from '../components/Brand.jsx';
import { useAuth } from '../components/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';

export function Login() {
  const { login } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      addToast('Welcome back to SakshiChain.', 'success');
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Invalid email or password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <Banner />
      <header className="public-nav">
        <div className="public-nav-inner">
          <Brand light to="/" />
          <nav className="public-nav-links" aria-label="Primary">
            <Link to="/verify" className="public-nav-link">
              Verify (Public)
            </Link>
          </nav>
        </div>
      </header>

      <main className="auth-center">
        <div className="auth-card">
          <div className="auth-header">
            <Brand to="/" />
            <h1>Welcome Back</h1>
            <p>Sign in to access your evidence vault</p>
          </div>

          {error && (
            <div className="alert alert-red mb-16" role="alert">
              <div className="alert-body">
                <AlertCircle size={18} aria-hidden="true" />
                <span>{error}</span>
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="form-stack">
            <div className="field">
              <label htmlFor="login-email">Email Address</label>
              <div className="input-wrap">
                <Mail size={16} className="input-icon" aria-hidden="true" />
                <input
                  id="login-email"
                  type="email"
                  className="input with-icon"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="login-password">Password</label>
              <div className="input-wrap">
                <Lock size={16} className="input-icon" aria-hidden="true" />
                <input
                  id="login-password"
                  type="password"
                  className="input with-icon"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                />
              </div>
            </div>

            <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
              <LogIn size={17} aria-hidden="true" />
              <span>{submitting ? 'Signing in...' : 'Login'}</span>
            </button>
          </form>

          <p className="auth-footer">
            Do not have an account? <Link to="/signup">Sign Up</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
