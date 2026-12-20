import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { UploadCloud, AlertCircle, CheckCircle2, ArrowLeft } from 'lucide-react';
import { apiRequest } from '../api.js';
import { hashFileSha256, validateSelectedFile } from '../lib/hash.js';
import { DropZone } from '../components/DropZone.jsx';
import { useToast } from '../components/Toast.jsx';

export function UploadEvidence() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { addToast } = useToast();

  const [cases, setCases] = useState([]);
  const [casesLoading, setCasesLoading] = useState(true);
  const [casesError, setCasesError] = useState('');

  const [caseId, setCaseId] = useState(searchParams.get('caseId') || '');
  const [file, setFile] = useState(null);
  const [progress, setProgress] = useState(0);
  const [hashing, setHashing] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [computedHash, setComputedHash] = useState('');

  const loadCases = useCallback(async () => {
    setCasesLoading(true);
    setCasesError('');
    try {
      const data = await apiRequest('/api/cases');
      const list = (data.cases || []).filter((c) => c.status === 'OPEN');
      setCases(list);
      setCaseId((prev) => {
        if (prev && list.some((c) => c.id === prev)) return prev;
        return list[0]?.id || '';
      });
    } catch (err) {
      setCasesError(err.message || 'Could not load your cases.');
    } finally {
      setCasesLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCases();
  }, [loadCases]);

  const handleFileSelect = (selected) => {
    setError('');
    setComputedHash('');
    setProgress(0);
    const validationError = validateSelectedFile(selected);
    if (validationError) {
      setFile(null);
      setError(validationError);
      return;
    }
    setFile(selected);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!caseId) {
      setError('Please select a case before uploading evidence.');
      return;
    }
    const validationError = validateSelectedFile(file);
    if (validationError) {
      setError(validationError);
      return;
    }

    try {
      setHashing(true);
      setProgress(5);
      const digest = await hashFileSha256(file, (pct) => setProgress(pct));
      setComputedHash(digest);
      setHashing(false);

      setSubmitting(true);
      const res = await apiRequest('/api/evidence', {
        method: 'POST',
        body: JSON.stringify({
          caseId,
          fileName: file.name,
          size: file.size,
          mime: file.type || 'application/octet-stream',
          sha256: digest,
        }),
      });
      addToast('Evidence hash recorded in custody log #1.', 'success');
      navigate(`/evidence/${res.evidence.id}`, { replace: true });
    } catch (err) {
      setError(err.message || 'Could not record evidence. Please try again.');
    } finally {
      setHashing(false);
      setSubmitting(false);
    }
  };

  const busy = hashing || submitting;

  return (
    <div>
      <div className="stepper" aria-label="Evidence workflow steps">
        <span className="stepper-item active">1. Upload</span>
        <span className="stepper-arrow" aria-hidden="true">→</span>
        <span className="stepper-item">2. Hand over</span>
        <span className="stepper-arrow" aria-hidden="true">→</span>
        <span className="stepper-item">3. Verify</span>
      </div>

      <div className="page-header">
        <div>
          <h1 className="page-title">
            <UploadCloud size={24} aria-hidden="true" />
            Upload Evidence
          </h1>
          <p className="page-subtitle">
            Only the SHA-256 fingerprint, file name, size, and type are sent. Your file never leaves
            this browser.
          </p>
        </div>
        <Link to="/evidence" className="btn btn-secondary">
          <ArrowLeft size={16} aria-hidden="true" />
          Back
        </Link>
      </div>

      <div className="card">
        {casesLoading && (
          <div className="state-box">
            <div className="spinner" aria-hidden="true" />
            <p>Loading cases...</p>
          </div>
        )}

        {!casesLoading && casesError && (
          <div className="alert alert-red" role="alert">
            <div className="alert-body">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{casesError}</span>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadCases}>
              Retry
            </button>
          </div>
        )}

        {!casesLoading && !casesError && cases.length === 0 && (
          <div className="state-box">
            <h3>Create a case first</h3>
            <p>Every evidence item must belong to a case.</p>
            <Link to="/cases/new" className="btn btn-primary btn-sm">
              Create Case
            </Link>
          </div>
        )}

        {!casesLoading && !casesError && cases.length > 0 && (
          <form onSubmit={handleSubmit} className="form-stack">
            {error && (
              <div className="alert alert-red" role="alert">
                <div className="alert-body">
                  <AlertCircle size={18} aria-hidden="true" />
                  <span>{error}</span>
                </div>
              </div>
            )}

            <div className="field">
              <label htmlFor="upload-case">Case (required)</label>
              <select
                id="upload-case"
                className="select"
                required
                disabled={busy}
                value={caseId}
                onChange={(e) => setCaseId(e.target.value)}
              >
                <option value="">Select a case...</option>
                {cases.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </select>
            </div>

            <div className="field">
              <label htmlFor="upload-file-input">Evidence File (dummy file only)</label>
              <DropZone
                inputId="upload-file-input"
                file={file}
                disabled={busy}
                onFileSelect={handleFileSelect}
              />
            </div>

            {(busy || progress > 0) && (
              <div className="progress-wrap" aria-live="polite">
                <progress className="progress-bar" max="100" value={progress} />
                <span className="progress-label">
                  {hashing
                    ? `Computing SHA-256 in browser... ${progress}%`
                    : submitting
                      ? 'Saving hash to append-only custody log...'
                      : 'Hash ready.'}
                </span>
              </div>
            )}

            {computedHash && (
              <div className="alert alert-green">
                <div className="alert-body">
                  <CheckCircle2 size={18} aria-hidden="true" />
                  <div>
                    <strong>SHA-256 computed locally</strong>
                    <div className="mono">{computedHash}</div>
                  </div>
                </div>
              </div>
            )}

            <div className="btn-row">
              <button type="submit" className="btn btn-primary" disabled={busy || !file || !caseId}>
                <UploadCloud size={17} aria-hidden="true" />
                <span>{busy ? 'Recording Evidence...' : 'Hash & Record Evidence'}</span>
              </button>
              <Link to="/evidence" className="btn btn-secondary">
                Cancel
              </Link>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
