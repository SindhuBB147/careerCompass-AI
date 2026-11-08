'use client';

import type { CounsellorBlock } from './types';
import type { CounsellorProfile, CounsellorProfileUpdate } from '../profile-options';
import { CollegePredictionsCard, ComparisonCard, ExamOverviewCard } from './AdmissionBlocks';
import { CareerOptionsCard, CostEstimateCard, RoadmapCard, ScholarshipsCard } from './PlanningBlocks';
import { NoticeCard, ProfileRequestCard, ProfileUpdateCard } from './ProfileBlocks';

/** What a card can do: ask the counsellor a follow-up, save profile facts, or open the profile panel. */
export interface BlockActions {
  ask: (question: string) => void;
  saveProfile: (update: CounsellorProfileUpdate) => Promise<void>;
  openProfile: () => void;
  profile?: CounsellorProfile | null;
}

interface Props {
  blocks: CounsellorBlock[];
  actions: BlockActions;
  /** Interactive cards (forms, save prompts) only act on the latest answer. */
  interactive: boolean;
}

export function ResultBlocks({ blocks, actions, interactive }: Props) {
  if (!blocks.length) return null;
  return (
    <div className="cc-blocks">
      {blocks.map((block, i) => {
        const key = `${block.type}-${i}`;
        switch (block.type) {
          case 'college_predictions': return <CollegePredictionsCard key={key} block={block} actions={actions} />;
          case 'college_comparison': return <ComparisonCard key={key} block={block} />;
          case 'exam_overview': return <ExamOverviewCard key={key} block={block} />;
          case 'scholarships': return <ScholarshipsCard key={key} block={block} />;
          case 'cost_estimate': return <CostEstimateCard key={key} block={block} />;
          case 'roadmap': return <RoadmapCard key={key} block={block} />;
          case 'career_options': return <CareerOptionsCard key={key} block={block} actions={actions} />;
          case 'profile_request': return interactive ? <ProfileRequestCard key={key} block={block} actions={actions} /> : null;
          case 'profile_update': return interactive ? <ProfileUpdateCard key={key} block={block} actions={actions} /> : null;
          case 'notice': return <NoticeCard key={key} block={block} />;
          default: return null;
        }
      })}
    </div>
  );
}
