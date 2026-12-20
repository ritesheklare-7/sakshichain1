import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  ShieldCheck,
  ShieldAlert,
  Copy,
  Check,
  ArrowLeftRight,
  FileText,
  ArrowLeft,
  AlertTriangle,
  CheckCircle2,
  AlertCircle,
  XCircle,
  Download,
  Award,
} from 'lucide-react';
import { apiRequest, formatBytes, formatTimestamp } from '../api.js';
import { downloadPassedCaseReport } from '../lib/downloadPassed.js';
import { useToast } from '../components/Toast.jsx';

const FLOW_ROLES = ['INVESTIGATOR', 'LAWYER', 'LAB', 'COURT'];

export function EvidenceDetails() {
  const { id } = useParams();
  const { addToast } = useToast();

  const [evidence, setEvidence] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [acking, setAcking] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [downloadingReport, setDownloadingReport] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(`/api/evidence/${id}`);
      setEvidence(data.evidence);
    } catch (err) {
      setError(err.message || 'Could not load evidence details.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCopyHash = async () => {
    if (!evidence?.sha256) return;
    try {
      await navigator.clipboard.writeText(evidence.sha256);
      setCopied(true);
      addToast('Full SHA-256 hash copied to clipboard.', 'success');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      addToast('Could not copy automatically. Select the hash text to copy.', 'error');
    }
  };

  const handleAck = async () => {
    setAcking(true);
    try {
      await apiRequest(`/api/evidence/${id}/ack`, { method: 'POST' });
      addToast('Transfer acknowledged and appended to custody log.', 'success');
      await load();
    } catch (err) {
      addToast(err.message || 'Could not acknowledge transfer.', 'error');
    } finally {
      setAcking(false);
    }
  };

  const handleMarkFailed = async () => {
    setActionBusy(true);
    try {
      await apiRequest(`/api/evidence/${id}/mark-failed`, { method: 'POST' });
      addToast('Marked as Not Correct Evidence. Return it to the previous step.', 'error');
      await load();
    } catch (err) {
      addToast(err.message || 'Could not flag evidence.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCourtVerdict = async (verdict) => {
    setActionBusy(true);
    try {
      await apiRequest(`/api/evidence/${id}/court-verdict`, {
        method: 'POST',
        body: JSON.stringify({ verdict }),
      });
      if (verdict === 'PASSED') {
        addToast('Case marked PASSED — All evidence correct (Win)!', 'success');
      } else {
        addToast('Evidence marked failed and case closed.', 'error');
      }
      await load();
    } catch (err) {
      addToast(err.message || 'Could not record court verdict.', 'error');
    } finally {
      setActionBusy(false);
    }
  };

  const handleDownloadPassed = async () => {
    if (!evidence) return;
    setDownloadingReport(true);
    try {
      await downloadPassedCaseReport(evidence.caseId, evidence.id);
      addToast('Passed Case Report PDF downloaded.', 'success');
    } catch (err) {
      addToast(err.message || 'Could not download report.', 'error');
    } finally {
      setDownloadingReport(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Evidence Details</h1>
          <p className="page-subtitle">Recorded fingerprint, chain integrity, workflow status, and custody timeline.</p>
        </div>
        <Link to="/evidence" className="btn btn-secondary">
          <ArrowLeft size={16} aria-hidden="true" />
          Back to My Evidence
        </Link>
      </div>

      {loading && (
        <div className="card state-box">
          <div className="spinner" aria-hidden="true" />
          <p>Verifying hash chain and loading record...</p>
        </div>
      )}

      {!loading && error && (
        <div className="alert alert-red" role="alert">
          <div className="alert-body">
            <AlertCircle size={18} aria-hidden="true" />
            <span>{error}</span>
          </div>
          <button type="button" className="btn btn-secondary btn-sm" onClick={load}>
            Retry
          </button>
        </div>
      )}

      {!loading && !error && evidence && (
        <>
          <div className="workflow-chain" aria-label="Chain of custody progress">
            {FLOW_ROLES.map((r, idx) => {
              let cls = '';
              if (evidence.caseStatus === 'CLOSED_PASSED') cls = 'passed';
              else if (evidence.caseStatus === 'CLOSED_FAILED') cls = 'failed';
              else if (evidence.holderRole === r) {
                cls = evidence.reviewStatus === 'EVIDENCE_FAILED' ? 'failed' : 'current';
              }
              return (
                <span key={r} className="btn-row">
                  <span className={`workflow-node ${cls}`}>{r}</span>
                  {idx < FLOW_ROLES.length - 1 && (
                    <span className="stepper-arrow" aria-hidden="true">
                      →
                    </span>
                  )}
                </span>
              );
            })}
          </div>

          {evidence.caseStatus === 'CLOSED_PASSED' && (
            <div className="status-banner-passed" role="status">
              <div className="alert-body">
                <Award size={26} aria-hidden="true" />
                <div>
                  <div className="status-banner-title">Passed - Case won</div>
                  <div>
                    Closed by {evidence.caseClosedByName || 'Court'} on{' '}
                    {formatTimestamp(evidence.caseClosedAt)}.
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="btn btn-success"
                disabled={downloadingReport}
                onClick={handleDownloadPassed}
              >
                <Download size={16} aria-hidden="true" />
                {downloadingReport ? 'Generating...' : 'Download Passed Case Report'}
              </button>
            </div>
          )}

          {evidence.caseStatus === 'CLOSED_FAILED' && (
            <div className="status-banner-failed" role="alert">
              <div className="alert-body">
                <XCircle size={26} aria-hidden="true" />
                <div>
                  <div className="status-banner-title">Evidence failed - Case closed</div>
                  <div>
                    Marked not correct and closed by {evidence.caseClosedByName || 'Court'} on{' '}
                    {formatTimestamp(evidence.caseClosedAt)}. No further transfers are allowed.
                  </div>
                </div>
              </div>
            </div>
          )}

          {evidence.caseStatus === 'OPEN' && evidence.reviewStatus === 'EVIDENCE_FAILED' && (
            <div className="alert alert-red mb-16" role="alert">
              <div className="alert-body">
                <XCircle size={20} aria-hidden="true" />
                <div>
                  <strong>Not Correct Evidence (Flagged)</strong>
                  <div>
                    This evidence failed verification review. Forward transfer is blocked — send it
                    back to the immediate previous step.
                  </div>
                </div>
              </div>
            </div>
          )}

          {!evidence.chain?.intact && (
            <div className="alert alert-red mb-16" role="alert">
              <div className="alert-body">
                <ShieldAlert size={20} aria-hidden="true" />
                <div>
                  <strong>Broken at entry #{evidence.chain?.brokenAtSeq}</strong>
                  <div>
                    The server detected tampering or a broken signature link while recomputing the
                    custody chain.
                  </div>
                </div>
              </div>
            </div>
          )}

          {evidence.caseStatus === 'OPEN' && evidence.gap?.isGap && (
            <div className="alert alert-red mb-16" role="alert">
              <div className="alert-body">
                <AlertTriangle size={20} aria-hidden="true" />
                <div>
                  <strong>CUSTODY GAP</strong>
                  <div>
                    Transfer has been awaiting acknowledgement for {evidence.gap.minutesPending} min
                    (limit {evidence.gap.timeoutMin} min).
                  </div>
                </div>
              </div>
            </div>
          )}

          <section className="card">
            <div className="page-header">
              <div>
                <h2 className="card-title">{evidence.fileName}</h2>
                <p className="page-subtitle">Case: {evidence.caseTitle}</p>
              </div>
              <div className="btn-row">
                {evidence.chain?.intact ? (
                  <span className="badge badge-green">
                    <ShieldCheck size={14} aria-hidden="true" />
                    Chain Integrity: OK
                  </span>
                ) : (
                  <span className="badge badge-red">
                    <ShieldAlert size={14} aria-hidden="true" />
                    Broken at entry #{evidence.chain?.brokenAtSeq}
                  </span>
                )}
                {evidence.caseStatus === 'CLOSED_PASSED' && (
                  <span className="badge badge-green">Passed - Won</span>
                )}
                {evidence.caseStatus === 'CLOSED_FAILED' && (
                  <span className="badge badge-red">Failed - Closed</span>
                )}
                {evidence.caseStatus === 'OPEN' && evidence.status === 'PENDING_ACK' && (
                  <span className="badge badge-amber">Pending ACK</span>
                )}
              </div>
            </div>

            <div className="meta-grid">
              <div className="meta-item">
                <div className="meta-label">File Size</div>
                <div className="meta-val">{formatBytes(evidence.size)}</div>
              </div>
              <div className="meta-item">
                <div className="meta-label">MIME Type</div>
                <div className="meta-val">{evidence.mime}</div>
              </div>
              <div className="meta-item">
                <div className="meta-label">Current Holder</div>
                <div className="meta-val">
                  {evidence.holderName} ({evidence.holderRole})
                </div>
              </div>
              <div className="meta-item">
                <div className="meta-label">Recorded At</div>
                <div className="meta-val">{formatTimestamp(evidence.createdAt)}</div>
              </div>
            </div>

            <div className="field mt-12">
              <label>Full SHA-256 Digest</label>
              <div className="hash-box">
                <code className="hash-text">{evidence.sha256}</code>
                <button type="button" className="btn btn-secondary btn-sm" onClick={handleCopyHash}>
                  {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>

            <div className="btn-row mt-16">
              {evidence.canTransfer && (
                <Link
                  to={`/evidence/${evidence.id}/transfer`}
                  className={`btn ${evidence.reviewStatus === 'EVIDENCE_FAILED' ? 'btn-danger' : 'btn-primary'}`}
                >
                  <ArrowLeftRight size={16} aria-hidden="true" />
                  {evidence.reviewStatus === 'EVIDENCE_FAILED' ? 'Return to Previous Step' : 'Transfer'}
                </Link>
              )}
              {evidence.canAck && (
                <button
                  type="button"
                  className="btn btn-success"
                  disabled={acking}
                  onClick={handleAck}
                >
                  <CheckCircle2 size={16} aria-hidden="true" />
                  {acking ? 'Acknowledging...' : 'Acknowledge Receipt'}
                </button>
              )}
              <Link to={`/evidence/${evidence.id}/certificate`} className="btn btn-navy">
                <FileText size={16} aria-hidden="true" />
                Generate Certificate
              </Link>
              <Link to={`/verify/${evidence.id}`} className="btn btn-secondary">
                <ShieldCheck size={16} aria-hidden="true" />
                Verify Link
              </Link>
              {evidence.caseStatus === 'CLOSED_PASSED' && (
                <button
                  type="button"
                  className="btn btn-success"
                  disabled={downloadingReport}
                  onClick={handleDownloadPassed}
                >
                  <Download size={16} aria-hidden="true" />
                  {downloadingReport ? 'Generating...' : 'Download Passed Case Report'}
                </button>
              )}
            </div>

            {evidence.canMarkFailed && (
              <div className="verdict-panel">
                <p className="verdict-panel-title">Evidence Verification Review</p>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={actionBusy}
                    onClick={handleMarkFailed}
                  >
                    <XCircle size={16} aria-hidden="true" />
                    {actionBusy ? 'Saving...' : 'Not Correct Evidence'}
                  </button>
                  <span className="field-hint">
                    Blocks forwarding to the next step so you can send this back to{' '}
                    {evidence.transferPolicy?.prevRole || 'the previous role'}.
                  </span>
                </div>
              </div>
            )}

            {evidence.canCourtDecide && (
              <div className="verdict-panel">
                <p className="verdict-panel-title">Court Final Verdict (Closes Case for All Users)</p>
                <div className="btn-row">
                  <button
                    type="button"
                    className="btn btn-success"
                    disabled={actionBusy}
                    onClick={() => handleCourtVerdict('PASSED')}
                  >
                    <Award size={16} aria-hidden="true" />
                    Mark Case Passed — All Evidence Correct (Win)
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={actionBusy}
                    onClick={() => handleCourtVerdict('FAILED')}
                  >
                    <XCircle size={16} aria-hidden="true" />
                    Mark Not Correct Evidence &amp; Close Case
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className="card">
            <h2 className="card-title">Custody Timeline</h2>
            {!evidence.timeline || evidence.timeline.length === 0 ? (
              <div className="state-box">
                <p>No custody entries found.</p>
              </div>
            ) : (
              <ol className="timeline">
                {evidence.timeline.map((step) => {
                  const dotClass =
                    step.isBroken || step.action === 'MARK_FAILED' || step.action === 'CASE_CLOSED_FAILED'
                      ? 'dot-red'
                      : step.action === 'ACK' || step.action === 'CASE_CLOSED_PASSED'
                        ? 'dot-green'
                        : step.action === 'TRANSFER'
                          ? 'dot-amber'
                          : 'dot-blue';
                  const titleText =
                    step.action === 'UPLOAD'
                      ? `Uploaded by ${step.fromName || 'Unknown'} (${step.fromRole || '—'})`
                      : step.action === 'TRANSFER'
                        ? `Transferred from ${step.fromName || '—'} to ${step.toName || '—'} (${step.toRole || '—'})`
                        : step.action === 'MARK_FAILED'
                          ? `Marked Not Correct Evidence by ${step.fromName || '—'} (${step.fromRole || '—'})`
                          : step.action === 'CASE_CLOSED_FAILED'
                            ? `Evidence Failed — Case Closed by ${step.fromName || '—'} (${step.fromRole || '—'})`
                            : step.action === 'CASE_CLOSED_PASSED'
                              ? `Case Passed (Win) by ${step.fromName || '—'} (${step.fromRole || '—'})`
                              : `Acknowledged by ${step.toName || '—'} (${step.toRole || '—'})`;

                  return (
                    <li key={step.seq} className="timeline-item">
                      <span className={`timeline-dot ${dotClass}`} aria-hidden="true" />
                      <div className="timeline-head">
                        <span className="timeline-title">
                          #{step.seq} — {titleText}{' '}
                          {step.isBroken && (
                            <span className="badge badge-red">Broken at entry #{step.seq}</span>
                          )}
                        </span>
                        <span className="timeline-time">{formatTimestamp(step.ts)}</span>
                      </div>
                      <div className="timeline-meta mono">
                        Action: {step.action} • Entry hash: {step.hashPrefix}...
                      </div>
                    </li>
                  );
                })}

                {evidence.caseStatus === 'OPEN' && evidence.gap?.isGap && (
                  <li className="timeline-item">
                    <span className="timeline-dot dot-red" aria-hidden="true" />
                    <div className="timeline-head">
                      <span className="timeline-title">
                        <span className="badge badge-red">CUSTODY GAP</span> Awaiting acknowledgement
                      </span>
                      <span className="timeline-time">{evidence.gap.minutesPending} min elapsed</span>
                    </div>
                    <div className="timeline-meta">
                      Exceeded acknowledgement timeout of {evidence.gap.timeoutMin} minutes.
                    </div>
                  </li>
                )}
              </ol>
            )}
          </section>
        </>
      )}
    </div>
  );
}
