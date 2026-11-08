'use client';

import {
  BarChart3, Building2, Compass, GraduationCap, Map as MapIcon, Scale, SlidersHorizontal, Sparkles, Wallet,
} from 'lucide-react';
import type { CounsellorProfile } from '../profile-options';

export interface QuickAction {
  id: string;
  label: string;
  desc: string;
  icon: typeof Compass;
  /** The question sent to the counsellor. The server asks for anything it still needs. */
  prompt: (profile: CounsellorProfile | null | undefined) => string;
}

function branchText(profile: CounsellorProfile | null | undefined): string {
  return profile?.preferredBranches?.length ? ` for ${profile.preferredBranches.slice(0, 2).join(' and ')}` : '';
}

export const QUICK_ACTIONS: QuickAction[] = [
  {
    id: 'chances', label: 'Check admission chances', desc: 'Your rank against verified cutoffs', icon: BarChart3,
    prompt: p => `What are my admission chances${branchText(p)}${p?.exam && p.rank ? ` with my ${p.exam} rank ${p.rank}` : ''}?`,
  },
  {
    id: 'colleges', label: 'Find suitable colleges', desc: 'Target, safer and reach options', icon: Building2,
    prompt: p => `Suggest suitable colleges${branchText(p)} for my rank${p?.preferredLocations?.length ? ` in ${p.preferredLocations[0]}` : ''}`,
  },
  {
    id: 'compare', label: 'Compare colleges', desc: 'Fees, placements, NIRF and fit', icon: Scale,
    prompt: () => 'Compare colleges for me',
  },
  {
    id: 'scholarships', label: 'Explore scholarships', desc: 'Matched to your profile', icon: GraduationCap,
    prompt: () => 'Which scholarships am I eligible for?',
  },
  {
    id: 'costs', label: 'Estimate education costs', desc: 'Tuition, hostel and loan needs', icon: Wallet,
    prompt: () => 'Estimate my total education cost',
  },
  {
    id: 'careers', label: 'Explore career options', desc: 'Paths that fit your interests', icon: Sparkles,
    prompt: () => 'Suggest career options based on my interests',
  },
  {
    id: 'roadmap', label: 'Build career roadmap', desc: 'Skills, projects, milestones', icon: MapIcon,
    prompt: p => (p?.careerGoal ? `Create a career roadmap for becoming a ${p.careerGoal}` : 'Build my career roadmap'),
  },
];

interface Props {
  onPick: (text: string) => void;
  profile?: CounsellorProfile | null;
  firstName?: string;
  onEditProfile?: () => void;
  disabled?: boolean;
}

function profileLine(profile: CounsellorProfile): string | null {
  const parts = [
    profile.exam && profile.rank ? `${profile.exam} rank ${profile.rank.toLocaleString('en-IN')}` : profile.exam,
    profile.category,
    profile.preferredBranches.slice(0, 2).join(', ') || null,
    profile.preferredLocations[0] ?? null,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export function WelcomeScreen({ onPick, profile, firstName, onEditProfile, disabled = false }: Props) {
  const line = profile ? profileLine(profile) : null;
  return (
    <div className="cc-welcome">
      <div className="cc-welcome-mark" aria-hidden="true">
        <Compass size={22} strokeWidth={1.7} />
      </div>
      {firstName && <p className="cc-welcome-eyebrow">Hello, {firstName}</p>}
      <h2 className="cc-welcome-title">How can I help with your admissions today?</h2>
      <p className="cc-welcome-text">
        Ask about colleges, cutoffs, scholarships, costs or careers. Answers use verified CareerCompass records and say so when data is missing.
      </p>

      {onEditProfile && (
        <div className="cc-welcome-profile">
          {line ? (
            <span>Personalised for <strong>{line}</strong></span>
          ) : (
            <span>Add your exam, rank and preferences for personalised answers.</span>
          )}
          <button type="button" className="cc-text-btn" onClick={onEditProfile}>
            <SlidersHorizontal size={14} aria-hidden="true" /> {line ? 'Edit' : 'Add details'}
          </button>
        </div>
      )}

      <div className="cc-quick-grid" role="group" aria-label="Quick actions">
        {QUICK_ACTIONS.map(action => {
          const Icon = action.icon;
          return (
            <button
              key={action.id}
              type="button"
              className="cc-quick"
              disabled={disabled}
              onClick={() => onPick(action.prompt(profile))}
            >
              <Icon size={17} strokeWidth={1.8} aria-hidden="true" className="cc-quick-icon" />
              <span className="cc-quick-text">
                <span className="cc-quick-label">{action.label}</span>
                <span className="cc-quick-desc">{action.desc}</span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
