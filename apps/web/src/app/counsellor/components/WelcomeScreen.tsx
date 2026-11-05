'use client';

import { Sparkles, GraduationCap, Building2, BarChart3, TrendingUp } from 'lucide-react';

const SUGGESTIONS = [
  {
    icon: GraduationCap,
    label: 'KCET vs COMEDK',
    desc: 'Understand how the two admission routes differ',
    prompt: 'Explain the difference between KCET and COMEDK.',
  },
  {
    icon: Building2,
    label: 'Closing ranks',
    desc: 'Learn how to read historical cutoff ranks',
    prompt: 'What does closing rank mean?',
  },
  {
    icon: BarChart3,
    label: 'Choose a branch',
    desc: 'Think through course interests and career paths',
    prompt: 'Which engineering branch should I choose?',
  },
  {
    icon: GraduationCap,
    label: 'CSE and ISE',
    desc: 'Compare two common computing courses',
    prompt: 'What is the difference between CSE and ISE?',
  },
  {
    icon: BarChart3,
    label: 'GM and KKR',
    desc: 'Understand the COMEDK seat-type labels',
    prompt: 'What is the difference between GM and KKR?',
  },
  {
    icon: TrendingUp,
    label: 'Software skills',
    desc: 'Get a practical starting point for learning',
    prompt: 'Which skills should I learn for software development?',
  },
];

export function WelcomeScreen({ onPick }: { onPick: (text: string) => void }) {
  return (
    <div className="chat-welcome">
      <div className="chat-welcome-mark" aria-hidden="true">
        <Sparkles size={28} style={{ flexShrink: 0 }} />
      </div>

      <h2 className="font-serif" style={{ fontSize: '26px', margin: 0, color: 'var(--text-primary)' }}>
        How can I help you with your career journey?
      </h2>

      <p className="text-body" style={{ maxWidth: '560px', margin: 0, color: 'var(--text-secondary)', fontSize: '15px' }}>
        Ask about KCET, COMEDK, branches, historical cutoffs, college choice, or career skills. College-specific cutoff details are shown only when verified records are available.
      </p>

      <div className="chat-suggestion-grid">
        {SUGGESTIONS.map(s => {
          const Icon = s.icon;
          return (
            <button
              key={s.label}
              type="button"
              className="card-editorial chat-suggestion-card"
              onClick={() => onPick(s.prompt)}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: '8px',
                padding: '18px 20px',
                textAlign: 'left',
                border: '1px solid var(--border-color)',
                borderRadius: '16px',
                backgroundColor: 'var(--card-bg, #ffffff)',
                cursor: 'pointer',
                transition: 'all 0.2s ease',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', width: '100%' }}>
                <span className="chat-suggestion-icon" style={{ color: 'var(--accent-blue)', display: 'flex', alignItems: 'center' }}>
                  <Icon size={18} style={{ flexShrink: 0 }} />
                </span>
                <span style={{ fontWeight: 600, fontSize: '14px', color: 'var(--text-primary)' }}>
                  {s.label}
                </span>
              </div>
              <span style={{ fontSize: '12px', color: 'var(--text-muted)', lineHeight: 1.4 }}>
                {s.desc}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
