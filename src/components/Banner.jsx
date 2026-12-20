import { AlertTriangle } from 'lucide-react';

export function Banner() {
  return (
    <div className="demo-banner" role="banner">
      <AlertTriangle size={15} aria-hidden="true" />
      <span>Demo only. Use dummy files, never real evidence.</span>
    </div>
  );
}
