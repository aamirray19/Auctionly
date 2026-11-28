# Auctionly

Auctionly runs live player auctions with in-person and online bids in the same room. See [PRD.md](PRD.md) for the product requirements.

## Run locally

Use Node.js 22.13 or newer.

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:3000`. With no Supabase URL set, development uses SQLite under `.auctionly/data`. Open **My rooms** and choose **Create an admin account** to set an email and password. For rooms created with the older local sign-in, use the original email to create your password. Open a second browser profile or a private window to test captain access as a separate guest. A production build requires Supabase configuration when serving requests.

After confirming setup, open **Captain access → Captain codes** in the lobby and share each team's code privately. A captain enters their team code to request access, then the admin approves the request. Private rooms also require the separate room code to enter.

The admin sets a maximum roster size and a bidding timer during setup. Every team must have an approved captain before Start becomes available. Approved captains wait on a separate page until bidding begins. A team's bids must preserve enough of its budget to fill its remaining roster slots at the base price. The countdown closes bidding at zero, but the admin confirms the outcome; unsold players return in later rounds until sold. Published results download as one CSV with team summaries and player rows.

## Deploy to Vercel or Netlify

Follow [deploy.md](deploy.md) for the full setup, environment variables, and hosted auction checks.

1. Create a Supabase project and run [the SQL migration](supabase/migrations/202611250001_auctionly.sql) once in its SQL Editor. It creates the room store, rate limit counters, and the Realtime publication for room revisions.
2. In Supabase Auth, enable the **Email** provider for email-and-password sign-in. Auctionly provisions new accounts through Supabase's server-side Admin API. See the deployment guide for existing organizers who need to set a password. [Password-based Auth](https://supabase.com/docs/guides/auth/passwords)
3. Import the Git project in Vercel or Netlify and select `Auctionly` as the project/base directory if your repository includes a parent folder. Use the Next.js framework preset and a supported Node.js version of at least 22.13. [Vercel Next.js](https://vercel.com/docs/frameworks/full-stack/nextjs) · [Netlify Next.js](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/)
4. Copy the variable names in [.env.example](.env.example) into the hosting provider's environment settings. Use the Supabase project URL, publishable API key, and server secret key. Generate `AUCTIONLY_SESSION_SECRET` with the command below and keep it stable across deploys so sessions and private room codes stay valid. Add `SUPABASE_REALTIME_KEY` as a server-only `service_role` JWT if your Supabase project's Realtime connection requires an explicit JWT. The app uses authenticated polling when push updates are unavailable. [Supabase API keys](https://supabase.com/docs/guides/api/api-keys) · [Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)

   ```sh
   node -p "require('node:crypto').randomBytes(32).toString('hex')"
   ```

5. Deploy, create an admin account with an email and password, and run a private auction with a second browser profile. Check sign-in, captain approval, bidding, and the downloadable results in the deployed environment.

The same room rules run against both storage backends. A revision check on each write keeps simultaneous bids and sales consistent. Only the server can access room records and Realtime revision events. CSV imports are parsed in the browser; only the selected player names and optional Age and Position columns are sent. [This cleaned football CSV](Football_Initial_14_to_16+_auctionly.csv) is ready to import. Captains see their highest valid bid and purchased players during the auction. A disconnected captain can reconnect in the same browser while the timer continues; the admin can pause manually.

Setup validates up to 200 teams, a 4 MB source CSV, and a 1 MB submitted configuration. These are input limits. Live room capacity depends on deployment and traffic.

## Checks

```sh
npm test
npm run typecheck
npm run build
npx playwright install chromium
npm run test:e2e
```

The browser suite starts its own development server and stores test data under `.auctionly/e2e`. Set `AUCTIONLY_CHROMIUM_EXECUTABLE` to point at an existing Chromium-based browser if preferred.
