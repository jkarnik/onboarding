import { Button } from '../../../../components/ui/Button'

export function WizardSuccess({
  name, scopeSummary, onOpenTaggingRules, onViewDashboard, onDone,
}: {
  name: string; scopeSummary: string
  onOpenTaggingRules: () => void; onViewDashboard: () => void; onDone: () => void
}) {
  return (
    <div data-testid="wizard-success" style={{ textAlign: 'center', padding: 16 }}>
      <div style={{ fontSize: 32, color: 'var(--green)' }}>✓</div>
      <h3>{name} connected</h3>
      <p style={{ color: 'var(--muted)' }}>Now monitoring {scopeSummary}.</p>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'center', marginTop: 16 }}>
        <Button variant="ghost" onClick={onOpenTaggingRules}>Set up tagging rules in Network management</Button>
        <Button variant="ghost" onClick={onViewDashboard}>View dashboard</Button>
        <Button onClick={onDone}>Done</Button>
      </div>
    </div>
  )
}
