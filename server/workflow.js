export const ROLE_ORDER = ['INVESTIGATOR', 'LAWYER', 'LAB', 'COURT'];

export const NEXT_ROLE = {
  INVESTIGATOR: 'LAWYER',
  LAWYER: 'LAB',
  LAB: 'COURT',
  COURT: null,
};

export const PREV_ROLE = {
  INVESTIGATOR: null,
  LAWYER: 'INVESTIGATOR',
  LAB: 'LAWYER',
  COURT: 'LAB',
};

/**
 * Find the immediate predecessor user from whom the evidence came
 * into the current holder's hands (matching the expected previous role).
 */
export function findImmediatePredecessorId(entries, holderRole) {
  const prevRole = PREV_ROLE[holderRole];
  if (!prevRole) return null;

  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const e = entries[i];
    if (e.action === 'TRANSFER' && e.from_role === prevRole && e.from_user) {
      return e.from_user;
    }
  }
  return null;
}

/**
 * Compute allowed transfer recipients for a given evidence item and current holder.
 *
 * Rules:
 * - If case is closed (CLOSED_FAILED / CLOSED_PASSED): no transfers allowed.
 * - INVESTIGATOR: all LAWYER users only (no predecessor).
 * - LAWYER:
 *     - if review_status === 'EVIDENCE_FAILED': predecessor INVESTIGATOR only (or all INVESTIGATORs if unknown). CANNOT send forward to LAB.
 *     - otherwise: all LAB users + predecessor INVESTIGATOR (or all INVESTIGATORs if unknown).
 * - LAB:
 *     - if review_status === 'EVIDENCE_FAILED': predecessor LAWYER only. CANNOT send forward to COURT.
 *     - otherwise: all COURT users + predecessor LAWYER.
 * - COURT:
 *     - predecessor LAB only (no successor).
 */
export function getAllowedRecipients(db, evidence, entries, holderUser) {
  if (!evidence || evidence.case_status !== 'OPEN') {
    return { recipients: [], nextAllowed: false, prevRole: null, nextRole: null };
  }

  const role = holderUser.role;
  const nextRole = NEXT_ROLE[role];
  const prevRole = PREV_ROLE[role];
  const isFailed = evidence.review_status === 'EVIDENCE_FAILED';
  const nextAllowed = Boolean(nextRole) && !isFailed;

  const predecessorId = findImmediatePredecessorId(entries, role);
  const byRoleStmt = db.prepare('SELECT id, name, role FROM users WHERE role = ? AND id != ? ORDER BY name ASC');
  const byIdStmt = db.prepare('SELECT id, name, role FROM users WHERE id = ? AND id != ?');

  const recipients = [];
  const seen = new Set();
  const pushUnique = (u, direction) => {
    if (!u || seen.has(u.id)) return;
    seen.add(u.id);
    recipients.push({
      id: u.id,
      name: u.name,
      role: u.role,
      direction, // 'NEXT' | 'PREV'
    });
  };

  if (role === 'INVESTIGATOR') {
    // Investigators always send forward to any LAWYER
    for (const u of byRoleStmt.all('LAWYER', holderUser.id)) {
      pushUnique(u, 'NEXT');
    }
    return { recipients, nextAllowed: true, prevRole: null, nextRole: 'LAWYER' };
  }

  if (role === 'LAWYER') {
    if (nextAllowed) {
      for (const u of byRoleStmt.all('LAB', holderUser.id)) {
        pushUnique(u, 'NEXT');
      }
    }
    if (predecessorId) {
      pushUnique(byIdStmt.get(predecessorId, holderUser.id), 'PREV');
    } else {
      for (const u of byRoleStmt.all('INVESTIGATOR', holderUser.id)) {
        pushUnique(u, 'PREV');
      }
    }
    return { recipients, nextAllowed, prevRole, nextRole };
  }

  if (role === 'LAB') {
    if (nextAllowed) {
      for (const u of byRoleStmt.all('COURT', holderUser.id)) {
        pushUnique(u, 'NEXT');
      }
    }
    if (predecessorId) {
      pushUnique(byIdStmt.get(predecessorId, holderUser.id), 'PREV');
    } else {
      for (const u of byRoleStmt.all('LAWYER', holderUser.id)) {
        pushUnique(u, 'PREV');
      }
    }
    return { recipients, nextAllowed, prevRole, nextRole };
  }

  if (role === 'COURT') {
    // Court has NO successor — ONLY the particular LAB from which the file came
    if (predecessorId) {
      pushUnique(byIdStmt.get(predecessorId, holderUser.id), 'PREV');
    }
    return { recipients, nextAllowed: false, prevRole, nextRole: null };
  }

  return { recipients: [], nextAllowed: false, prevRole: null, nextRole: null };
}
