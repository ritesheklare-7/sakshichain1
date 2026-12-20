import { Link } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';

export function Brand({ light = false, to = '/' }) {
  return (
    <Link to={to} className={`brand ${light ? 'brand-light' : ''}`}>
      <span className="brand-mark" aria-hidden="true">
        <ShieldCheck size={20} />
      </span>
      <span>
        Sakshi<span className="brand-accent">Chain</span>
      </span>
    </Link>
  );
}
