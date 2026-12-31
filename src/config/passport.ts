import passport from 'passport';
import {
  Strategy,
  type GoogleCallbackParameters,
  type Profile,
  type StrategyOptions,
  type VerifyCallback,
} from 'passport-google-oauth20';
import type { AppConfig } from './env.ts';

/**
 * `youtube` (not `youtube.readonly`) because saving a blend creates a playlist
 * in the user's account.
 */
export const GOOGLE_SCOPES = ['profile', 'email', 'https://www.googleapis.com/auth/youtube'];

export const GOOGLE_CALLBACK_PATH = '/api/auth/google/callback';

/** Where Google's OAuth endpoints live. Only tests point these somewhere else. */
export type GoogleEndpoints = Pick<StrategyOptions, 'authorizationURL' | 'tokenURL' | 'userProfileURL'>;

type Verify = (
  accessToken: string,
  refreshToken: string,
  params: GoogleCallbackParameters,
  profile: Profile,
  done: VerifyCallback,
) => void;

/** What Google's access tokens last, for the case that a token response does not say. */
const DEFAULT_TOKEN_LIFETIME_S = 3600;

/**
 * The stock strategy, except that it requests the profile with the access token
 * in an `Authorization` header. By default the token goes into the URL's query
 * string, which is exactly where proxies and access logs record it.
 */
class GoogleStrategy extends Strategy {
  constructor(options: StrategyOptions, verify: Verify) {
    super(options, verify);
    this._oauth2.useAuthorizationHeaderforGET(true);
  }
}

/** A passport instance of its own for each app, so nothing is shared through the module-wide default. */
export function createPassport(config: AppConfig, endpoints: GoogleEndpoints = {}): passport.Authenticator {
  const authenticator = new passport.Passport();

  authenticator.use(
    new GoogleStrategy(
      {
        ...endpoints,
        clientID: config.googleClientId,
        clientSecret: config.googleClientSecret,
        callbackURL: `${config.serverUrl}${GOOGLE_CALLBACK_PATH}`,
        scope: GOOGLE_SCOPES,
        // Ties the callback to the session that started the login (OAuth CSRF protection).
        state: true,
      },
      (accessToken, _refreshToken, params, profile, done) => {
        const lifetime = params.expires_in > 0 ? params.expires_in : DEFAULT_TOKEN_LIFETIME_S;
        done(null, {
          id: profile.id,
          displayName: profile.displayName,
          email: profile.emails?.[0]?.value,
          photo: profile.photos?.[0]?.value,
          accessToken,
          accessTokenExpiresAt: Date.now() + lifetime * 1000,
        });
      },
    ),
  );

  // The whole user lives in the server-side session; there is no database to look it up from.
  authenticator.serializeUser((user, done) => done(null, user));
  // There is no refresh token, so a user whose access token ran out is signed
  // out. Checking here spares every route a call that YouTube would refuse.
  authenticator.deserializeUser((user: Express.User, done) =>
    done(null, user.accessTokenExpiresAt > Date.now() ? user : false),
  );

  return authenticator;
}
