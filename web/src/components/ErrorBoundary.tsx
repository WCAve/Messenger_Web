/**
 * Safety net: when something can't be drawn (a message with impossible contents), only that part shows a
 * short note instead, not an empty page. Around every message, every chat in the list, and the whole app.
 */
import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}
