import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
}

/**
 * One broken console page shows this instead of blanking the whole console.
 * The shell gives it the address as `key`, so another page starts clean.
 */
export class ConsoleErrorBoundary extends Component<
  Props,
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Console page failed", error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className="p-12 text-center bg-surface-container-lowest rounded shadow-sm max-w-xl mx-auto mt-8"
      >
        <span className="material-symbols-outlined text-error text-[40px] mb-2">
          error
        </span>
        <h1 className="font-headline-sm text-headline-sm text-on-surface mb-2">
          This page stopped working
        </h1>
        <p className="font-body-sm text-body-sm text-outline mb-4">
          The rest of the console still works. Try this page again, or open
          another one from the menu.
        </p>
        <button
          type="button"
          onClick={() => this.setState({ failed: false })}
          className="px-4 py-2 bg-primary text-on-primary font-label-sm text-label-sm rounded hover:bg-primary-container"
        >
          Try again
        </button>
      </div>
    );
  }
}
