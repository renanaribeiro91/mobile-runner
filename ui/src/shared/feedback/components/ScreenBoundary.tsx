import { Component, type ReactNode } from 'react';

/** One screen that fails to render shows a way back instead of blanking the whole window; the menu and the other screens keep working. */
export class ScreenBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    if (!this.state.failed) return this.props.children;
    return <div role="alert" className="notice" data-tone="warn">Esta tela parou por um erro inesperado. As sessões continuam rodando.{' '}
      <button type="button" className="link" onClick={() => this.setState({ failed: false })}>Recarregar a tela</button></div>;
  }
}
