export const MAX_FILE_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB

function toHex(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);
  const out = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i += 1) {
    out[i] = bytes[i].toString(16).padStart(2, '0');
  }
  return out.join('');
}

export function validateSelectedFile(file) {
  if (!file) return 'Please choose a file first.';
  if (file.size === 0) return 'The selected file is empty. Choose a non-empty dummy file.';
  if (file.size > MAX_FILE_SIZE_BYTES) {
    return 'File is larger than the 100 MB limit. Please select a smaller file.';
  }
  return null;
}

export async function hashFileSha256(file, onProgress, flipOneByte = false) {
  const validationError = validateSelectedFile(file);
  if (validationError) throw new Error(validationError);

  if (typeof onProgress === 'function') onProgress(10);

  // Read file into memory in browser; never uploaded to server.
  const buffer = await file.arrayBuffer();
  if (typeof onProgress === 'function') onProgress(60);

  let dataToHash = buffer;
  if (flipOneByte) {
    const copy = new Uint8Array(buffer.slice(0));
    copy[0] = copy[0] ^ 0x01;
    dataToHash = copy.buffer;
  }

  const digest = await crypto.subtle.digest('SHA-256', dataToHash);
  if (typeof onProgress === 'function') onProgress(100);
  return toHex(digest);
}
