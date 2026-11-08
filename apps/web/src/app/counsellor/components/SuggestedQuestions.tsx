'use client';

interface Props {
  questions: string[];
  onPick: (question: string) => void;
}

/** Contextual next steps for the latest answer. */
export function SuggestedQuestions({ questions, onPick }: Props) {
  if (questions.length === 0) return null;

  return (
    <div className="cc-followups" role="group" aria-label="Suggested next questions">
      <span className="cc-followups-label">Next steps</span>
      {questions.map(q => (
        <button key={q} type="button" onClick={() => onPick(q)} className="cc-followup">
          {q}
        </button>
      ))}
    </div>
  );
}
