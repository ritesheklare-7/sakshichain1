import { z } from 'zod';

export const ROLES = ['INVESTIGATOR', 'LAWYER', 'LAB', 'COURT'];

const sha256Regex = /^[0-9a-f]{64}$/i;
const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB

export const safeFileNameSchema = z
  .string()
  .trim()
  .min(1, 'File name is required')
  .max(255, 'File name is too long')
  .refine(
    (name) => !name.includes('..') && !name.includes('/') && !name.includes('\\') && !name.includes('\0'),
    'Invalid file name'
  );

export const uuidSchema = z.string().trim().regex(uuidRegex, 'Invalid identifier');

export const signupSchema = z
  .object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(80, 'Name is too long'),
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(120),
    password: z
      .string()
      .min(8, 'Password must be at least 8 characters')
      .max(128, 'Password is too long'),
    role: z.enum(['INVESTIGATOR', 'LAWYER', 'LAB', 'COURT'], {
      message: 'Choose INVESTIGATOR, LAWYER, LAB, or COURT',
    }),
  })
  .strict();

export const loginSchema = z
  .object({
    email: z.string().trim().toLowerCase().email('Enter a valid email address').max(120),
    password: z.string().min(1, 'Password is required').max(128),
  })
  .strict();

export const createCaseSchema = z
  .object({
    title: z.string().trim().min(3, 'Case title must be at least 3 characters').max(120, 'Case title is too long'),
  })
  .strict();

export const uploadEvidenceSchema = z
  .object({
    caseId: uuidSchema,
    fileName: safeFileNameSchema,
    size: z
      .number()
      .int('File size must be an integer')
      .min(1, 'File cannot be empty')
      .max(MAX_FILE_SIZE_BYTES, 'File exceeds the 100 MB limit'),
    mime: z
      .string()
      .trim()
      .max(120)
      .transform((v) => (v && /^[a-z0-9!#$&^_.+-]+\/[a-z0-9!#$&^_.+-]+$/i.test(v) ? v.toLowerCase() : 'application/octet-stream')),
    sha256: z
      .string()
      .trim()
      .toLowerCase()
      .regex(sha256Regex, 'SHA-256 hash must be 64 hexadecimal characters'),
  })
  .strict();

export const transferEvidenceSchema = z
  .object({
    toUserId: uuidSchema,
  })
  .strict();

export const courtVerdictSchema = z
  .object({
    verdict: z.enum(['PASSED', 'FAILED'], {
      message: 'Verdict must be PASSED or FAILED',
    }),
  })
  .strict();

export const verifyHashSchema = z
  .object({
    sha256: z
      .string()
      .trim()
      .toLowerCase()
      .regex(sha256Regex, 'SHA-256 hash must be 64 hexadecimal characters'),
  })
  .strict();

export function sanitizeDisplayText(str) {
  return String(str ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
}
