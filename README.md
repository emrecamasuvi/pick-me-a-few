# Pick Me a Few

Can’t decide what to watch? Pick Me a Few draws a handful of videos at random from your YouTube playlists.

1. Sign in with Google. The app preselects up to 50 of your playlists.
2. Click **Pick for me** to get up to five random videos without duplicates. You can also exclude playlists or change the limit to any number from 1 to 50.
3. Click the thumbnail or **Watch on YouTube** to open the first pick in a new tab. Expand the remaining picks whenever you’re ready.
4. To keep the whole set, choose **Save playlist**, then **Save private playlist**. This keeps the original order and leaves your source playlists intact.

Without signing in, you can shuffle three sample videos and open them on YouTube. The sample uses local illustrations. If the host enables public playlist lookup, you can also paste a public YouTube playlist link or ID.

The Express 5 API in `src/` runs directly on Node with Passport and Google OAuth. The React app in `frontend/` uses Vite, React Router and CSS Modules. Both use the playlist types and validation in `shared/`.

## Setup

Each installation uses its own Google Cloud project. Forking the repository gives you the source and a [blank configuration template](.env.example). It gives you no access to the original developer’s project or quota.

Use [pnpm](https://pnpm.io) and Node.js 22.22 or newer on an even-numbered release line (22, 24, 26). From the repository root, install the dependencies and copy the template once.

```sh
pnpm install --frozen-lockfile
cp -n .env.example .env
```

### Choose who can sign in

- **Just you.** Use [Google’s Personal setup](https://console.cloud.google.com/auth/overview/personal) for a new project. Only the creator can sign in, and Google skips the unverified-app warning. [Personal mode is permanent](https://support.google.com/cloud/answer/15544987?hl=en). To share the app later, create another project.
- **Several testers.** In [Google Auth Platform](https://console.cloud.google.com/auth/audience), choose **External** and **Testing**. Add each Google account, including yours, to [Test users](https://support.google.com/cloud/answer/15549945?hl=en). Keep an existing External project if it already works for you.

### Connect YouTube

1. Enable [YouTube Data API v3](https://console.cloud.google.com/apis/library/youtube.googleapis.com) in your project.
2. Create a **Web application** OAuth client during setup or in [Clients](https://console.cloud.google.com/auth/clients). Add `http://localhost:5001/api/auth/google/callback` as an authorized redirect URI.
3. Copy the client ID and secret to `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the root `.env`. These are the only two values required for local development.
4. For an External app, add `https://www.googleapis.com/auth/youtube` under **Data Access**. Google asks to manage your YouTube account because saving a mix creates a private playlist and adds videos to it.

Leave `YOUTUBE_API_KEY` blank for the sample, sign-in, random picks and saving. To let signed-out visitors look up public playlists, [restrict a server key](https://docs.cloud.google.com/docs/authentication/api-keys-best-practices) to YouTube Data API v3 only, set `YOUTUBE_API_KEY` and restart the API. All visitors using your server share your [project’s quota](https://developers.google.com/youtube/data/determine_quota_cost).

Development generates a session secret on startup. In production, set `SESSION_SECRET` to the output of `openssl rand -hex 32`.

## Development

```sh
pnpm dev:all
```

Open http://localhost:5173. The development API listens on http://localhost:5001. Keep it local when using personal credentials.

Keep downloaded credential files outside the checkout. Secrets belong in the root `.env` only. Anything prefixed with `VITE_` can reach the browser. To share a reviewed commit, push just `main` or run `git archive --format=zip --output=../pick-me-a-few.zip main`. Zipping the working folder can include local secrets and Git history.

| Script | What it does |
| --- | --- |
| `pnpm dev` | API only, restarting on changes |
| `pnpm frontend` | Web app only |
| `pnpm test` | API and browser logic tests with simulated Google and YouTube responses |
| `pnpm typecheck` | Type-check the API and the web app |
| `pnpm lint` | Lint the web app |
| `pnpm build` | Bundle the web app to `frontend/dist/` |
| `pnpm start` | Run the API without restarting on changes |

## API

| Route | Auth | Purpose |
| --- | --- | --- |
| `GET /api/auth/google` | | Start the Google login |
| `GET /api/auth/profile` | session | ID, name, email and photo. Guests receive HTTP 401 with a `publicPlaylistLookup` flag |
| `GET /api/auth/playlists` | session | The user's playlists and `accountId` |
| `POST /api/auth/logout` | | End the session |
| `GET /api/playlist/:id` | optional | Items of one playlist |
| `POST /api/playlists/blend` | session | Shuffle videos from `playlistIds` (all if empty), up to `maxVideos` (1–50, API default 20) |
| `POST /api/playlists/create` | session | Save `videoIds` in order to a new private playlist with an optional `title` |

The web app sends `accountId` with both mix requests. The API rejects a mismatch with HTTP 409, for example if another tab switched Google accounts.

Errors come back as `{ "success": false, "error": "..." }` with a matching HTTP status. The messages are the app's own. Google's wording goes to the server log as a status and reason code.

### If a save is interrupted

The web app generates a random UUID for each save. Sending it as `saveId` sets the YouTube playlist description to `Created with Pick Me a Few · <saveId>`. This reference is visible in the playlist description and contains no account or session data. Clients that omit `saveId` can supply a custom `description` instead.

If YouTube fails to confirm creation, the API checks the first 50 playlists for the exact reference. It only continues when it finds a single matching, empty, private playlist. Otherwise the error includes `outcomeUnknown`. If adding videos stops halfway, the response includes `playlist` and the confirmed count in `addedVideos`.

If the browser loses the response, it checks the library by reference. **Check library again** only reads. A missing match can mean YouTube has yet to list the playlist. Check your library before starting another save. Repeating a create request can produce a duplicate.

## Limits worth knowing

- The API reads the first 50 playlists of an account and the first 50 items of each playlist.
- Google's access token lasts about an hour and the app stores no refresh token. When it runs out you are signed out and log in again.
- Each client gets 30 lookups and 20 mixes a minute, 5 save attempts an hour, and 30 login attempts every 15 minutes. The API counts signed-in users by account and everyone else by IP address.
- All users share a per-process budget of 10,000 units per Pacific day. Set `YOUTUBE_DAILY_BUDGET` to change it. A read reserves 1 unit. A five-video save reserves 300 units before the first write, following [YouTube's quota costs](https://developers.google.com/youtube/data/determine_quota_cost). Failed batches keep their reservation. A recovery lookup costs one extra unit.
- Restarting the server resets its counters. For several instances, use a shared counter and monitor the Google Cloud project's actual usage, including other apps using the same project.

## Deploying

Set `NODE_ENV=production` along with `SERVER_URL`, `FRONTEND_URL` and `SESSION_SECRET`. The API refuses to start without them. Start the API with `pnpm start`. Build the web app with `pnpm build`, and set `VITE_API_URL` to the API's origin for that build unless both share one origin. A few more things before real traffic:

- The API does not serve the web app. Put `frontend/dist` on any static host and have it answer unknown paths with `index.html`. Login returns the browser to `/dashboard`, which only exists inside the app.
- Behind a reverse proxy, set `TRUST_PROXY` to the number of proxies, usually `1`. Without it the secure session cookie is never set and login fails. Leave it at `0` when clients connect directly, or they can fake their IP address and skip the rate limits.
- Sessions live in the server's memory. They vanish on restart and do not work across several instances, so plug a store such as Redis into `express-session`. The rate-limit counters have the same restriction.
- The session cookie is `SameSite=Lax`. Serve the web app and the API from the same site, for example `app.example.com` and `api.example.com`, or the browser will not send it.
- Add the production callback URL, `SERVER_URL` plus `/api/auth/google/callback`, to the OAuth client in the Google Cloud console.
- If you host the app for other people, the [YouTube API Services Terms of Service](https://developers.google.com/youtube/terms/api-services-terms-of-service) apply to you. Among other things they ask for a privacy policy and set rules for using YouTube's name and logo.

## Contributing

Issues and pull requests are welcome. Before you open a pull request, run:

```sh
pnpm typecheck && pnpm lint && pnpm test && pnpm build
```

The tests stub Google and YouTube, so they pass without any credentials. CI runs the same checks on every pull request.

For typography and accessibility changes, run the Readability Lab CLI (`rlab`) against the signed-out homepage with the dev stack running.

```sh
for viewport in desktop phone; do
  rlab check http://localhost:5173/ \
    --selector main --wait-for 'main h1' --viewport "$viewport" --scenarios all \
    --axe --screenshots --out "${TMPDIR:-/tmp}/pick-me-a-few-$viewport"
done
```

Inspect the screenshots for wrapping and try each action by keyboard. Check the playlist field separately because the CLI excludes input values and placeholders from its contrast measurements.

Found a security problem? Please report it through GitHub's private vulnerability reporting instead of a public issue.

## License

[ISC](LICENSE)

This project is not affiliated with or endorsed by YouTube or Google. YouTube is a trademark of Google LLC.
