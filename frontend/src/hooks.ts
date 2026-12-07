import { useEffect, useRef, useState } from "react";
export function useAsync<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<Error>();
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const loaderRef = useRef(loader);
  useEffect(() => {
    loaderRef.current = loader;
  });
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(undefined);
    void loaderRef
      .current()
      .then((value) => {
        if (active) setData(value);
      })
      .catch((err: unknown) => {
        if (active)
          setError(
            err instanceof Error
              ? err
              : new Error("An unexpected service error occurred."),
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // The caller provides the explicit request identity, like useEffect dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);
  return {
    data,
    error,
    loading,
    retry: () => setAttempt((value) => value + 1),
  };
}
