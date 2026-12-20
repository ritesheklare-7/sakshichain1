import { useRef, useState } from 'react';
import { UploadCloud, FileText } from 'lucide-react';
import { formatBytes } from '../api.js';

export function DropZone({ file, onFileSelect, disabled = false, inputId = 'file-picker' }) {
  const inputRef = useRef(null);
  const [dragging, setDragging] = useState(false);

  const pickFile = (fileList) => {
    const f = fileList?.[0];
    if (f) onFileSelect(f);
  };

  return (
    <div
      className={`dropzone ${dragging ? 'dragging' : ''}`}
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-label="Drop a file here or press Enter to choose a file"
      onClick={() => {
        if (!disabled) inputRef.current?.click();
      }}
      onKeyDown={(e) => {
        if (!disabled && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        if (!disabled) pickFile(e.dataTransfer?.files);
      }}
    >
      <input
        id={inputId}
        ref={inputRef}
        type="file"
        className="sr-only"
        disabled={disabled}
        onChange={(e) => {
          pickFile(e.target.files);
          e.target.value = '';
        }}
      />
      <div className="dropzone-icon">
        <UploadCloud size={42} aria-hidden="true" />
      </div>
      <p className="dropzone-title">Drag and drop your file here</p>
      <p className="dropzone-hint">
        Max size: 100 MB. SHA-256 is computed in your browser — the file is never uploaded.
      </p>
      <span className="btn btn-primary btn-sm">Choose File</span>

      {file && (
        <div>
          <span className="dropzone-file">
            <FileText size={16} aria-hidden="true" />
            <span>
              {file.name} ({formatBytes(file.size)})
            </span>
          </span>
        </div>
      )}
    </div>
  );
}
