import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  /** For a part of a page. The default takes over the whole page. */
  fallback?: ReactNode;
}

/** Shown if a page breaks, or if part of it can't be downloaded. */
export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.props.fallback) return this.props.fallback;
    return (
      <div role="alert" className="max-w-2xl">
        <h1 className="text-3xl font-bold">This page stopped working</h1>
        <p className="mt-3 text-lg">Reload it to try again. Your saved homes are still here.</p>
        <div className="mt-5 flex flex-wrap gap-3">
          <button type="button" className="btn-primary" onClick={() => window.location.reload()}>
            Reload
          </button>
          <a href="/" className="btn-secondary">
            Start a new search
          </a>
        </div>
      </div>
    );
  }
}
