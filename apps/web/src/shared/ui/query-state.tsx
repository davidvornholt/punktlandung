import { errorPanelClass, secondaryButtonClass } from './form-classes.ts';
import type { QueryState } from './query-state-model.ts';
import type { FocusedRetry } from './refresh-retry.ts';

export const LoadingHint = ({ text }: { readonly text: string }) => (
  <p aria-live="polite" className="text-ink-soft" role="status">
    {text}
  </p>
);

export const QueryError = ({
  text,
  onRetry,
}: {
  readonly text: string;
  readonly onRetry: FocusedRetry;
}) => (
  <div className={errorPanelClass} role="alert">
    <p>{text}</p>
    <button
      className={`${secondaryButtonClass} mt-3`}
      onClick={onRetry}
      type="button"
    >
      Erneut versuchen
    </button>
  </div>
);

export const ListQueryHints = ({
  errorText,
  isError,
  onRetry,
  pendingText,
  refreshErrorText,
  state,
}: {
  readonly errorText: string;
  readonly isError: boolean;
  readonly onRetry: FocusedRetry;
  readonly pendingText: string;
  readonly refreshErrorText: string;
  readonly state: QueryState;
}) => {
  if (state === 'pending') {
    return (
      <div className="mt-4">
        <LoadingHint text={pendingText} />
      </div>
    );
  }
  if (state === 'error' || isError) {
    return (
      <div className="mt-4">
        <QueryError
          onRetry={onRetry}
          text={state === 'error' ? errorText : refreshErrorText}
        />
      </div>
    );
  }
  return null;
};
