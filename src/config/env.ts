import { randomBytes } from 'node:crypto';

export interface AppConfig {
  isProduction: boolean;
  port: number;
  /** How many reverse proxies sit in front of the API. Their `X-Forwarded-*` headers are trusted. */
  trustProxy: number;
  /** Public origin of this API. Google redirects back to it after login. */
  serverUrl: string;
  /** Origin of the web app: the only origin allowed by CORS, and where login redirects land. */
  frontendUrl: string;
  sessionSecret: string;
  googleClientId: string;
  googleClientSecret: string;
  /** Only needed to show public playlists to visitors who are not signed in. */
  youtubeApiKey: string | undefined;
  youtubeDailyBudget: number;
}

const DEFAULT_PORT = 5001;

/** An `http(s)` URL without query or fragment, or an error that names the variable. */
function parseUrl(name: string, value: string): URL {
  const url = URL.canParse(value) ? new URL(value) : undefined;
  if (!url || !/^https?:$/.test(url.protocol) || url.search || url.hash || url.username || url.password) {
    throw new Error(`${name} must be a plain http or https URL, such as https://app.example.com.`);
  }
  return url;
}

/**
 * The origin exactly as browsers send it in the `Origin` header (lower case,
 * no default port), because CORS and the cross-site check compare it literally.
 */
function parseOrigin(name: string, value: string): string {
  const url = parseUrl(name, value);
  if (url.pathname !== '/') {
    throw new Error(`${name} must be an origin without a path, such as https://app.example.com.`);
  }
  return url.origin;
}

/** Like an origin, but the API may sit under a path prefix behind a proxy. */
function parseBaseUrl(name: string, value: string): string {
  const url = parseUrl(name, value);
  return url.origin + url.pathname.replace(/\/+$/, '');
}

function parsePort(value: string | undefined): number {
  if (value === undefined) return DEFAULT_PORT;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('PORT must be a whole number between 1 and 65535.');
  }
  return port;
}

/**
 * Reads the configuration from the environment and fails fast, naming every
 * missing variable, so a bad setup surfaces at boot and not on the first login.
 */
export function loadConfig(source: NodeJS.ProcessEnv = process.env): AppConfig {
  const isProduction = source.NODE_ENV === 'production';
  const missing: string[] = [];

  const optional = (name: string) => source[name]?.trim() || undefined;
  const required = (name: string) => {
    const value = optional(name);
    if (!value) missing.push(name);
    return value ?? '';
  };
  // Localhost defaults are only safe on a developer machine.
  const requiredInProduction = (name: string, developmentDefault: () => string) =>
    isProduction ? required(name) : (optional(name) ?? developmentDefault());

  const port = parsePort(optional('PORT'));
  const trustProxy = Number(optional('TRUST_PROXY') ?? 0);
  const youtubeApiKey = optional('YOUTUBE_API_KEY');
  const youtubeDailyBudget = Number(optional('YOUTUBE_DAILY_BUDGET') ?? 10_000);
  if (!Number.isSafeInteger(youtubeDailyBudget) || youtubeDailyBudget < 1) {
    throw new Error('YOUTUBE_DAILY_BUDGET must be a positive whole number.');
  }
  // The key is sent as an HTTP header. Reject a mangled one here, without echoing it.
  if (youtubeApiKey && !/^[\w-]+$/.test(youtubeApiKey)) {
    throw new Error('YOUTUBE_API_KEY contains characters an API key cannot have. Check .env for stray quotes or spaces.');
  }
  if (!Number.isInteger(trustProxy) || trustProxy < 0) {
    throw new Error('TRUST_PROXY must be the number of reverse proxies in front of the API, such as 0 or 1.');
  }

  const config: AppConfig = {
    isProduction,
    port,
    trustProxy,
    serverUrl: requiredInProduction('SERVER_URL', () => `http://localhost:${port}`),
    frontendUrl: requiredInProduction('FRONTEND_URL', () => 'http://localhost:5173'),
    sessionSecret: requiredInProduction('SESSION_SECRET', () => {
      console.warn('SESSION_SECRET is not set: using a random one, so sessions end when the server restarts.');
      return randomBytes(32).toString('hex');
    }),
    googleClientId: required('GOOGLE_CLIENT_ID'),
    googleClientSecret: required('GOOGLE_CLIENT_SECRET'),
    youtubeApiKey,
    youtubeDailyBudget,
  };

  if (missing.length > 0) {
    throw new Error(
      `Missing environment variables: ${missing.join(', ')}. Copy .env.example to .env and fill them in.`,
    );
  }
  // Only now: a missing variable is reported as missing, not as a malformed URL.
  config.serverUrl = parseBaseUrl('SERVER_URL', config.serverUrl);
  config.frontendUrl = parseOrigin('FRONTEND_URL', config.frontendUrl);
  return config;
}
