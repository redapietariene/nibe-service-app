import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  // Supabase env vars aren't set to real values yet (e.g. .env.local still
  // has placeholders) — skip session refresh instead of throwing on every
  // request, since createServerClient validates the URL eagerly.
  if (!supabaseUrl || !supabaseAnonKey || !/^https?:\/\//.test(supabaseUrl)) {
    return supabaseResponse;
  }

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) =>
          request.cookies.set(name, value),
        );
        supabaseResponse = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) =>
          supabaseResponse.cookies.set(name, value, options),
        );
      },
    },
  });

  // Do not add code between createServerClient and getUser() — this call
  // refreshes the session cookie, and skipping/reordering it causes users
  // to be randomly logged out.
  //
  // No route protection here: this app has no auth pages yet, so there is
  // nowhere to redirect an unauthenticated user to. This helper only keeps
  // the session cookie fresh for whenever auth is added.
  await supabase.auth.getUser();

  return supabaseResponse;
}
