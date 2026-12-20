import { apiRequest } from '../api.js';
import { generateCasePassedPdf } from './casePassedPdf.js';

export async function downloadPassedCaseReport(caseId, fallbackEvidenceId) {
  const data = await apiRequest(`/api/cases/${encodeURIComponent(caseId)}/passed-report`);
  const report = data.report;
  const verifyTarget = fallbackEvidenceId || report.evidence[0]?.id;
  const verifyUrl = verifyTarget
    ? `${window.location.origin}/verify/${verifyTarget}`
    : `${window.location.origin}/verify`;

  const pdfBytes = await generateCasePassedPdf(report, verifyUrl);
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const safeTitle = String(report.caseTitle || 'case')
    .replace(/[^a-z0-9._-]/gi, '_')
    .slice(0, 50);
  a.download = `SakshiChain_CASE_PASSED_${safeTitle}.pdf`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}
