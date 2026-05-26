interface PlanSectionProps {
  value: string;
  isEditable: boolean;
  isEmpty: boolean;
  onChange: (v: string) => void;
}

export function PlanSection({ value, isEditable, isEmpty, onChange }: PlanSectionProps) {
  return (
    <div className="plan-section">
      <div className="section-label">Implementation Plan</div>
      <textarea
        id="plan-text"
        className={`plan-text${isEmpty ? ' empty' : ''}`}
        value={value}
        readOnly={!isEditable}
        spellCheck={false}
        onChange={e => onChange(e.target.value)}
      />
    </div>
  );
}
