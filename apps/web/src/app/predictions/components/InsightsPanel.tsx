'use client';

export function InsightsPanel({ insights }: { insights: string[] }) {
  if (insights.length === 0) return null;

  return (
    <div className="card-editorial" style={{ padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: '6px', backgroundColor: 'var(--bg-main)' }}>
      <h4 className="font-serif" style={{ fontSize: '14px', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
        Prediction notes
      </h4>
      <ul style={{ margin: 0, paddingLeft: '18px', display: 'flex', flexDirection: 'column', gap: '4px' }}>
        {insights.map(insight => (
          <li key={insight} style={{ fontSize: '12px', color: 'var(--text-secondary)', lineHeight: 1.4 }}>{insight}</li>
        ))}
      </ul>
    </div>
  );
}
