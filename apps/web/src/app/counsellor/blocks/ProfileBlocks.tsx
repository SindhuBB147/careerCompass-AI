'use client';

import { useId, useState } from 'react';
import { AlertTriangle, Check, Info, UserRound } from 'lucide-react';
import type { NoticeBlock, ProfileRequestBlock, ProfileUpdateBlock } from './types';
import { formatInr, formatRank } from './format';
import type { BlockActions } from './ResultBlocks';
import { BRANCH_OPTIONS, categoriesForExam, profileUpdateFromStated } from '../profile-options';

export function ProfileRequestCard({ block, actions, disabled }: { block: ProfileRequestBlock; actions: BlockActions; disabled?: boolean }) {
  const id = useId();
  const [exam, setExam] = useState(block.known.exam ?? actions.profile?.exam ?? 'KCET');
  const [rank, setRank] = useState(block.known.rank ?? '');
  const [category, setCategory] = useState(block.known.category ?? actions.profile?.category ?? '');
  const [branches, setBranches] = useState<string[]>(block.known.branches ? block.known.branches.split(', ') : []);
  const [location, setLocation] = useState(block.known.location ?? '');
  const [budget, setBudget] = useState('');
  const [college, setCollege] = useState('');
  const [save, setSave] = useState(true);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wants = (f: ProfileRequestBlock['fields'][number]) => block.fields.includes(f);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const rankNumber = Number(String(rank).replace(/[,\s]/g, ''));
    if (wants('rank') && (!Number.isInteger(rankNumber) || rankNumber < 1)) {
      setError('Enter your rank as a whole number, for example 5000.');
      return;
    }
    if (wants('college') && !college.trim()) {
      setError('Enter at least one college name.');
      return;
    }
    const facts: string[] = [];
    if (wants('rank') || wants('exam')) facts.push(`My ${exam} rank is ${rankNumber || rank}`);
    if (category) facts.push(`category ${category}`);
    if (wants('branches') && branches.length) facts.push(`preferred branch ${branches.join(', ')}`);
    if (wants('location') && location.trim()) facts.push(`location ${location.trim()}`);
    if (wants('budget') && budget) facts.push(`budget ₹${budget} per year`);

    if (save && (wants('rank') || wants('exam') || wants('category') || wants('branches') || wants('location') || wants('budget'))) {
      try {
        await actions.saveProfile(profileUpdateFromStated({
          exam, rank: rankNumber || undefined, category: category || undefined,
          branches: branches.length ? branches : undefined, location: location.trim() || undefined,
          budgetMax: budget ? Number(budget) : undefined,
        }));
      } catch {
        setError('Could not save to your profile — I\'ll still use these details in this chat.');
      }
    }
    setSubmitted(true);
    const question = wants('college') ? `${block.retryQuestion} — ${college.trim()}` : `${facts.join(', ')}. ${block.retryQuestion}`;
    actions.ask(question);
  };

  if (submitted) {
    return <p className="cc-inline-done"><Check size={14} aria-hidden="true" /> Details shared{save ? ' and saved to your profile' : ''}.</p>;
  }

  return (
    <form className="cc-card cc-form-card" onSubmit={submit} aria-label="Details the counsellor needs">
      <p className="cc-form-reason"><UserRound size={15} aria-hidden="true" /> {block.reason}</p>
      <div className="cc-form-grid">
        {wants('exam') || wants('rank') ? (
          <label className="cc-field">
            <span>Exam</span>
            <select value={exam} onChange={e => { setExam(e.target.value); setCategory(''); }}>
              <option value="KCET">KCET</option>
              <option value="COMEDK">COMEDK</option>
              <option value="NEET">NEET</option>
            </select>
          </label>
        ) : null}
        {wants('rank') && (
          <label className="cc-field">
            <span>Rank</span>
            <input inputMode="numeric" placeholder="e.g. 5000" value={rank} onChange={e => setRank(e.target.value)} required aria-describedby={`${id}-err`} />
          </label>
        )}
        {(wants('category') || wants('rank')) && (
          <label className="cc-field">
            <span>{exam === 'COMEDK' ? 'Seat type' : 'Category'} <em>(optional)</em></span>
            <select value={category} onChange={e => setCategory(e.target.value)}>
              <option value="">Not sure / GM</option>
              {categoriesForExam(exam).map(c => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
        )}
        {wants('location') && (
          <label className="cc-field">
            <span>Preferred location</span>
            <input placeholder="e.g. Bengaluru" value={location} onChange={e => setLocation(e.target.value)} />
          </label>
        )}
        {wants('budget') && (
          <label className="cc-field">
            <span>Budget per year (₹)</span>
            <input inputMode="numeric" placeholder="e.g. 200000" value={budget} onChange={e => setBudget(e.target.value.replace(/\D/g, ''))} />
          </label>
        )}
        {wants('college') && (
          <label className="cc-field cc-field-wide">
            <span>College name(s)</span>
            <input placeholder="e.g. RVCE, BMSCE, PESU" value={college} onChange={e => setCollege(e.target.value)} maxLength={200} />
          </label>
        )}
      </div>
      {wants('branches') && (
        <fieldset className="cc-chip-set">
          <legend>Preferred branches</legend>
          {BRANCH_OPTIONS.map(b => (
            <button
              key={b} type="button" className="cc-chip-toggle" aria-pressed={branches.includes(b)}
              onClick={() => setBranches(prev => (prev.includes(b) ? prev.filter(x => x !== b) : [...prev, b]))}
            >{b}</button>
          ))}
        </fieldset>
      )}
      {!wants('college') && (
        <label className="cc-check">
          <input type="checkbox" checked={save} onChange={e => setSave(e.target.checked)} /> Save to my profile for next time
        </label>
      )}
      {error && <p id={`${id}-err`} className="cc-form-error" role="alert">{error}</p>}
      <div className="cc-form-actions">
        <button type="submit" className="cc-primary-btn" disabled={disabled}>Continue</button>
        <button type="button" className="cc-text-btn" onClick={actions.openProfile}>Edit full profile</button>
      </div>
    </form>
  );
}

export function ProfileUpdateCard({ block, actions }: { block: ProfileUpdateBlock; actions: BlockActions }) {
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'dismissed' | 'error'>('idle');
  if (state === 'dismissed') return null;
  if (state === 'saved') return <p className="cc-inline-done"><Check size={14} aria-hidden="true" /> Saved to your profile.</p>;
  const u = block.updates;
  const chips = [
    u.exam && u.rank ? `${u.exam} rank ${formatRank(u.rank)}` : null,
    u.category ? `Category ${u.category}` : null,
    u.branches?.length ? u.branches.join(', ') : null,
    u.location ?? null,
    u.budgetMax ? `${formatInr(u.budgetMax)}/year` : null,
  ].filter(Boolean) as string[];
  return (
    <div className="cc-save-strip" role="group" aria-label="Save details to your profile">
      <span className="cc-save-text"><UserRound size={14} aria-hidden="true" /> Remember {chips.join(' · ')} in your profile?</span>
      <div className="cc-save-actions">
        <button
          type="button" className="cc-chip-btn" data-variant="primary" disabled={state === 'saving'}
          onClick={async () => {
            setState('saving');
            try {
              await actions.saveProfile(profileUpdateFromStated(u));
              setState('saved');
            } catch {
              setState('error');
            }
          }}
        >{state === 'saving' ? 'Saving…' : 'Save'}</button>
        <button type="button" className="cc-chip-btn" onClick={() => setState('dismissed')}>Not now</button>
      </div>
      {state === 'error' && <span className="cc-form-error" role="alert">Could not save. Try again from your profile.</span>}
    </div>
  );
}

export function NoticeCard({ block }: { block: NoticeBlock }) {
  const Icon = block.tone === 'warning' ? AlertTriangle : Info;
  return (
    <div className="cc-notice" data-tone={block.tone} role={block.tone === 'warning' ? 'alert' : 'note'}>
      <Icon size={16} aria-hidden="true" />
      <div><strong>{block.title}</strong><p>{block.text}</p></div>
    </div>
  );
}
