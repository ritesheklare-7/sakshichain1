import { Link } from 'react-router-dom';
import {
  UploadCloud,
  ArrowLeftRight,
  ShieldCheck,
  Lock,
  FileCheck2,
  Fingerprint,
  ArrowRight,
} from 'lucide-react';
import { Banner } from '../components/Banner.jsx';
import { Brand } from '../components/Brand.jsx';

export function Landing() {
  return (
    <div>
      <Banner />
      <header className="public-nav">
        <div className="public-nav-inner">
          <Brand light to="/" />
          <nav className="public-nav-links" aria-label="Primary">
            <Link to="/verify" className="public-nav-link">
              Verify (Public)
            </Link>
            <Link to="/login" className="btn btn-white btn-sm">
              Login
            </Link>
          </nav>
        </div>
      </header>

      <section className="hero">
        <div className="hero-inner">
          <div>
            <span className="hero-badge">
              <Lock size={14} aria-hidden="true" />
              Tamper-Evident Evidence Vault
            </span>
            <h1>SakshiChain</h1>
            <p className="hero-tagline">Proof that evidence stayed untouched.</p>
            <p className="hero-desc">
              Compute SHA-256 fingerprints right in your browser, record every handover in an
              append-only hash chain, and let anyone verify a file with no login.
            </p>
            <div className="hero-actions">
              <Link to="/signup" className="btn btn-primary">
                Get Started
                <ArrowRight size={17} aria-hidden="true" />
              </Link>
              <Link to="/verify" className="btn btn-ghost-light">
                <ShieldCheck size={17} aria-hidden="true" />
                Verify a File
              </Link>
            </div>
          </div>

          <div className="hero-visual" aria-hidden="true">
            <div className="hero-shield">
              <ShieldCheck size={46} color="#ffffff" />
            </div>
            <p className="hero-visual-title">Zero File Uploads. Full Proof.</p>
            <ul className="hero-visual-list">
              <li>
                <Fingerprint size={17} color="#7ab3ff" />
                <span>WebCrypto SHA-256 in browser</span>
              </li>
              <li>
                <ArrowLeftRight size={17} color="#7ab3ff" />
                <span>Append-only HMAC-signed custody log</span>
              </li>
              <li>
                <FileCheck2 size={17} color="#7ab3ff" />
                <span>Section 63 BSA-style draft PDF + QR</span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      <section className="section">
        <h2 className="section-title">How It Works</h2>
        <p className="section-subtitle">
          Three simple steps from collection to independent verification.
        </p>

        <div className="steps-grid">
          <div className="step-card">
            <span className="step-num">1</span>
            <div className="step-icon">
              <UploadCloud size={34} aria-hidden="true" />
            </div>
            <h3>Upload</h3>
            <p>
              Select a dummy file. Your browser computes its SHA-256 hash locally — the file itself
              never leaves your device.
            </p>
          </div>

          <div className="step-card">
            <span className="step-num">2</span>
            <div className="step-icon">
              <ArrowLeftRight size={34} aria-hidden="true" />
            </div>
            <h3>Hand over</h3>
            <p>
              Transfer custody to another registered user. Every handover and acknowledgement is
              linked in an immutable chain.
            </p>
          </div>

          <div className="step-card">
            <span className="step-num">3</span>
            <div className="step-icon">
              <ShieldCheck size={34} aria-hidden="true" />
            </div>
            <h3>Verify</h3>
            <p>
              Anyone can drop a file on the public Verify page (or scan the certificate QR) to check
              integrity without logging in.
            </p>
          </div>
        </div>

        <div className="card mt-16">
          <div className="page-header">
            <div>
              <h3 className="card-title">Ready to try the interactive demo?</h3>
              <p className="page-subtitle">
                Create a free account or jump straight to public file verification.
              </p>
            </div>
            <div className="page-actions">
              <Link to="/signup" className="btn btn-primary">
                Create Account
              </Link>
              <Link to="/login" className="btn btn-secondary">
                Sign In
              </Link>
            </div>
          </div>
        </div>
      </section>

      <footer className="footer">
        SakshiChain — DECODEP HackDay 2.0 (FOR01). Demo only. Use dummy files, never real evidence.
      </footer>
    </div>
  );
}
