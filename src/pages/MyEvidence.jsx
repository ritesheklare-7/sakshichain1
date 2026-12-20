import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, UploadCloud, Eye, FolderLock, AlertCircle, Trash2, Download } from 'lucide-react';
import { apiRequest, formatShortTime } from '../api.js';
import { downloadPassedCaseReport } from '../lib/downloadPassed.js';
import { useToast } from '../components/Toast.jsx';

export function MyEvidence() {
  const { addToast } = useToast();
  const [items, setItems] = useState([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [clearing, setClearing] = useState(false);
  const [downloadingCaseId, setDownloadingCaseId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/evidence');
      setItems(data.evidence || []);
    } catch (err) {
      setError(err.message || 'Could not load evidence.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (item) =>
        item.fileName.toLowerCase().includes(q) ||
        item.caseTitle.toLowerCase().includes(q) ||
        item.sha256.toLowerCase().includes(q)
    );
  }, [items, query]);

  const closedCasesCount = useMemo(() => {
    const set = new Set();
    for (const i of items) {
      if (i.caseStatus === 'CLOSED_FAILED' || i.caseStatus === 'CLOSED_PASSED') {
        set.add(i.caseId);
      }
    }
    return set.size;
  }, [items]);

  const handleClearHistory = async () => {
    setClearing(true);
    try {
      const res = await apiRequest('/api/cases/clear-history', { method: 'POST' });
      addToast(`Cleared ${res.clearedCount} closed/passed case(s) from your history.`, 'success');
      await load();
    } catch (err) {
      addToast(err.message || 'Could not clear past cases.', 'error');
    } finally {
      setClearing(false);
    }
  };

  const handleDownloadPassed = async (caseId, evId) => {
    setDownloadingCaseId(caseId);
    try {
      await downloadPassedCaseReport(caseId, evId);
      addToast('Passed Case Report PDF downloaded.', 'success');
    } catch (err) {
      addToast(err.message || 'Could not download report.', 'error');
    } finally {
      setDownloadingCaseId(null);
    }
  };

  const renderStatus = (item) => {
    if (item.caseStatus === 'CLOSED_PASSED') {
      return <span className="badge badge-green">Passed - Won</span>;
    }
    if (item.caseStatus === 'CLOSED_FAILED') {
      return <span className="badge badge-red">Failed - Closed</span>;
    }
    if (!item.chain?.intact) {
      return <span className="badge badge-red">Broken at #{item.chain?.brokenAtSeq}</span>;
    }
    if (item.reviewStatus === 'EVIDENCE_FAILED') {
      return <span className="badge badge-red">Not Correct Evidence</span>;
    }
    if (item.gap?.isGap) {
      return <span className="badge badge-red">CUSTODY GAP</span>;
    }
    if (item.status === 'PENDING_ACK') {
      return <span className="badge badge-amber">Pending ACK</span>;
    }
    return <span className="badge badge-green">Verified</span>;
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">My Evidence</h1>
          <p className="page-subtitle">All evidence records linked to your cases and custody trail.</p>
        </div>
        <div className="page-actions">
          {closedCasesCount > 0 && (
            <button
              type="button"
              className="btn btn-danger-outline"
              disabled={clearing}
              onClick={handleClearHistory}
            >
              <Trash2 size={16} aria-hidden="true" />
              {clearing ? 'Clearing...' : `Clear Past Cases (${closedCasesCount})`}
            </button>
          )}
          <Link to="/evidence/upload" className="btn btn-primary">
            <UploadCloud size={17} aria-hidden="true" />
            Upload Evidence
          </Link>
        </div>
      </div>

      <div className="card">
        <div className="search-bar">
          <div className="input-wrap">
            <Search size={16} className="input-icon" aria-hidden="true" />
            <input
              type="search"
              className="input with-icon"
              placeholder="Search by file name, case title, or SHA-256..."
              aria-label="Search evidence"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Link to="/pending" className="btn btn-secondary">
            Pending ACKs
          </Link>
        </div>

        {loading && (
          <div className="state-box">
            <div className="spinner" aria-hidden="true" />
            <p>Loading evidence list...</p>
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

        {!loading && !error && filtered.length === 0 && (
          <div className="state-box">
            <FolderLock size={34} aria-hidden="true" />
            <h3>{query ? 'No matching evidence' : 'No evidence yet'}</h3>
            <p>
              {query
                ? 'Try a different search term.'
                : 'Create a case and upload a dummy file to record its SHA-256 hash.'}
            </p>
            {!query && (
              <Link to="/evidence/upload" className="btn btn-primary btn-sm">
                Upload Evidence
              </Link>
            )}
          </div>
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>File Name</th>
                  <th>Case</th>
                  <th>Holder</th>
                  <th>Status</th>
                  <th>Recorded</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.id}>
                    <td className="table-file">
                      <div>{item.fileName}</div>
                      <div className="mono field-hint">{item.sha256Prefix}...</div>
                    </td>
                    <td>{item.caseTitle}</td>
                    <td>
                      {item.holderName} <span className="badge badge-neutral">{item.holderRole}</span>
                    </td>
                    <td>{renderStatus(item)}</td>
                    <td>{formatShortTime(item.createdAt)}</td>
                    <td>
                      <div className="btn-row">
                        <Link to={`/evidence/${item.id}`} className="btn btn-secondary btn-sm">
                          <Eye size={14} aria-hidden="true" />
                          View
                        </Link>
                        {item.caseStatus === 'CLOSED_PASSED' && (
                          <button
                            type="button"
                            className="btn btn-success btn-sm"
                            disabled={downloadingCaseId === item.caseId}
                            onClick={() => handleDownloadPassed(item.caseId, item.id)}
                          >
                            <Download size={14} aria-hidden="true" />
                            Download Passed Case Report
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
