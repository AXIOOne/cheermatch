import { useEffect, useRef, useState } from 'react';

// Server query objects may change on focus, reconnect or save. Only a new
// scoring context may hydrate editable state; locks still use live queries.
// `ready` must be false while the saved score is still being re-read, so a
// form never hydrates from a cached copy older than the last save.
// Returns true once the current context has been hydrated.
export function useScoreFormInitialization(scope: string | null, ready: boolean, initialize: () => void) {
  const initializedScope = useRef<string | null>(null);
  const [hydratedScope, setHydratedScope] = useState<string | null>(null);
  useEffect(() => {
    if (scope === null) {
      initializedScope.current = null;
      setHydratedScope(null);
      return;
    }
    if (!ready || initializedScope.current === scope) return;
    initializedScope.current = scope;
    initialize();
    setHydratedScope(scope);
  }, [scope, ready, initialize]);
  return scope !== null && hydratedScope === scope;
}
