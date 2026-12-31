import { useEffect } from 'react';
import { useOutletContext } from 'react-router';
import type { ApiError } from '../config/api';

export interface User {
  id: string;
  displayName: string;
  email?: string;
  photo?: string;
}

export interface AuthState {
  /** The signed-in user, or `null`. */
  user: User | null;
  isAuthenticated: boolean;
  publicPlaylistLookup: boolean;
}

/** Whether a user is signed in, as determined once by `Layout` for every page. */
export const useAuth = () => useOutletContext<AuthState>();

/** Leaves for the home page with a full reload, so no component keeps believing the user is signed in. */
export const leaveSignedOut = () => window.location.replace('/');

/**
 * Sends the browser home once the API reports that the session is gone
 * (never signed in, or Google's access token expired).
 * @returns whether that is happening, so the page can skip rendering the error
 */
export function useRedirectWhenSignedOut(error: ApiError | null): boolean {
  const signedOut = error?.status === 401;

  useEffect(() => {
    if (signedOut) leaveSignedOut();
  }, [signedOut]);

  return signedOut;
}
