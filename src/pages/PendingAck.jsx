import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Clock, CheckCircle2, AlertTriangle, AlertCircle } from 'lucide-react';
import { apiRequest, formatShortTime } from '../api.js';
import { useToast } from '../components/Toast.jsx';

export function PendingAck() {
  const { addToast } = useToast();

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [ackingId, setAckingId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await apiRequest('/api/evidence/pending');
      setItems(data.pending || []);
    } catch (err) {
      setError(err.message || 'Could not load pending acknowledgements.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAck = async (id) => {
    setAckingId(id);
    try {
      await apiRequest(`/api/evidence/${id}/ack`, { method: 'POST' });
      addToast('Custody acknowledged and added to the hash chain.', 'success');
      await load();
    } catch (err) {
      addToast(err.message || 'Could not acknowledge this item.', 'error');
    } finally {
      setAckingId(null);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">
            <Clock size={24} aria-hidden="true" />
            Pending Acknowledgement
          </h1>
          <p className="page-subtitle">
            Only items transferred to you and awaiting your confirmation appear here.
          </p>
        </div>
        <Link to="/evidence" className="btn btn-secondary">
          View My Evidence
        </Link>
      </div>

      <div className="card">
        {loading && (
          <div className="state-box">
            <div className="spinner" aria-hidden="true" />
            <p>Checking incoming transfers...</p>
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

        {!loading && !error && items.length === 0 && (
          <div className="state-box">
            <CheckCircle2 size={34} aria-hidden="true" />
            <h3>No transfers awaiting you</h3>
            <p>You have no pending evidence acknowledgements right now.</p>
          </div>
        )}

        {!loading && !error && items.length > 0 && (
          <div className="list-stack">
            {items.map((item) => (
              <div
                key={item.id}
                className={`alert ${item.gap?.isGap ? 'alert-red' : 'alert-amber'}`}
              >
                <div className="alert-body">
                  {item.gap?.isGap ? (
                    <AlertTriangle size={20} aria-hidden="true" />
                  ) : (
                    <Clock size={20} aria-hidden="true" />
                  )}
                  <div>
                    <div className="list-row-title">
                      {item.fileName}{' '}
                      {item.gap?.isGap && <span className="badge badge-red">CUSTODY GAP</span>}
                    </div>
                    <div className="list-row-sub">
                      Case: {item.caseTitle} • From: {item.fromName} ({item.fromRole}) • Sent:{' '}
                      {formatShortTime(item.sentAt)}
                    </div>
                    <div className="mono field-hint">SHA-256: {item.sha256Prefix}...</div>
                  </div>
                </div>
                <div className="btn-row">
                  <Link to={`/evidence/${item.id}`} className="btn btn-secondary btn-sm">
                    Details
                  </Link>
                  <button
                    type="button"
                    className="btn btn-success btn-sm"
                    disabled={ackingId === item.id}
                    onClick={() => handleAck(item.id)}
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />
                    {ackingId === item.id ? 'Saving...' : 'Acknowledge'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
