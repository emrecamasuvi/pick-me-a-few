declare global {
  namespace Express {
    interface Locals {
      reserveQuota: (units: number) => void;
    }

    /** The signed-in user as kept in the session. `accessToken` must never be sent to the browser. */
    interface User {
      id: string;
      displayName: string;
      email?: string | undefined;
      photo?: string | undefined;
      accessToken: string;
      /** When Google stops accepting `accessToken`, in milliseconds since the epoch. */
      accessTokenExpiresAt: number;
    }
  }
}

export {};
