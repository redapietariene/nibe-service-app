# Nibe Service App

## What this is
A simple web app for Nibe service, which analyses nibe heat pump log and fetches information about alarms in uploaded log.

## Stack
- Next.js with the App Router
- TypeScript
- Tailwind CSS for all styling

## Architecture
- Data persists through a browser (in IndexedDB)
- Supabase is being introduced as a backend (CLI installed, `supabase/` project initialized, client/server helpers wired in `src/utils/supabase/`)
- Supabase client/server helpers and middleware session refresh exist, but nothing in the app calls them yet
- No user accounts or auth pages yet

## Running the app
Run `npm run dev`. The app runs at http://localhost:3000.

## Conventions
- New pages go inside the `app/` folder
- Shared UI components go in `app/components/`
- Supabase client/server helpers live in `src/utils/supabase/`
- For supabase db updates always create migrations

## Do not
- Do not add npm packages without asking first
- Do not add external libraries without asking first
- Do not put secrets or API keys in source files — use .env.local for environment variables
- Do not create supabase db changes without migrations

## Clean code
- Keep code clean and simple