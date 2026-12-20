import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeftRight, ArrowLeft, AlertCircle, UserCheck, ShieldAlert } from 'lucide-react';
import { apiRequest } from '../api.js';
import { useAuth } from '../components/AuthContext.jsx';
import { useToast } from '../components/Toast.jsx';

const FLOW_ROLES = ['INVESTIGATOR', 'LAWYER', 'LAB', 'COURT'];

export function TransferEvidence() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const { addToast } = useToast();

  const [evidence, setEvidence] = useState(null);
  const [policy, setPolicy] = useState({ recipients: [], nextAllowed: false, nextRole: null, prevRole: null });
  const [toUserId, setToUserId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [evRes, recRes] = await Promise.all([
        apiRequest(`/api/evidence/${id}`),
        apiRequest(`/api/evidence/${id}/recipients`),
      ]);
      setEvidence(evRes.evidence);
      const list = recRes.recipients || [];
      setPolicy({
        recipients: list,
        nextAllowed: Boolean(recRes.nextAllowed),
        nextRole: recRes.nextRole || null,
        prevRole: recRes.prevRole || null,
      });
      setToUserId((prev) => (prev && list.some((u) => u.id === prev) ? prev : list[0]?.id || ''));
    } catch (err) {
      setError(err.message || 'Could not load transfer details.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!toUserId) {
      setError('Select an allowed recipient.');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest(`/api/evidence/${id}/transfer`, {
        method: 'POST',
        body: JSON.stringify({ toUserId }),
      });
      addToast('Transfer initiated. Status is now Pending ACK.', 'success');
      navigate(`/evidence/${id}`, { replace: true });
    } catch (err) {
      setError(err.message || 'Could not transfer evidence.');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedUser = policy.recipients.find((u) => u.id === toUserId);
  const isFailedFlagged = evidence?.reviewStatus === 'EVIDENCE_FAILED';

  return (
    <div>
      <div className="workflow-chain" aria-label="Chain of custody flow">
        {FLOW_ROLES.map((r, idx) => (
          <span key={r} className="btn-row">
            <span className={`workflow-node ${user?.role === r ? 'current' : ''}`}>{r}</span>
            {idx < FLOW_ROLES.length - 1 && (
              <span className="stepper-arrow" aria-hidden="true">
                →
              </span>
            )}
          </span>
        ))}
      </div>

      <div className="page-header">
        <div>
          <h1 className="page-title">
            <ArrowLeftRight size={24} aria-hidden="true" />
            Transfer Evidence
          </h1>
          <p className="page-subtitle">
            Only the immediate next successor or immediate previous predecessor is shown to keep the
            workflow intact.
          </p>
        </div>
        <Link to={`/evidence/${id}`} className="btn btn-secondary">
          <ArrowLeft size={16} aria-hidden="true" />
          Back to Details
        </Link>
      </div>

      <div className="card">
        {loading && (
          <div className="state-box">
            <div className="spinner" aria-hidden="true" />
            <p>Loading allowed recipients...</p>
          </div>
        )}

        {!loading && error && !evidence && (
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

        {!loading && evidence && evidence.caseStatus !== 'OPEN' && (
          <div className="alert alert-red">
            <div className="alert-body">
              <ShieldAlert size={18} aria-hidden="true" />
              <span>This case is closed and cannot be transferred further.</span>
            </div>
            <Link to={`/evidence/${id}`} className="btn btn-secondary btn-sm">
              Return
            </Link>
          </div>
        )}

        {!loading && evidence && evidence.caseStatus === 'OPEN' && !evidence.canTransfer && (
          <div className="alert alert-amber">
            <div className="alert-body">
              <AlertCircle size={18} aria-hidden="true" />
              <span>
                Transfer is currently unavailable. Only the active holder with an eligible next or
                previous step can transfer.
              </span>
            </div>
            <Link to={`/evidence/${id}`} className="btn btn-secondary btn-sm">
              Return
            </Link>
          </div>
        )}

        {!loading && evidence && evidence.caseStatus === 'OPEN' && evidence.canTransfer && (
          <form onSubmit={handleSubmit} className="form-stack">
            {error && (
              <div className="alert alert-red" role="alert">
                <div className="alert-body">
                  <AlertCircle size={18} aria-hidden="true" />
                  <span>{error}</span>
                </div>
              </div>
            )}

            {isFailedFlagged && (
              <div className="alert alert-red" role="alert">
                <div className="alert-body">
                  <ShieldAlert size={19} aria-hidden="true" />
                  <div>
                    <strong>Not Correct Evidence — Return Only</strong>
                    <div>
                      Forward transfer to the next role is blocked. Select the previous predecessor
                      below to send this evidence back for review.
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="confirm-box">
              <div>
                <strong>File:</strong> {evidence.fileName}
              </div>
              <div>
                <strong>Case:</strong> {evidence.caseTitle}
              </div>
              <div className="mono field-hint mt-12">SHA-256: {evidence.sha256}</div>
            </div>

            {policy.recipients.length === 0 ? (
              <div className="state-box">
                <UserCheck size={32} aria-hidden="true" />
                <h3>No eligible recipient available</h3>
                <p>
                  {user?.role === 'COURT'
                    ? 'No previous LAB sender was recorded for this evidence.'
                    : `No registered user is available for the next step (${policy.nextRole || 'none'}).`}
                </p>
              </div>
            ) : (
              <>
                <div className="field">
                  <label htmlFor="transfer-recipient">Select Receiver (name and role)</label>
                  <select
                    id="transfer-recipient"
                    className="select"
                    required
                    disabled={submitting}
                    value={toUserId}
                    onChange={(e) => setToUserId(e.target.value)}
                  >
                    <option value="">Choose eligible user...</option>
                    {policy.recipients.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.direction === 'NEXT' ? 'Next step' : 'Previous step'}: {u.name} ({u.role})
                      </option>
                    ))}
                  </select>
                </div>

                {selectedUser && (
                  <div className={`alert ${selectedUser.direction === 'PREV' ? 'alert-amber' : 'alert-blue'}`}>
                    <div className="alert-body">
                      <ArrowLeftRight size={17} aria-hidden="true" />
                      <span>
                        Confirm{' '}
                        <strong>
                          {selectedUser.direction === 'PREV' ? 'return' : 'forward transfer'}
                        </strong>{' '}
                        to <strong>{selectedUser.name}</strong> ({selectedUser.role}). Status will
                        become <strong>Pending ACK</strong> until they acknowledge receipt.
                      </span>
                    </div>
                  </div>
                )}

                <div className="btn-row">
                  <button
                    type="submit"
                    className={`btn ${selectedUser?.direction === 'PREV' && isFailedFlagged ? 'btn-danger' : 'btn-primary'}`}
                    disabled={submitting || !toUserId}
                  >
                    <ArrowLeftRight size={17} aria-hidden="true" />
                    <span>
                      {submitting
                        ? 'Transferring...'
                        : selectedUser?.direction === 'PREV' && isFailedFlagged
                          ? 'Return Failed Evidence'
                          : 'Transfer Evidence'}
                    </span>
                  </button>
                  <Link to={`/evidence/${id}`} className="btn btn-secondary">
                    Cancel
                  </Link>
                </div>
              </>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
