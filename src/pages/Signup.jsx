import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { User, Mail, Lock, UserPlus, AlertCircle } from 'lucide-react';
import { Banner } from '../components/Banner.jsx';
import { Brand } from '../components/Brand.jsx';
import { useAuth } from '../components/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';

const ROLES = [
  { value: 'INVESTIGATOR', label: 'INVESTIGATOR' },
  { value: 'LAWYER', label: 'LAWYER' },
  { value: 'LAB', label: 'LAB' },
  { value: 'COURT', label: 'COURT' },
];

export function Signup() {
  const { signup } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('INVESTIGATOR');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }
    setSubmitting(true);
    try {
      await signup({ name: name.trim(), email: email.trim(), password, role });
      addToast('Account created successfully.', 'success');
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message || 'Could not create your account. Please try again.');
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
            <h1>Create Your Account</h1>
            <p>Join SakshiChain to preserve tamper-evident records</p>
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
              <label htmlFor="signup-name">Full Name</label>
              <div className="input-wrap">
                <User size={16} className="input-icon" aria-hidden="true" />
                <input
                  id="signup-name"
                  type="text"
                  className="input with-icon"
                  autoComplete="name"
                  required
                  minLength={2}
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Ritesh Eklare"
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="signup-email">Email Address</label>
              <div className="input-wrap">
                <Mail size={16} className="input-icon" aria-hidden="true" />
                <input
                  id="signup-email"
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
              <label htmlFor="signup-password">Password</label>
              <div className="input-wrap">
                <Lock size={16} className="input-icon" aria-hidden="true" />
                <input
                  id="signup-password"
                  type="password"
                  className="input with-icon"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  maxLength={128}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="signup-role">Select Role</label>
              <select
                id="signup-role"
                className="select"
                value={role}
                onChange={(e) => setRole(e.target.value)}
              >
                {ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
              <span className="field-hint">Choose your role in the chain of custody.</span>
            </div>

            <button type="submit" className="btn btn-primary btn-block" disabled={submitting}>
              <UserPlus size={17} aria-hidden="true" />
              <span>{submitting ? 'Creating Account...' : 'Sign Up'}</span>
            </button>
          </form>

          <p className="auth-footer">
            Already have an account? <Link to="/login">Login</Link>
          </p>
        </div>
      </main>
    </div>
  );
}
