import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

export type AuthenticatedServerContext =
  | {
      configured: false;
      supabase: null;
      user: null;
    }
  | {
      configured: true;
      supabase: SupabaseClient;
      user: User;
      accessToken: string;
    };

export async function getAuthenticatedServerSupabase(
  request: Request,
): Promise<AuthenticatedServerContext | { error: string; status: number }> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    return { configured: false, supabase: null, user: null };
  }

  const accessToken = request.headers
    .get("authorization")
    ?.match(/^Bearer\s+(.+)$/i)?.[1];

  if (!accessToken) {
    return { error: "Authentication required. Please sign in.", status: 401 };
  }

  const supabase = createClient(supabaseUrl, supabaseKey, {
    global: {
      headers: {
        Authorization: `Bearer ${accessToken}`,
      },
    },
    auth: {
      autoRefreshToken: false,
      detectSessionInUrl: false,
      persistSession: false,
    },
  });

  try {
    const { data, error } = await supabase.auth.getUser(accessToken);
    if (error || !data.user) {
      return {
        error: "Your session is invalid or expired. Please sign in again.",
        status: 401,
      };
    }
    return {
      configured: true,
      supabase,
      user: data.user,
      accessToken,
    };
  } catch {
    return {
      error: "Could not verify your sign-in. Please try again.",
      status: 503,
    };
  }
}
