import type { ReactNode } from 'react';

const ICONS: Record<string, ReactNode> = {
  orders: (<><path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" /><rect x="8" y="2" width="8" height="4" rx="1" /></>),
  drinks: (<><path d="M18 8h1a4 4 0 0 1 0 8h-1" /><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" /><line x1="6" y1="1" x2="6" y2="4" /><line x1="10" y1="1" x2="10" y2="4" /><line x1="14" y1="1" x2="14" y2="4" /></>),
  tickets: (<><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z" /><line x1="7" y1="7" x2="7.01" y2="7" /></>),
  cancelled: (<><circle cx="12" cy="12" r="10" /><line x1="15" y1="9" x2="9" y2="15" /><line x1="9" y1="9" x2="15" y2="15" /></>),
  scale: (<><line x1="12" y1="3" x2="12" y2="21" /><path d="M5 7h14" /><path d="M5 7l-3 8a3 3 0 0 0 6 0z" /><path d="M19 7l-3 8a3 3 0 0 0 6 0z" /></>),
  clock: (<><circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" /></>),
};

export function Kpi(props: { label: string; value: string; icon: string; tint: string; tone?: 'warn' | 'bad' | 'good'; sub?: string }) {
  return (
    <div className={`kpi ${props.tone ?? ''}`}>
      <div className="kpi-top">
        <span className="kpi-label">{props.label}</span>
        <span className={`kpi-icon tint-${props.tint}`}>
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {ICONS[props.icon]}
          </svg>
        </span>
      </div>
      <span className="kpi-value">{props.value}</span>
      {props.sub && <span className="kpi-sub">{props.sub}</span>}
    </div>
  );
}

