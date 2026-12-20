import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { Download, ArrowLeft, AlertCircle, ShieldCheck, ShieldAlert } from 'lucide-react';
import { apiRequest, formatBytes, formatTimestamp } from '../api.js';
import { generateCertificatePdf } from '../lib/pdf.js';
import { downloadPassedCaseReport } from '../lib/downloadPassed.js';
import { useToast } from '../components/Toast.jsx';

export function Certificate() {
  const { id } = useParams();
  const { addToast } = useToast();

  const [evidence, setEvidence] = useState(null);
  const [qrUrl, setQrUrl] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [generating, setGenerating] = useState(false);

  const verifyUrl = `${window.location.origin}/verify/${id}`;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest(`/api/evidence/${id}`);
      setEvidence(data.evidence);
      const qr = await QRCode.toDataURL(`${window.location.origin}/verify/${id}`, {
        width: 240,
        margin: 1,
        color: { dark: '#142B52', light: '#FFFFFF' },
      });
      setQrUrl(qr);
    } catch (err) {
      setError(err.message || 'Could not load certificate data.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDownload = async () => {
    if (!evidence) return;
    setGenerating(true);
    try {
      const pdfBytes = await generateCertificatePdf(evidence, verifyUrl);
      const blob = new Blob([pdfBytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = evidence.fileName.replace(/[^a-z0-9._-]/gi, '_').slice(0, 60);
      a.download = `SakshiChain_Draft_Certificate_${safeName}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      addToast('Draft certificate PDF downloaded.', 'success');
    } catch {
      addToast('Could not generate PDF certificate. Please try again.', 'error');
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">Certificate Preview</h1>
          <p className="page-subtitle">
            Generated entirely in your browser using pdf-lib. Ready to print and sign manually.
          </p>
        </div>
        <div className="page-actions">
          <Link to={`/evidence/${id}`} className="btn btn-secondary">
            <ArrowLeft size={16} aria-hidden="true" />
            Back
          </Link>
          <button
            type="button"
            className="btn btn-primary"
            disabled={loading || !evidence || generating}
            onClick={handleDownload}
          >
            <Download size={16} aria-hidden="true" />
            {generating ? 'Generating PDF...' : 'Download Draft PDF'}
          </button>
          {evidence?.caseStatus === 'CLOSED_PASSED' && (
            <button
              type="button"
              className="btn btn-success"
              onClick={() =>
                downloadPassedCaseReport(evidence.caseId, evidence.id).catch((err) =>
                  addToast(err.message || 'Could not download report.', 'error')
                )
              }
            >
              <Download size={16} aria-hidden="true" />
              Download Passed Case Report
            </button>
          )}
        </div>
      </div>

      {loading && (
        <div className="card state-box">
          <div className="spinner" aria-hidden="true" />
          <p>Preparing certificate preview...</p>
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
        <article className="cert-sheet">
          <div className="cert-head">
            <p>SakshiChain — Proof that evidence stayed untouched.</p>
            <h2>Section 63 BSA style DRAFT certificate</h2>
            <p>Demo only. Use dummy files, never real evidence.</p>
          </div>

          <div className="cert-grid">
            <div>
              <table className="cert-table">
                <tbody>
                  <tr>
                    <th>Case Title</th>
                    <td>{evidence.caseTitle}</td>
                  </tr>
                  <tr>
                    <th>File Name</th>
                    <td>{evidence.fileName}</td>
                  </tr>
                  <tr>
                    <th>File Size / Type</th>
                    <td>
                      {formatBytes(evidence.size)} ({evidence.mime})
                    </td>
                  </tr>
                  <tr>
                    <th>Algorithm</th>
                    <td>SHA-256 (Browser WebCrypto)</td>
                  </tr>
                  <tr>
                    <th>Upload Time</th>
                    <td>{formatTimestamp(evidence.createdAt)}</td>
                  </tr>
                  <tr>
                    <th>Chain Status</th>
                    <td>
                      {evidence.chain?.intact ? (
                        <span className="badge badge-green">
                          <ShieldCheck size={13} aria-hidden="true" />
                          Intact
                        </span>
                      ) : (
                        <span className="badge badge-red">
                          <ShieldAlert size={13} aria-hidden="true" />
                          Broken at entry #{evidence.chain?.brokenAtSeq}
                        </span>
                      )}
                    </td>
                  </tr>
                  <tr>
                    <th>SHA-256 Digest</th>
                    <td className="mono">{evidence.sha256}</td>
                  </tr>
                </tbody>
              </table>
            </div>

            {qrUrl && (
              <div className="cert-qr">
                <img src={qrUrl} alt={`QR code to verify ${evidence.fileName}`} />
                <span>Scan to verify</span>
              </div>
            )}
          </div>

          <h3>Custody Record (Append-Only)</h3>
          <table className="cert-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Action</th>
                <th>From</th>
                <th>To</th>
                <th>Timestamp</th>
                <th>Hash Prefix</th>
              </tr>
            </thead>
            <tbody>
              {(evidence.timeline || []).map((step) => (
                <tr key={step.seq}>
                  <td>{step.seq}</td>
                  <td>{step.action}</td>
                  <td>{step.fromName ? `${step.fromName} (${step.fromRole})` : '—'}</td>
                  <td>{step.toName ? `${step.toName} (${step.toRole})` : '—'}</td>
                  <td>{formatTimestamp(step.ts)}</td>
                  <td className="mono">{step.hashPrefix}...</td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="cert-sig-grid">
            <div className="cert-sig-box">
              <strong>Part A — Custodian Declaration (Left Blank)</strong>
              <div className="cert-sig-line" />
              <span>Name &amp; Designation</span>
              <div className="cert-sig-line" />
              <span>Signature &amp; Date</span>
            </div>
            <div className="cert-sig-box">
              <strong>Part B — Expert Verification (Left Blank)</strong>
              <div className="cert-sig-line" />
              <span>Name &amp; Designation</span>
              <div className="cert-sig-line" />
              <span>Signature &amp; Date</span>
            </div>
          </div>

          <p className="cert-disclaimer">
            Draft template, not legal advice. Integrity proof only, not proof the content is true.
          </p>
        </article>
      )}
    </div>
  );
}
