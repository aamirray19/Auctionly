# Deploy Auctionly

I recommend **Vercel + Supabase**. Netlify can host the same Next.js app with the same Supabase configuration. Choose one web host. Supabase handles admin email codes, auction data, and live updates. Create your first hosted room after deployment to test the production database and email delivery.

## 1. Prepare the Git repository

Open a PowerShell terminal in the `Auctionly` folder. Use Node.js 22.13 or newer.

```powershell
node --version
npm.cmd ci
npm.cmd test
npm.cmd run build
```

If Auctionly already has a remote repository, commit and push the current app to your deployment branch. For a new repository, create an empty GitHub repository called `auctionly`, then run these commands from the `Auctionly` folder. Replace `YOUR_GITHUB_USER` with your GitHub username.

```powershell
git init -b main
git add .
git status --short
```

Check the staged list for `package-lock.json` and the SQL migration. Keep `.env.local` and credentials in your local or hosted environment. The tracked [.env.example](.env.example) contains variable names, and [.gitignore](.gitignore) excludes local databases and build output. Once you've checked the list, commit and push.

```powershell
git commit -m "Add Auctionly web app"
git remote add origin https://github.com/YOUR_GITHUB_USER/auctionly.git
git push -u origin main
```

## 2. Create the Supabase project and database

1. In the Supabase dashboard, create an `auctionly` project. Choose a region near most participants if available.
2. Open **SQL Editor → New query**. Paste and run the entire [initial Auctionly migration](supabase/migrations/202611250001_auctionly.sql) once on the new project. It creates room storage, rate limiting, and the table that publishes room revisions to Realtime.
3. Run the read-only checks below in a new query. The first result should show three table names. The second should list `public.auctionly_room_revisions` in the Realtime publication. [Supabase Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)

```sql
select
  to_regclass('public.auctionly_rooms') as rooms,
  to_regclass('public.auctionly_rate_limits') as rate_limits,
  to_regclass('public.auctionly_room_revisions') as room_revisions;

select schemaname, tablename
from pg_publication_tables
where pubname = 'supabase_realtime'
  and schemaname = 'public'
  and tablename = 'auctionly_room_revisions';
```

Keep the migration's table permissions in place. The Next.js server checks who can read or update rooms before contacting Supabase.

## 3. Configure admin email sign-in

