import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './components/AuthContext.jsx';
import { ToastProvider } from './components/Toast.jsx';
import { Layout } from './components/Layout.jsx';
import { Landing } from './pages/Landing.jsx';
import { Login } from './pages/Login.jsx';
import { Signup } from './pages/Signup.jsx';
import { Dashboard } from './pages/Dashboard.jsx';
import { MyEvidence } from './pages/MyEvidence.jsx';
import { CreateCase } from './pages/CreateCase.jsx';
import { UploadEvidence } from './pages/UploadEvidence.jsx';
import { TransferEvidence } from './pages/TransferEvidence.jsx';
import { PendingAck } from './pages/PendingAck.jsx';
import { EvidenceDetails } from './pages/EvidenceDetails.jsx';
import { Verify } from './pages/Verify.jsx';
import { Certificate } from './pages/Certificate.jsx';

function ProtectedRoute({ children }) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="state-box">
        <div className="spinner" aria-hidden="true" />
        <p>Checking session...</p>
      </div>
    );
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <Layout>{children}</Layout>;
}

function GuestOnlyRoute({ children }) {
  const { user, loading } = useAuth();
  if (loading) {
    return (
      <div className="state-box">
        <div className="spinner" aria-hidden="true" />
        <p>Loading...</p>
      </div>
    );
  }
  if (user) {
    return <Navigate to="/dashboard" replace />;
  }
  return children;
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter basename={import.meta.env.BASE_URL}>
          <Routes>
            <Route path="/" element={<Landing />} />
            <Route
              path="/login"
              element={
                <GuestOnlyRoute>
                  <Login />
                </GuestOnlyRoute>
              }
            />
            <Route
              path="/signup"
              element={
                <GuestOnlyRoute>
                  <Signup />
                </GuestOnlyRoute>
              }
            />
            <Route path="/verify" element={<Verify />} />
            <Route path="/verify/:evidenceId" element={<Verify />} />

            <Route
              path="/dashboard"
              element={
                <ProtectedRoute>
                  <Dashboard />
                </ProtectedRoute>
              }
            />
            <Route
              path="/evidence"
              element={
                <ProtectedRoute>
                  <MyEvidence />
                </ProtectedRoute>
              }
            />
            <Route
              path="/evidence/upload"
              element={
                <ProtectedRoute>
                  <UploadEvidence />
                </ProtectedRoute>
              }
            />
            <Route
              path="/evidence/:id"
              element={
                <ProtectedRoute>
                  <EvidenceDetails />
                </ProtectedRoute>
              }
            />
            <Route
              path="/evidence/:id/transfer"
              element={
                <ProtectedRoute>
                  <TransferEvidence />
                </ProtectedRoute>
              }
            />
            <Route
              path="/evidence/:id/certificate"
              element={
                <ProtectedRoute>
                  <Certificate />
                </ProtectedRoute>
              }
            />
            <Route
              path="/cases/new"
              element={
                <ProtectedRoute>
                  <CreateCase />
                </ProtectedRoute>
              }
            />
            <Route
              path="/pending"
              element={
                <ProtectedRoute>
                  <PendingAck />
                </ProtectedRoute>
              }
            />

            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
