"use client";

import { useCallback, useEffect, useState } from "react";
import { loadMe, type MeLoadFailure } from "@/lib/load-me";

// The account a page gates on, in three states a page must tell apart
// (audit F1): still asking, answered (an account or a visitor), and not
// answered, which is neither. `retry` asks again in place.
export function useMe<T>() {
  const [state, setState] = useState<{ loading: boolean; me: T | null; error: MeLoadFailure | null }>({
    loading: true,
    me: null,
    error: null,
  });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void loadMe<T>(controller.signal).then((answer) => {
      if (controller.signal.aborted) {
        return;
      }
      setState("error" in answer ? { loading: false, me: null, error: answer.error } : { loading: false, me: answer.user, error: null });
    });
    return () => controller.abort();
  }, [attempt]);

  const retry = useCallback(() => {
    setState((current) => ({ ...current, loading: true }));
    setAttempt((count) => count + 1);
  }, []);
  // Sign-in, sign-out and a changed avatar are the page's own news.
  const setMe = useCallback((next: T | null | ((current: T | null) => T | null)) => {
    setState((current) => ({
      loading: false,
      error: null,
      me: typeof next === "function" ? (next as (current: T | null) => T | null)(current.me) : next,
    }));
  }, []);

  return { ...state, setMe, retry };
}