1. In Supabase **Authentication → Sign In / Providers**, enable the **Email** provider and email confirmation. Allow new users to sign up if organizers should be able to create their own accounts. Auctionly accepts a six-digit email code. [Passwordless email sign-in](https://supabase.com/docs/guides/auth/auth-email-passwordless) · [Auth configuration](https://supabase.com/docs/guides/auth/general-configuration)
2. In **Authentication → Email**, edit the **Confirm signup** and **Magic Link** templates. Use the body below in both so first-time and returning organizers receive a code they can enter in Auctionly. [Supabase email templates](https://supabase.com/docs/guides/auth/auth-email-templates)

   ```html
   <h2>Sign in to Auctionly</h2>
   <p>Your verification code is <strong>{{ .Token }}</strong>.</p>
   <p>Enter this code on the Auctionly sign-in screen.</p>
   ```

3. Under **Authentication → Email → SMTP Settings**, enable custom SMTP for production email delivery. The built-in sender can be used for an initial smoke test with an address on the Supabase project team. Other organizer addresses require custom SMTP. [Supabase custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)

   For example, with Resend, verify a sending domain and create a sending API key. In Supabase, set the sender name to `Auctionly` and use a sender address on that domain, such as `no-reply@yourdomain.com`. Set the SMTP host to `smtp.resend.com`, port to `465`, username to `resend`, and password to the Resend API key. Add those SMTP settings in Supabase. [Resend setup for Supabase](https://resend.com/docs/send-with-supabase-smtp)

## 4. Gather the hosting environment variables

Open Supabase's **Connect** dialog for the project URL and **Settings → API Keys** for the keys. Generate the Auctionly session secret once and save it somewhere secure. [Find Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys)

```powershell
node -p "require('node:crypto').randomBytes(32).toString('hex')"
```

| Variable | Value |
| --- | --- |
| `SUPABASE_URL` | The project HTTPS URL, such as `https://your-project-ref.supabase.co`. |
| `SUPABASE_PUBLISHABLE_KEY` | The project's `sb_publishable_…` key for admin email sign-in. |
| `SUPABASE_SECRET_KEY` | The project's `sb_secret_…` key for server-side database access. |
| `AUCTIONLY_SESSION_SECRET` | The random value generated above. Keep this value stable across production deployments. It signs sessions, encrypts private room entry codes, and derives team codes. |
| `SUPABASE_REALTIME_KEY` | Optional. Start with this unset. If push updates fail because the project requires a Realtime JWT and the project still provides the legacy `service_role` JWT, set that JWT here and redeploy. |

Add these values to the host's server environment using the exact variable names. Keep secret values out of Git and out of variables with a `NEXT_PUBLIC_` prefix. The app uses the Supabase secret key for Realtime by default and falls back to polling if push is unavailable.

## 5. Deploy to one web host

### Option A — Vercel

1. In Vercel, choose **Add New → Project** and import your GitHub repository. Keep the detected **Next.js** framework preset.
2. Use the repository root if `package.json` is at the top level. Set **Root Directory** to `Auctionly` if the repo contains the parent folder. Keep the detected build settings. The app's build script is `npm run build`. Use a supported Node.js version compatible with `package.json`, which requires 22.13 or newer. [Vercel Next.js](https://vercel.com/docs/frameworks/full-stack/nextjs) · [Build configuration](https://vercel.com/docs/builds/configure-a-build) · [Node.js versions](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions)
3. Under **Environment Variables**, enter the four required values from step 4 for **Production**. If you need a functional preview environment, use a separate Supabase project and credentials for **Preview**. [Vercel environment variables](https://vercel.com/docs/environment-variables)
4. Click **Deploy**. Once it succeeds, copy the production URL, such as `https://auctionly.vercel.app`. If you add or correct an environment variable later, redeploy to apply the change. [Managing Vercel deployments](https://vercel.com/docs/deployments/managing-deployments)

### Option B — Netlify

1. In Netlify, import an existing project from Git and choose your GitHub repository and production branch. Netlify detects Next.js and uses its OpenNext adapter. [Next.js on Netlify](https://docs.netlify.com/build/frameworks/framework-setup-guides/nextjs/overview/)
2. Use the repository root as the **Base directory** if `package.json` is at the top level, or set it to `Auctionly` if the repo contains the parent folder. Keep the detected Next.js publish settings. Use `npm run build` if asked for a build command. Use a supported Node.js version of at least 22.13. If needed, set the build variable `NODE_VERSION` to `22` for the current 22.x release. [Netlify build dependencies](https://docs.netlify.com/build/configure-builds/manage-dependencies/)
3. Add the four required environment values in the project dashboard for **Production**. Include the **Functions** scope if your plan exposes scope controls, or keep the default scope. [Netlify environment variables](https://docs.netlify.com/build/environment-variables/overview/)
4. Deploy and copy the production URL, such as `https://auctionly.netlify.app`. Trigger a new production deploy after changing environment variables.

## 6. Verify the deployed app

In Supabase **Authentication → URL Configuration**, set **Site URL** to the final HTTPS production origin. Use this same origin when signing in and sharing room links. [Supabase URL configuration](https://supabase.com/docs/guides/auth/redirect-urls)

Run a small test auction on that URL before inviting participants.

1. Open **My rooms**, request a sign-in code, and enter the six digits from your inbox. If custom SMTP is configured, try an organizer address outside the Supabase project team to confirm email delivery.
2. Create a **private** room with two teams. Import [sample-players.csv](sample-players.csv), choose the `Name` column, and confirm setup. For a faster test, use a copy with two rows of names.
3. Copy the room link and room code from **Share room**. Open the link in a private window or on a phone. Enter the room code and confirm that the viewer reaches the lobby.
4. As admin, open **Captain access → Captain codes**. Enter a team code in the second browser, request that team, and approve the request in the admin browser.
5. Click **Start now**. Record an in-person bid in the admin browser and place the next bid as the approved captain. Check that the price and leading team update on both screens without a reload. Mark the player sold and verify the winning budget drops by the sale price once.
6. Mark another player unsold, advance through the second round, and publish the results. Open the room in the second browser and download the results CSV.
7. Sign out of the admin browser, sign in again with the same email, and verify the room appears under **My rooms**.

## 7. Troubleshoot and roll back

| Symptom | What to check |
| --- | --- |
| The build succeeds but room creation fails | Check the project's build logs for Node compatibility, then check the runtime logs for the failing request. Confirm the production variables point to the same Supabase project, all required variables are present, and the SQL migration completed. Deploy again after changing the variables. |
| No code arrives | Check Supabase Auth logs and your SMTP provider's delivery activity. Verify the sender domain and address, Email provider settings, recipient address, and whether a rate limit was reached. |
| The email contains a link or the code has the wrong length | Check both email templates for `{{ .Token }}` and confirm that the email OTP length is six digits. Request a fresh code after saving. |
| Captains reach the room but cannot request a team | Share the code from **Captain access → Captain codes** for the team they selected. The room-entry code is for getting into a private room. |
| Bids update only after a delay | The app can use polling. To check push, open the browser's Network panel and inspect the `/api/auction/live` event stream for a fresh `room` event after another browser places a bid. The stream reconnects periodically. Check Supabase Realtime is enabled and the revision table is in `supabase_realtime`. If logs show a JWT error and a legacy `service_role` JWT is available, use the optional `SUPABASE_REALTIME_KEY` and redeploy. |

After the first deployment and after updates, check the host's runtime logs and Supabase Auth logs while you run the test auction. If a release breaks an active workflow, use Vercel's rollback action or select a previous successful production deploy and publish it in Netlify. Pick a version compatible with the current database and credentials, then repeat the smoke test. Restore auction data separately only if the incident requires it. [Vercel rollback](https://vercel.com/docs/instant-rollback) · [Netlify rollbacks](https://docs.netlify.com/deploy/manage-deploys/manage-deploys-overview/#rollbacks)
