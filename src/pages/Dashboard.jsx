import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  FolderLock,
  Clock,
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  UploadCloud,
  CheckCircle2,
  ArrowRight,
  AlertCircle,
} from 'lucide-react';
import { apiRequest, formatShortTime } from '../api.js';
import { useAuth } from '../components/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';

export function Dashboard() {
  const { user } = useAuth();
  const { addToast } = useToast();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ackingId, setAckingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await apiRequest('/api/evidence/dashboard');
      setData(res);
    } catch (err) {
      setError(err.message || 'Could not load dashboard.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAck = async (evidenceId) => {
    setAckingId(evidenceId);
    try {
      await apiRequest(`/api/evidence/${evidenceId}/ack`, { method: 'POST' });
      addToast('Evidence receipt acknowledged and logged.', 'success');
      await load();
    } catch (err) {
      addToast(err.message || 'Could not acknowledge transfer.', 'error');
    } finally {
      setAckingId(null);
    }
  };

  const hasAlerts = data && (data.stats.custodyGapCount > 0 || data.stats.brokenChainCount > 0 || data.alerts.length > 0);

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
          <h1 className="page-title">Dashboard</h1>
          <p className="page-subtitle">Welcome back, {user?.name || 'User'}.</p>
        </div>
        <div className="page-actions">
          <Link to="/evidence/upload" className="btn btn-primary">
            <UploadCloud size={17} aria-hidden="true" />
            Upload Evidence
          </Link>
        </div>
      </div>

      {loading && (
        <div className="card state-box">
          <div className="spinner" aria-hidden="true" />
          <p>Loading your dashboard...</p>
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

      {!loading && !error && data && (
        <>
          <div className="stats-grid">
            <Link to="/evidence" className="stat-card">
              <span className="stat-icon stat-icon-blue">
                <FolderLock size={22} aria-hidden="true" />
              </span>
              <div>
                <div className="stat-label">My Evidence</div>
                <div className="stat-value">{data.stats.myEvidenceCount}</div>
              </div>
            </Link>

            <Link to="/pending" className="stat-card">
              <span className="stat-icon stat-icon-amber">
                <Clock size={22} aria-hidden="true" />
              </span>
              <div>
                <div className="stat-label">Pending ACKs</div>
                <div className="stat-value">{data.stats.pendingAcksCount}</div>
              </div>
            </Link>

            <div className="stat-card">
              <span className={`stat-icon ${hasAlerts ? 'stat-icon-red' : 'stat-icon-green'}`}>
                {hasAlerts ? (
                  <ShieldAlert size={22} aria-hidden="true" />
                ) : (
                  <ShieldCheck size={22} aria-hidden="true" />
                )}
              </span>
              <div>
                <div className="stat-label">Chain Status</div>
                <div className="stat-value">
                  {hasAlerts ? `${data.alerts.length} Alert${data.alerts.length === 1 ? '' : 's'}` : 'All Good'}
                </div>
              </div>
            </div>
          </div>

          {data.alerts.length > 0 && (
            <div className="mb-16">
              {data.alerts.map((alert) => (
                <div
                  key={`${alert.type}-${alert.evidenceId}`}
                  className="alert alert-red"
                  role="alert"
                >
                  <div className="alert-body">
                    <AlertTriangle size={19} aria-hidden="true" />
                    <div>
                      <strong>
                        {alert.type === 'CUSTODY_GAP'
                          ? 'CUSTODY GAP'
                          : alert.type === 'EVIDENCE_FAILED'
                            ? 'NOT CORRECT EVIDENCE'
                            : `BROKEN AT ENTRY #${alert.brokenAtSeq}`}
                      </strong>
                      <div>
                        {alert.caseTitle} — {alert.fileName}: {alert.message}
                      </div>
                    </div>
                  </div>
                  <Link to={`/evidence/${alert.evidenceId}`} className="btn btn-danger-outline btn-sm">
                    View Details
                    <ArrowRight size={14} aria-hidden="true" />
                  </Link>
                </div>
              ))}
            </div>
          )}

          <div className="dash-grid">
            <section className="card">
              <div className="page-header">
                <h2 className="card-title">Recent Activity</h2>
                <Link to="/evidence" className="btn btn-secondary btn-sm">
                  View All
                </Link>
              </div>

              {data.recentActivity.length === 0 ? (
                <div className="state-box">
                  <FolderLock size={30} aria-hidden="true" />
                  <h3>No activity yet</h3>
                  <p>Create a case and upload your first dummy file to start a hash chain.</p>
                  <Link to="/cases/new" className="btn btn-primary btn-sm">
                    Create Case
                  </Link>
                </div>
              ) : (
                <div className="list-stack">
                  {data.recentActivity.map((item) => (
                    <div key={item.id} className="list-row">
                      <div className="list-row-main">
                        <div className="list-row-title">
                          <span
                            className={`badge ${
                              item.action === 'ACK'
                                ? 'badge-green'
                                : item.action === 'TRANSFER'
                                  ? 'badge-amber'
                                  : 'badge-blue'
                            }`}
                          >
                            {item.action}
                          </span>{' '}
                          {item.fileName}
                        </div>
                        <div className="list-row-sub">
                          {item.caseTitle} • Hash {item.hashPrefix}... • {formatShortTime(item.ts)}
                        </div>
                      </div>
                      <Link to={`/evidence/${item.evidenceId}`} className="btn btn-secondary btn-sm">
                        View
                      </Link>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="card">
              <div className="page-header">
                <h2 className="card-title">Awaiting My ACK</h2>
                <Link to="/pending" className="btn btn-secondary btn-sm">
                  Open List
                </Link>
              </div>

              {data.pendingAcks.length === 0 ? (
                <div className="state-box">
                  <CheckCircle2 size={30} aria-hidden="true" />
                  <h3>Nothing awaiting you</h3>
                  <p>Incoming transfers requiring your acknowledgement will appear here.</p>
                </div>
              ) : (
                <div className="list-stack">
                  {data.pendingAcks.map((item) => (
                    <div key={item.id} className="list-row">
                      <div className="list-row-main">
                        <div className="list-row-title">
                          {item.fileName}{' '}
                          {item.gap?.isGap && <span className="badge badge-red">CUSTODY GAP</span>}
                        </div>
                        <div className="list-row-sub">
                          From {item.fromName} ({item.fromRole}) • {item.caseTitle}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-success btn-sm"
                        disabled={ackingId === item.id}
                        onClick={() => handleAck(item.id)}
                      >
                        {ackingId === item.id ? 'Saving...' : 'Acknowledge'}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
