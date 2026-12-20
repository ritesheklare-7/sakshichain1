import { describe, expect, it } from 'vitest';
import {
  canonicalize,
  computeEntryHash,
  signEntryHash,
  verifyChain,
  maskName,
  timingSafeEqualHex,
  sha256Hex,
} from '../server/crypto.js';

const SECRET = 'test-hmac-secret-key-with-sufficient-length-32bytes';

describe('canonicalize', () => {
  it('sorts object keys deterministically regardless of insertion order', () => {
    const a = canonicalize({ b: 2, a: 1, c: { z: true, a: null } });
    const b = canonicalize({ c: { a: null, z: true }, a: 1, b: 2 });
    expect(a).toBe(b);
    expect(a).toBe('{"a":1,"b":2,"c":{"a":null,"z":true}}');
  });

  it('handles arrays and null values consistently', () => {
    expect(canonicalize({ arr: [{ y: 1, x: 2 }, null] })).toBe('{"arr":[{"x":2,"y":1},null]}');
  });
});

describe('hash chain and signatures', () => {
  const fileHash = sha256Hex('dummy-evidence-bytes');
  const buildSampleChain = () => {
    const evidenceId = '11111111-1111-4111-8111-111111111111';
    const ts1 = '2026-12-19T10:00:00.000Z';
    const h1 = computeEntryHash({
      evidence_id: evidenceId,
      seq: 1,
      action: 'UPLOAD',
      from: 'u1',
      to: null,
      file_sha256: fileHash,
      ts: ts1,
      prev_hash: 'GENESIS',
    });
    const e1 = {
      evidence_id: evidenceId,
      seq: 1,
      action: 'UPLOAD',
      from_user: 'u1',
      to_user: null,
      prev_hash: 'GENESIS',
      entry_hash: h1,
      sig: signEntryHash(h1, SECRET),
      ts: ts1,
    };

    const ts2 = '2026-12-19T10:05:00.000Z';
    const h2 = computeEntryHash({
      evidence_id: evidenceId,
      seq: 2,
      action: 'TRANSFER',
      from: 'u1',
      to: 'u2',
      file_sha256: fileHash,
      ts: ts2,
      prev_hash: h1,
    });
    const e2 = {
      evidence_id: evidenceId,
      seq: 2,
      action: 'TRANSFER',
      from_user: 'u1',
      to_user: 'u2',
      prev_hash: h1,
      entry_hash: h2,
      sig: signEntryHash(h2, SECRET),
      ts: ts2,
    };

    const ts3 = '2026-12-19T10:06:00.000Z';
    const h3 = computeEntryHash({
      evidence_id: evidenceId,
      seq: 3,
      action: 'ACK',
      from: 'u1',
      to: 'u2',
      file_sha256: fileHash,
      ts: ts3,
      prev_hash: h2,
    });
    const e3 = {
      evidence_id: evidenceId,
      seq: 3,
      action: 'ACK',
      from_user: 'u1',
      to_user: 'u2',
      prev_hash: h2,
      entry_hash: h3,
      sig: signEntryHash(h3, SECRET),
      ts: ts3,
    };

    return [e1, e2, e3];
  };

  it('verifies an intact chain', () => {
    const chain = buildSampleChain();
    const res = verifyChain(chain, fileHash, SECRET);
    expect(res.intact).toBe(true);
    expect(res.brokenAtSeq).toBeNull();
  });

  it('detects tampering at the exact first broken seq (timestamp changed)', () => {
    const chain = buildSampleChain();
    chain[1].ts = '2026-12-19T10:05:01.000Z';
    const res = verifyChain(chain, fileHash, SECRET);
    expect(res.intact).toBe(false);
    expect(res.brokenAtSeq).toBe(2);
  });

  it('detects invalid HMAC signature', () => {
    const chain = buildSampleChain();
    chain[2].sig = 'a'.repeat(64);
    const res = verifyChain(chain, fileHash, SECRET);
    expect(res.intact).toBe(false);
    expect(res.brokenAtSeq).toBe(3);
  });

  it('detects file hash mismatch against chain', () => {
    const chain = buildSampleChain();
    const wrongHash = sha256Hex('tampered-bytes');
    const res = verifyChain(chain, wrongHash, SECRET);
    expect(res.intact).toBe(false);
    expect(res.brokenAtSeq).toBe(1);
  });

  it('detects missing sequence entry', () => {
    const chain = buildSampleChain();
    chain.splice(1, 1);
    const res = verifyChain(chain, fileHash, SECRET);
    expect(res.intact).toBe(false);
    expect(res.brokenAtSeq).toBe(3);
  });

  it('rejects empty chain', () => {
    const res = verifyChain([], fileHash, SECRET);
    expect(res.intact).toBe(false);
    expect(res.brokenAtSeq).toBe(1);
  });
});

describe('helpers', () => {
  it('masks full names safely', () => {
    expect(maskName('Ritesh Eklare')).toBe('R. E.');
    expect(maskName('Meera Nair')).toBe('M. N.');
    expect(maskName('Single')).toBe('S.');
    expect(maskName('')).toBe('U.');
  });

  it('compares hex strings in constant time', () => {
    const h = sha256Hex('abc');
    expect(timingSafeEqualHex(h, h)).toBe(true);
    expect(timingSafeEqualHex(h, '0'.repeat(64))).toBe(false);
    expect(timingSafeEqualHex(h, 'not-hex')).toBe(false);
    expect(timingSafeEqualHex(h, h.slice(0, 10))).toBe(false);
  });
});
