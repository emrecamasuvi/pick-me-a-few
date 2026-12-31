import { useEffect, useState } from 'react';
import { apiFetch, ApiError, postJson } from '../config/api';

interface Settled<T> {
  /** The request this outcome belongs to. */
  key: string;
  data: T | null;
  error: ApiError | null;
}

export interface ApiState<T> {
  data: T | null;
  error: ApiError | null;
  loading: boolean;
}

/**
 * Loads `url`, POSTing `body` as JSON when one is given, and loads again
 * whenever either changes.
 *
 * Outcomes are stored together with the request they answer, so while a new
 * request is under way the UI shows "loading", never the previous answer.
 * Superseded requests (including React's development double-mount) are aborted.
 */
export function useApi<T>(url: string, body?: unknown): ApiState<T> {
  const serializedBody = body === undefined ? undefined : JSON.stringify(body);
  const key = `${url}\n${serializedBody ?? ''}`;
  const [settled, setSettled] = useState<Settled<T> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const request =
      serializedBody === undefined
        ? apiFetch<T>(url, { signal })
        : postJson<T>(url, JSON.parse(serializedBody), { signal });

    // An aborted request must not report anything, success included: its
    // outcome would replace the one of the request that superseded it.
    request.then(
      (data) => {
        if (!signal.aborted) setSettled({ key, data, error: null });
      },
      (error: unknown) => {
        if (signal.aborted) return;
        const apiError = error instanceof ApiError ? error : new ApiError('Something went wrong', 0);
        setSettled({ key, data: null, error: apiError });
      },
    );

    return () => controller.abort();
  }, [url, serializedBody, key]);

  const current = settled?.key === key ? settled : null;
  return { data: current?.data ?? null, error: current?.error ?? null, loading: current === null };
}
