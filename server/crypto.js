import crypto from 'node:crypto';

export function canonicalize(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) {
    return '[' + value.map((item) => canonicalize(item)).join(',') + ']';
  }
  const keys = Object.keys(value).sort();
  return (
    '{' +
    keys
      .map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`)
      .join(',') +
    '}'
  );
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hmacSha256Hex(message, secret) {
  return crypto.createHmac('sha256', secret).update(message).digest('hex');
}

export function timingSafeEqualHex(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (a.length !== b.length || a.length % 2 !== 0) return false;
  if (!/^[0-9a-f]+$/i.test(a) || !/^[0-9a-f]+$/i.test(b)) return false;
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function buildCustodyPayload({
  evidence_id,
  seq,
  action,
  from,
  to,
  file_sha256,
  ts,
  prev_hash,
}) {
  return {
    evidence_id,
    seq,
    action,
    from: from ?? null,
    to: to ?? null,
    file_sha256,
    ts,
    prev_hash,
  };
}

export function computeEntryHash(payload) {
  return sha256Hex(canonicalize(buildCustodyPayload(payload)));
}

export function signEntryHash(entryHash, secret) {
  return hmacSha256Hex(entryHash, secret);
}

export function verifyChain(entries, fileSha256, secret) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { intact: false, brokenAtSeq: 1, reason: 'Empty custody log' };
  }

  let expectedPrev = 'GENESIS';
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const expectedSeq = i + 1;

    if (entry.seq !== expectedSeq) {
      return { intact: false, brokenAtSeq: entry.seq ?? expectedSeq, reason: 'Sequence mismatch' };
    }
    if (entry.prev_hash !== expectedPrev) {
      return { intact: false, brokenAtSeq: entry.seq, reason: 'Previous hash link broken' };
    }

    const recomputedHash = computeEntryHash({
      evidence_id: entry.evidence_id,
      seq: entry.seq,
      action: entry.action,
      from: entry.from_user ?? entry.from ?? null,
      to: entry.to_user ?? entry.to ?? null,
      file_sha256: fileSha256,
      ts: entry.ts,
      prev_hash: entry.prev_hash,
    });

    if (!timingSafeEqualHex(recomputedHash, entry.entry_hash)) {
      return { intact: false, brokenAtSeq: entry.seq, reason: 'Entry hash mismatch' };
    }

    const expectedSig = signEntryHash(entry.entry_hash, secret);
    if (!timingSafeEqualHex(expectedSig, entry.sig)) {
      return { intact: false, brokenAtSeq: entry.seq, reason: 'Signature verification failed' };
    }

    expectedPrev = entry.entry_hash;
  }

  return { intact: true, brokenAtSeq: null, reason: null };
}

export function maskName(fullName) {
  if (typeof fullName !== 'string') return 'U.';
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U.';
  return parts.map((p) => `${p[0].toUpperCase()}.`).join(' ');
}

export function hashPrefix(hash, len = 10) {
  if (typeof hash !== 'string') return '';
  return hash.slice(0, len);
}
