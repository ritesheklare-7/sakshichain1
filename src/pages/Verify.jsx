import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ShieldCheck,
  ShieldX,
  ShieldAlert,
  AlertTriangle,
  AlertCircle,
  FlaskConical,
  RotateCcw,
} from 'lucide-react';
import { apiRequest, formatBytes, formatTimestamp } from '../api.js';
import { hashFileSha256, validateSelectedFile } from '../lib/hash.js';
import { Banner } from '../components/Banner.jsx';
import { Brand } from '../components/Brand.jsx';
import { DropZone } from '../components/DropZone.jsx';
import { useAuth } from '../components/AuthContext.jsx';

export function Verify() {
  const { evidenceId } = useParams();
  const { user } = useAuth();

  const [targetMeta, setTargetMeta] = useState(null);
  const [targetLoading, setTargetLoading] = useState(Boolean(evidenceId));
  const [targetError, setTargetError] = useState('');

  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [submittedHash, setSubmittedHash] = useState('');
  const [isTamperDemo, setIsTamperDemo] = useState(false);

  const loadTarget = useCallback(async () => {
    if (!evidenceId) {
      setTargetMeta(null);
      setTargetLoading(false);
      return;
    }
    setTargetLoading(true);
    setTargetError('');
    try {
      const data = await apiRequest(`/api/verify/${encodeURIComponent(evidenceId)}`);
      setTargetMeta(data);
    } catch (err) {
      setTargetError(err.message || 'Verification link is not valid.');
    } finally {
      setTargetLoading(false);
    }
  }, [evidenceId]);

  useEffect(() => {
    loadTarget();
  }, [loadTarget]);

  const handleFileSelect = (selected) => {
    setError('');
    setResult(null);
    setIsTamperDemo(false);
    setSubmittedHash('');
    setProgress(0);
    const validationError = validateSelectedFile(selected);
    if (validationError) {
      setFile(null);
      setError(validationError);
      return;
    }
    setFile(selected);
  };

  const runVerify = async (flipByte = false) => {
    setError('');
    setResult(null);
    const validationError = validateSelectedFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }

    try {
      setChecking(true);
      setIsTamperDemo(flipByte);
      setProgress(10);
      const hash = await hashFileSha256(file, (pct) => setProgress(pct), flipByte);
      setSubmittedHash(hash);

      const endpoint = evidenceId
        ? `/api/verify/${encodeURIComponent(evidenceId)}`
        : '/api/verify';
      const data = await apiRequest(endpoint, {
        method: 'POST',
        body: JSON.stringify({ sha256: hash }),
      });
      setResult(data);
    } catch (err) {
      setError(err.message || 'Could not verify this file. Please try again.');
    } finally {
      setChecking(false);
    }
  };

  const reset = () => {
    setFile(null);
    setResult(null);
    setError('');
    setProgress(0);
    setSubmittedHash('');
    setIsTamperDemo(false);
  };

  return (
    <div>
      <Banner />
      <header className="public-nav">
        <div className="public-nav-inner">
          <Brand light to="/" />
          <nav className="public-nav-links" aria-label="Primary">
            {user ? (
              <Link to="/dashboard" className="btn btn-white btn-sm">
                Dashboard
              </Link>
            ) : (
              <>
                <Link to="/login" className="public-nav-link">
                  Login
                </Link>
                <Link to="/signup" className="btn btn-white btn-sm">
                  Sign Up
                </Link>
              </>
            )}
          </nav>
        </div>
      </header>

      <main className="verify-container">
        <div className="page-header">
          <div>
            <h1 className="page-title">
              <ShieldCheck size={26} aria-hidden="true" />
              Verify a File
            </h1>
            <p className="page-subtitle">
              No login required. Drop a file to hash it locally and check whether it stayed
              untouched.
            </p>
          </div>
        </div>

        {evidenceId && targetLoading && (
          <div className="card state-box mb-16">
            <div className="spinner" aria-hidden="true" />
            <p>Loading target case record...</p>
          </div>
        )}

        {evidenceId && !targetLoading && targetError && (
          <div className="alert alert-red mb-16" role="alert">
            <div className="alert-body">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{targetError}</span>
            </div>
            <Link to="/verify" className="btn btn-secondary btn-sm">
              General Verify
            </Link>
          </div>
        )}

        {evidenceId && !targetLoading && targetMeta && (
          <div className="alert alert-blue mb-16" role="status">
            <div className="alert-body">
              <ShieldCheck size={18} aria-hidden="true" />
              <div>
                <strong>Checking against: {targetMeta.caseTitle}</strong>
                <div>
                  Chain status:{' '}
                  {targetMeta.chain?.intact
                    ? 'Intact'
                    : `Broken at entry #${targetMeta.chain?.brokenAtSeq}`}
                </div>
              </div>
            </div>
          </div>
        )}

        {!result && (
          <section className="card">
            {error && (
              <div className="alert alert-red mb-16" role="alert">
                <div className="alert-body">
                  <AlertCircle size={18} aria-hidden="true" />
                  <span>{error}</span>
                </div>
              </div>
            )}

            <DropZone
              inputId="verify-file-input"
              file={file}
              disabled={checking}
              onFileSelect={handleFileSelect}
            />

            {(checking || progress > 0) && (
              <div className="progress-wrap" aria-live="polite">
                <progress className="progress-bar" max="100" value={progress} />
                <span className="progress-label">
                  {checking ? `Computing SHA-256 locally... ${progress}%` : 'Done.'}
                </span>
              </div>
            )}

            <div className="btn-row mt-16">
              <button
                type="button"
                className="btn btn-primary"
                disabled={checking || !file || Boolean(targetError)}
                onClick={() => runVerify(false)}
              >
                <ShieldCheck size={17} aria-hidden="true" />
                Verify File
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                disabled={checking || !file || Boolean(targetError)}
                onClick={() => runVerify(true)}
              >
                <FlaskConical size={17} aria-hidden="true" />
                Tamper Demo
              </button>
            </div>
            <p className="field-hint mt-12">
              Simulated: one byte changed in your browser, nothing is sent to the server.
            </p>
          </section>
        )}

        {result && result.match && (
          <section className="verify-result verify-result-ok" role="status">
            <div className="verify-result-head">
              <ShieldCheck size={34} color="#16834a" aria-hidden="true" />
              <div>
                <h2>Unchanged since upload</h2>
                <div>The SHA-256 fingerprint matches the recorded evidence.</div>
              </div>
            </div>

            {result.caseStatus === 'CLOSED_PASSED' && (
              <div className="alert alert-green mb-12" role="status">
                <div className="alert-body">
                  <ShieldCheck size={18} aria-hidden="true" />
                  <span>
                    <strong>Passed - Case won</strong>
                  </span>
                </div>
              </div>
            )}

            {result.caseStatus === 'CLOSED_FAILED' && (
              <div className="alert alert-red mb-12" role="alert">
                <div className="alert-body">
                  <ShieldAlert size={18} aria-hidden="true" />
                  <span>
                    <strong>Evidence failed - Case closed</strong>
                  </span>
                </div>
              </div>
            )}

            {!result.chain?.intact && (
              <div className="alert alert-red mb-12" role="alert">
                <div className="alert-body">
                  <ShieldAlert size={18} aria-hidden="true" />
                  <span>
                    Warning: Custody chain integrity is <strong>Broken at entry #{result.chain?.brokenAtSeq}</strong>.
                  </span>
                </div>
              </div>
            )}

            {result.gap?.isGap && (
              <div className="alert alert-amber mb-12">
                <div className="alert-body">
                  <AlertTriangle size={18} aria-hidden="true" />
                  <span>
                    <strong>CUSTODY GAP</strong> — Pending acknowledgement for {result.gap.minutesPending} min.
                  </span>
                </div>
              </div>
            )}

            <div className="meta-grid">
              <div className="meta-item">
                <div className="meta-label">Case</div>
                <div className="meta-val">{result.caseTitle}</div>
              </div>
              <div className="meta-item">
                <div className="meta-label">Current Holder (Masked)</div>
                <div className="meta-val">
                  {result.holderMasked} ({result.holderRole})
                </div>
              </div>
              <div className="meta-item">
                <div className="meta-label">Chain Status</div>
                <div className="meta-val">
                  {result.chain?.intact
                    ? 'Intact'
                    : `Broken at entry #${result.chain?.brokenAtSeq}`}
                </div>
              </div>
              <div className="meta-item">
                <div className="meta-label">File Size</div>
                <div className="meta-val">{formatBytes(result.fileSize)}</div>
              </div>
            </div>

            <div className="hash-box mt-12">
              <code className="hash-text">{submittedHash}</code>
            </div>

            <div className="verify-timeline-box">
              <h3 className="card-title">Public Custody Timeline (Masked)</h3>
              <ol className="timeline">
                {(result.timeline || []).map((step) => {
                  const dotClass =
                    step.isBroken || step.action === 'MARK_FAILED' || step.action === 'CASE_CLOSED_FAILED'
                      ? 'dot-red'
                      : step.action === 'ACK' || step.action === 'CASE_CLOSED_PASSED'
                        ? 'dot-green'
                        : step.action === 'TRANSFER'
                          ? 'dot-amber'
                          : 'dot-blue';
                  const label =
                    step.action === 'UPLOAD'
                      ? `Uploaded by ${step.fromMasked || 'U.'} (${step.fromRole || '—'})`
                      : step.action === 'TRANSFER'
                        ? `Transferred from ${step.fromMasked || 'U.'} to ${step.toMasked || 'U.'} (${step.toRole || '—'})`
                        : step.action === 'MARK_FAILED'
                          ? `Marked Not Correct Evidence by ${step.fromMasked || 'U.'} (${step.fromRole || '—'})`
                          : step.action === 'CASE_CLOSED_FAILED'
                            ? `Evidence Failed — Case Closed by ${step.fromMasked || 'U.'} (${step.fromRole || '—'})`
                            : step.action === 'CASE_CLOSED_PASSED'
                              ? `Case Passed (Win) by ${step.fromMasked || 'U.'} (${step.fromRole || '—'})`
                              : `Acknowledged by ${step.toMasked || 'U.'} (${step.toRole || '—'})`;
                  return (
                    <li key={step.seq} className="timeline-item">
                      <span className={`timeline-dot ${dotClass}`} aria-hidden="true" />
                      <div className="timeline-head">
                        <span className="timeline-title">
                          #{step.seq} — {label}
                        </span>
                        <span className="timeline-time">{formatTimestamp(step.ts)}</span>
                      </div>
                      <div className="timeline-meta mono">Hash prefix: {step.hashPrefix}...</div>
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="btn-row mt-16">
              <button type="button" className="btn btn-primary" onClick={reset}>
                <RotateCcw size={16} aria-hidden="true" />
                Check Another File
              </button>
              <button
                type="button"
                className="btn btn-danger-outline"
                onClick={() => runVerify(true)}
              >
                <FlaskConical size={16} aria-hidden="true" />
                Tamper Demo
              </button>
            </div>
            <p className="tamper-note">
              Simulated: one byte changed in your browser, nothing is sent to the server.
            </p>
          </section>
        )}

        {result && !result.match && (
          <section className="verify-result verify-result-fail" role="alert">
            <div className="verify-result-head">
              <ShieldX size={34} color="#d93636" aria-hidden="true" />
              <div>
                <h2>No match / file differs</h2>
                <div>{result.message || 'The computed hash does not match any recorded evidence.'}</div>
              </div>
            </div>

            {isTamperDemo && (
              <div className="tamper-note">
                Simulated: one byte changed in your browser, nothing is sent to the server.
              </div>
            )}

            {result.caseTitle && (
              <p className="mt-12">
                <strong>Checked against case:</strong> {result.caseTitle}
              </p>
            )}

            <div className="field mt-12">
              <label>Computed SHA-256 of the file you checked</label>
              <div className="hash-box">
                <code className="hash-text">{submittedHash}</code>
              </div>
            </div>

            <div className="btn-row mt-16">
              <button type="button" className="btn btn-primary" onClick={() => runVerify(false)}>
                <ShieldCheck size={16} aria-hidden="true" />
                Verify Original File
              </button>
              <button type="button" className="btn btn-secondary" onClick={reset}>
                <RotateCcw size={16} aria-hidden="true" />
                Try Another File
              </button>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
