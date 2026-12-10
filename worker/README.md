cambridge-signup
================

Cloudflare Worker that collects email signups from the CamBridge marketing
site's signup form and stores them in a D1 database.

Deployed URL: https://cambridge-signup.mohsin-sapra.workers.dev

D1 database: cambridge_signups
Database ID: edd36ef9-c9bd-4599-b3ba-5ccd798cfb0d

Export the signup list
-----------------------

Run this from the worker/ directory:

wrangler d1 execute cambridge_signups --remote --command "SELECT email, channel, platform, use_case, created_at FROM signups ORDER BY created_at DESC"

In-app feedback (POST /feedback)
--------------------------------

The iPhone and Mac apps send star ratings and notes to `/feedback` (header
`X-CamBridge-App: 1`), stored in the `app_feedback` table (migration 0002).
Read them:

wrangler d1 execute cambridge_signups --remote --command "SELECT created_at, app, rating, text, app_version, recordings_count, source, country FROM app_feedback ORDER BY created_at DESC"
