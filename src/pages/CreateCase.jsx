import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FolderPlus, FolderOpen, UploadCloud, AlertCircle, Trash2, Download } from 'lucide-react';
import { apiRequest, formatShortTime } from '../api.js';
import { downloadPassedCaseReport } from '../lib/downloadPassed.js';
import { useToast } from '../components/Toast.jsx';

export function CreateCase() {
  const { addToast } = useToast();

  const [title, setTitle] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const [cases, setCases] = useState([]);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState('');
  const [clearing, setClearing] = useState(false);
  const [downloadingId, setDownloadingId] = useState(null);

  const loadCases = useCallback(async () => {
    setLoading(true);
    setListError('');
    try {
      const data = await apiRequest('/api/cases');
      setCases(data.cases || []);
    } catch (err) {
      setListError(err.message || 'Could not load cases.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCases();
  }, [loadCases]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    const trimmed = title.trim();
    if (trimmed.length < 3) {
      setFormError('Case title must be at least 3 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/cases', {
        method: 'POST',
        body: JSON.stringify({ title: trimmed }),
      });
      setTitle('');
      addToast('Case created successfully.', 'success');
      await loadCases();
    } catch (err) {
      setFormError(err.message || 'Could not create case.');
    } finally {
      setSubmitting(false);
    }
  };

  const closedCount = cases.filter((c) => c.status === 'CLOSED_FAILED' || c.status === 'CLOSED_PASSED').length;

  const handleClearHistory = async () => {
    setClearing(true);
    try {
      const res = await apiRequest('/api/cases/clear-history', { method: 'POST' });
      addToast(`Cleared ${res.clearedCount} closed/passed case(s) from your history.`, 'success');
      await loadCases();
    } catch (err) {
      addToast(err.message || 'Could not clear past cases.', 'error');
    } finally {
      setClearing(false);
    }
  };

  const handleDownloadPassed = async (caseId) => {
    setDownloadingId(caseId);
    try {
      await downloadPassedCaseReport(caseId);
      addToast('Passed Case Report PDF downloaded.', 'success');
    } catch (err) {
      addToast(err.message || 'Could not download report.', 'error');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <FolderPlus size={24} aria-hidden="true" />
            Create Case
          </h1>
          <p className="page-subtitle">Organize evidence records under a case file.</p>
        </div>
        <div className="page-actions">
          <Link to="/evidence/upload" className="btn btn-primary">
            <UploadCloud size={17} aria-hidden="true" />
            Upload Evidence
          </Link>
        </div>
      </div>

      <section className="card">
        <h2 className="card-title">Create New Case</h2>
        {formError && (
          <div className="alert alert-red mb-12" role="alert">
            <div className="alert-body">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{formError}</span>
            </div>
          </div>
        )}
        <form onSubmit={handleSubmit} className="form-stack">
          <div className="field">
            <label htmlFor="case-title">Case Title</label>
            <input
              id="case-title"
              type="text"
              className="input"
              required
              minLength={3}
              maxLength={120}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. College Fee Receipt Dispute"
            />
          </div>
          <div className="btn-row">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <FolderPlus size={17} aria-hidden="true" />
              <span>{submitting ? 'Creating...' : 'Create Case'}</span>
            </button>
          </div>
        </form>
      </section>

      <section className="card">
        <div className="page-header">
          <h2 className="card-title">Your Cases</h2>
          {closedCount > 0 && (
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              disabled={clearing}
              onClick={handleClearHistory}
            >
              <Trash2 size={15} aria-hidden="true" />
              {clearing ? 'Clearing...' : `Clear Past Cases (${closedCount})`}
            </button>
          )}
        </div>

        {loading && (
          <div className="state-box">
            <div className="spinner" aria-hidden="true" />
            <p>Loading cases...</p>
          </div>
        )}
        {!loading && listError && (
          <div className="alert alert-red" role="alert">
            <div className="alert-body">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{listError}</span>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={loadCases}>
              Retry
            </button>
          </div>
        )}
        {!loading && !listError && cases.length === 0 && (
          <div className="state-box">
            <FolderOpen size={32} aria-hidden="true" />
            <h3>No cases yet</h3>
            <p>Create your first case above before uploading evidence.</p>
          </div>
        )}
        {!loading && !listError && cases.length > 0 && (
          <div className="list-stack">
            {cases.map((c) => (
              <div key={c.id} className="list-row">
                <div className="list-row-main">
                  <div className="list-row-title">
                    {c.title}{' '}
                    {c.status === 'CLOSED_PASSED' && (
                      <span className="badge badge-green">Passed - Won</span>
                    )}
                    {c.status === 'CLOSED_FAILED' && (
                      <span className="badge badge-red">Failed - Closed</span>
                    )}
                    {c.status === 'OPEN' && <span className="badge badge-blue">Open</span>}
                  </div>
                  <div className="list-row-sub">
                    {c.evidenceCount} evidence item{c.evidenceCount === 1 ? '' : 's'} • Created{' '}
                    {formatShortTime(c.createdAt)}
                  </div>
                </div>
                <div className="btn-row">
                  {c.status === 'CLOSED_PASSED' && (
                    <button
                      type="button"
                      className="btn btn-success btn-sm"
                      disabled={downloadingId === c.id}
                      onClick={() => handleDownloadPassed(c.id)}
                    >
                      <Download size={14} aria-hidden="true" />
                      {downloadingId === c.id ? 'Saving...' : 'Download Passed Case Report'}
                    </button>
                  )}
                  {c.status === 'OPEN' && (
                    <Link
                      to={`/evidence/upload?caseId=${encodeURIComponent(c.id)}`}
                      className="btn btn-secondary btn-sm"
                    >
                      <UploadCloud size={14} aria-hidden="true" />
                      Add Evidence
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
