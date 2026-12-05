This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Tutor reviews

The diagnostic tutor marks a full PDF script (up to 10 MB); include the questions
and student working, plus a marking scheme if available. Subject and an
NUSMods-style module code (for example `CS1010S` or `MA1521`) are required and
included in Gemini's marking context. Uploaded PDFs are sent inline to Gemini
and are not saved by this app. Add a Gemini API key to `.env.local` (never expose
it with a `NEXT_PUBLIC_` prefix), then restart the app:

```env
GEMINI_API_KEY=your-key
```

Without this key, the dashboard and leaderboard still work, but tutor reviews
will show a configuration message.

For a hosted deployment, add `GEMINI_API_KEY` in the hosting provider's server
environment settings (for Vercel: **Project → Settings → Environment
Variables**) and redeploy. Keep it server-only; do not use a `NEXT_PUBLIC_`
prefix or commit the key.

The app uses `gemini-3.1-flash-lite` by default for faster reviews. Set
`GEMINI_MODEL` in the server environment to override it; if that variable is
already set in Vercel, it takes precedence over the default. Each Gemini model
request has a 30-second timeout. HTTP 503 responses are retried once after a
short delay. If a model is unavailable, overloaded, times out, or returns an
invalid review structure, the app tries `gemini-4-hydrogen`,
`gemini-3.5-flash-lite`, `gemini-3.6-flash`, and `gemini-3.8-flash` as
fallbacks. Without a marking scheme, the reported score is calculated from its
accuracy, reasoning, and clarity components. Requests follow the Gemini API
project's quota and billing settings; if all models are overloaded, wait
briefly and submit again.

Each paper earns XP equal to its score (one score point equals one XP). Paper
scores, feedback, and mastery updates sync to the signed-in user's Supabase
account; a browser-local copy supports recovery if sync is temporarily
unavailable. Uploaded PDFs are not retained. Existing browser-only history is
migrated to the first account used on that browser. The displayed peer
leaderboard is sample data.
The main route (`/`) displays sign-in/sign-up before the dashboard. The
dashboard profile uses the signed-in Supabase account display name.

## Supabase community sharing

The **Study community** page adds Supabase email/password accounts, friend
requests, invitation-code study groups, paper-review sharing, and private PDF
uploads/downloads. The original paper PDFs used for tutor marking are not
retained, so the app shares the saved review JSON; PDFs you explicitly upload
from the community page are stored privately in Supabase Storage.
The dashboard and tutor-review endpoint require a signed-in Supabase account;
the review endpoint verifies the session token on the server. After signing
in at `/`, open `/community` to manage sharing.

### Set up Supabase

1. Create a project at [supabase.com](https://supabase.com/). In **Project
   Settings → API**, copy the project URL and the **anon/public** key. Do not
   use or expose the `service_role` key.
2. Open **SQL Editor → New query**, paste the contents of
   [`supabase/schema.sql`](./supabase/schema.sql), and run it. This creates the
   tables, including private account history, signup profile trigger,
   friend/group RPCs, row-level security policies, and a private `study-shares`
   PDF bucket. If you already set up Supabase, run the updated schema again to
   add the account-history table and policies.
3. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` from
   `.env.example` to `.env.local`. If `.env.local` already exists, add these
   lines without replacing its existing `GEMINI_API_KEY`. If it does not exist,
   copy `.env.example` to `.env.local` and fill in the real keys. Restart
   `npm run dev` after changing environment variables.
4. In Supabase **Authentication → URL Configuration**, set the Site URL to
   `http://localhost:3000` for local work. For a deployed app, set it to the
   production URL and add any local/preview URLs you use to the redirect URL
   allow list.
5. In **Authentication → Providers → Email**, keep email/password enabled.
   Email confirmation can remain enabled; new users will need to confirm the
   signup email before signing in. For local testing, you may disable
   confirmation in the provider settings.
6. Start the app with `npm run dev`, open `http://localhost:3000`, and create
   your first account. Sign in, then open `/community` to create a second
   account and test friend requests, groups, and sharing between the accounts.
   PDFs are limited to 10 MB and are only downloadable by the uploader, direct
   recipient, or members of the selected group.
7. When deploying, add the same `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY` values to the hosting provider's environment
   settings. Re-run the setup SQL if you deploy to a separate Supabase project.

The browser uses only the Supabase anon/public key. Database and Storage
policies enforce access using the signed-in user's identity; never disable RLS
or put a service-role key in client code. Supabase Auth, Database, and Storage
usage is subject to your project's plan and quotas.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
