import { Component, type ReactNode } from 'react'
import { Button } from '../components/ui/Button'
import { allDemoSections } from './registry'

interface Props {
  children: ReactNode
}

interface State {
  failed: boolean
}

// Catches a screen that throws while it renders and offers a way back, instead of leaving a blank
// app. App.tsx wraps only the routes in it, so the Demo controls stay mounted: a demo saved by an
// older version of the mocks can crash a screen, and the presenter still has to reach a reset.
export class AppErrorBoundary extends Component<Props, State> {
  state: State = { failed: false }

  static getDerivedStateFromError(): State {
    return { failed: true }
  }

  // Shows the children again. If they still throw, the fallback comes straight back.
  private clearError = () => this.setState({ failed: false })

  // The same reset as the Demo controls panel: every feature clears its saved state.
  private resetDemo = () => {
    allDemoSections.forEach((section) => section.reset())
    this.clearError()
  }

  render() {
    if (!this.state.failed) return this.props.children

    return (
      <div style={{ maxWidth: 640 }}>
        <h1 style={{ margin: '0 0 8px' }}>Something went wrong on this screen</h1>
        <p style={{ margin: '0 0 20px', color: 'var(--muted)' }}>
          The demo data may be from an older version of these mocks.
        </p>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button onClick={this.resetDemo}>Reset demo to empty</Button>
          <Button variant="ghost" onClick={this.clearError}>Try again</Button>
        </div>
      </div>
    )
  }
}
