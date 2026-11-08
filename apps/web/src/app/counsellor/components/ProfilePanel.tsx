'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Link from 'next/link';
import { Check, Loader2, X } from 'lucide-react';
import {
  BRANCH_OPTIONS, HORIZONTAL_RESERVATIONS, categoriesForExam, type CounsellorProfile, type CounsellorProfileUpdate,
} from '../profile-options';

interface Props {
  open: boolean;
  profile: CounsellorProfile | null;
  loading: boolean;
  onClose: () => void;
  onSave: (update: CounsellorProfileUpdate) => Promise<unknown>;
}

const splitList = (value: string) => value.split(',').map(v => v.trim()).filter(Boolean);

/**
 * Student details the counsellor personalises with. Saved to the same
 * profile fields onboarding uses — nothing here is counsellor-only.
 */
export function ProfilePanel({ open, profile, loading, onClose, onSave }: Props) {
  const id = useId();
  const [exam, setExam] = useState('KCET');
  const [rank, setRank] = useState('');
  const [examYear, setExamYear] = useState('');
  const [category, setCategory] = useState('');
  const [horizontal, setHorizontal] = useState<string[]>([]);
  const [branches, setBranches] = useState<string[]>([]);
  const [locations, setLocations] = useState('');
  const [budget, setBudget] = useState('');
  const [hostel, setHostel] = useState(false);
  const [income, setIncome] = useState('');
  const [interests, setInterests] = useState('');
  const [careerGoal, setCareerGoal] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [error, setError] = useState<string | null>(null);

  // Fill the form once per opening (not on every save, which would wipe the "Saved" state).
  const initializedRef = useRef(false);
  useEffect(() => {
    if (!open) { initializedRef.current = false; return; }
    if (!profile || initializedRef.current) return;
    initializedRef.current = true;
    setExam(profile.exam ?? 'KCET');
    setRank(profile.rank ? String(profile.rank) : '');
    setExamYear(profile.examYear ? String(profile.examYear) : '');
    setCategory(profile.category ?? '');
    setHorizontal(profile.horizontalReservations ?? []);
    setBranches(profile.preferredBranches ?? []);
    setLocations((profile.preferredLocations ?? []).join(', '));
    setBudget(profile.budgetMax ? String(profile.budgetMax) : '');
    setHostel(Boolean(profile.hostelRequired));
    setIncome(profile.familyIncomeAnnual ? String(profile.familyIncomeAnnual) : '');
    setInterests((profile.interests ?? []).join(', '));
    setCareerGoal(profile.careerGoal ?? '');
    setState('idle');
    setError(null);
  }, [open, profile]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const rankNumber = rank ? Number(rank) : undefined;
    if (rank && (!Number.isInteger(rankNumber) || rankNumber! < 1)) {
      setError('Rank must be a whole number.');
      return;
    }
    const update: CounsellorProfileUpdate = {
      exam,
      ...(rankNumber ? { rank: rankNumber } : {}),
      ...(examYear ? { examYear: Number(examYear) } : {}),
      category,
      horizontalReservations: exam === 'KCET' ? horizontal : [],
      preferredBranches: branches,
      preferredLocations: splitList(locations).slice(0, 6),
      ...(budget ? { budgetMax: Number(budget) } : {}),
      hostelRequired: hostel,
      ...(income ? { familyIncomeAnnual: Number(income) } : {}),
      interests: splitList(interests).slice(0, 10),
      careerGoal: careerGoal.trim(),
    };
    setState('saving');
    try {
      await onSave(update);
      setState('saved');
    } catch (err) {
      setState('error');
      setError(err instanceof Error ? err.message : 'Could not save your profile.');
    }
  };

  const categoryOptions = categoriesForExam(exam);

  return (
    <aside className="cc-profile" aria-labelledby={`${id}-title`}>
      <div className="cc-profile-head">
        <div>
          <h2 id={`${id}-title`} className="cc-profile-title">Your counselling profile</h2>
          <p className="cc-profile-sub">Used only to personalise your answers.</p>
        </div>
        <button type="button" className="cc-icon-btn" onClick={onClose} aria-label="Close profile">
          <X size={18} aria-hidden="true" />
        </button>
      </div>

      {loading && !profile ? (
        <p className="cc-profile-loading"><Loader2 size={16} className="cc-spin" aria-hidden="true" /> Loading your profile…</p>
      ) : (
        <form className="cc-profile-form" onSubmit={submit}>
          <fieldset className="cc-profile-section">
            <legend>Entrance exam</legend>
            <div className="cc-form-grid">
              <label className="cc-field">
                <span>Exam</span>
                <select value={exam} onChange={e => { setExam(e.target.value); setCategory(''); }}>
                  <option value="KCET">KCET</option>
                  <option value="COMEDK">COMEDK</option>
                  <option value="NEET">NEET</option>
                </select>
              </label>
              <label className="cc-field">
                <span>Rank</span>
                <input inputMode="numeric" value={rank} onChange={e => setRank(e.target.value.replace(/\D/g, ''))} placeholder="e.g. 5000" />
              </label>
              <label className="cc-field">
                <span>Exam year</span>
                <input inputMode="numeric" value={examYear} onChange={e => setExamYear(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="2026" />
              </label>
              <label className="cc-field">
                <span>{exam === 'COMEDK' ? 'Seat type' : 'Category'}</span>
                <select value={category} onChange={e => setCategory(e.target.value)}>
                  <option value="">Not set</option>
                  {categoryOptions.map(c => <option key={c} value={c}>{c}</option>)}
                </select>
              </label>
            </div>
            {exam === 'KCET' && (
              <div className="cc-check-row">
                {HORIZONTAL_RESERVATIONS.map(h => (
                  <label key={h} className="cc-check">
                    <input
                      type="checkbox"
                      checked={horizontal.includes(h)}
                      onChange={e => setHorizontal(prev => (e.target.checked ? [...prev.filter(x => x !== h), h].slice(-1) : prev.filter(x => x !== h)))}
                    /> {h}
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <fieldset className="cc-profile-section">
            <legend>Preferences</legend>
            <div className="cc-chip-set" role="group" aria-label="Preferred branches">
              {BRANCH_OPTIONS.map(b => (
                <button
                  key={b} type="button" className="cc-chip-toggle" aria-pressed={branches.includes(b)}
                  onClick={() => setBranches(prev => (prev.includes(b) ? prev.filter(x => x !== b) : [...prev, b]))}
                >{b}</button>
              ))}
            </div>
            <div className="cc-form-grid">
              <label className="cc-field cc-field-wide">
                <span>Preferred locations <em>(comma separated)</em></span>
                <input value={locations} onChange={e => setLocations(e.target.value)} placeholder="Bengaluru, Mysuru" />
              </label>
              <label className="cc-field">
                <span>Budget per year (₹)</span>
                <input inputMode="numeric" value={budget} onChange={e => setBudget(e.target.value.replace(/\D/g, ''))} placeholder="200000" />
              </label>
              <label className="cc-field">
                <span>Family income per year (₹)</span>
                <input inputMode="numeric" value={income} onChange={e => setIncome(e.target.value.replace(/\D/g, ''))} placeholder="For scholarships" />
              </label>
            </div>
            <label className="cc-check"><input type="checkbox" checked={hostel} onChange={e => setHostel(e.target.checked)} /> I need hostel accommodation</label>
          </fieldset>

          <fieldset className="cc-profile-section">
            <legend>Interests &amp; goals</legend>
            <label className="cc-field cc-field-wide">
              <span>Academic and career interests <em>(comma separated)</em></span>
              <input value={interests} onChange={e => setInterests(e.target.value)} placeholder="Programming, robotics, biology" />
            </label>
            <label className="cc-field cc-field-wide">
              <span>Long-term career goal</span>
              <input value={careerGoal} onChange={e => setCareerGoal(e.target.value)} maxLength={120} placeholder="e.g. Software Engineer" />
            </label>
          </fieldset>

          {error && <p className="cc-form-error" role="alert">{error}</p>}
          <div className="cc-profile-actions">
            <button type="submit" className="cc-primary-btn" disabled={state === 'saving'}>
              {state === 'saving' ? 'Saving…' : state === 'saved' ? <><Check size={15} aria-hidden="true" /> Saved</> : 'Save profile'}
            </button>
            <button type="button" className="cc-text-btn" onClick={onClose}>Close</button>
          </div>
          <p className="cc-profile-privacy">
            Stored in your CareerCompass profile and never shown to other users. Manage AI memory in{' '}
            <Link href="/profile/memory-privacy">Memory &amp; privacy</Link>.
          </p>
        </form>
      )}
    </aside>
  );
}
