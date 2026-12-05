"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowserClient } from "@/lib/supabase";

type SupabaseAuthFormProps = {
  redirectTo: string;
};

export default function SupabaseAuthForm({
  redirectTo,
}: SupabaseAuthFormProps) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSigningUp, setIsSigningUp] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function handleAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError("Supabase authentication is not configured for this app.");
      return;
    }

    setBusy(true);
    setError("");
    setNotice("");

    try {
      if (isSigningUp) {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: { data: { display_name: displayName.trim() } },
        });
        if (signUpError) throw signUpError;
        if (data.session) {
          router.replace(redirectTo);
        } else {
          setNotice("Check your email to confirm your account, then sign in.");
        }
      } else {
        const { error: signInError } = await supabase.auth.signInWithPassword({
          email: email.trim(),
          password,
        });
        if (signInError) throw signInError;
        router.replace(redirectTo);
      }
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Authentication failed.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="community-card community-auth">
      <h2>{isSigningUp ? "Create your account" : "Sign in to ExamDNA"}</h2>
      <p>
        {isSigningUp
          ? "Create an account to access your study workspace and community."
          : "Sign in to continue to your study workspace and community."}
      </p>
      {error && (
        <div className="community-message community-error" role="alert">
          {error}
        </div>
      )}
      {notice && (
        <div className="community-message community-success" role="status">
          {notice}
        </div>
      )}
      <form className="community-form" onSubmit={handleAuth}>
        {isSigningUp && (
          <label>
            Display name
            <input
              autoComplete="name"
              maxLength={60}
              onChange={(event) => setDisplayName(event.target.value)}
              required
              value={displayName}
            />
          </label>
        )}
        <label>
          Email
          <input
            autoComplete="email"
            onChange={(event) => setEmail(event.target.value)}
            required
            type="email"
            value={email}
          />
        </label>
        <label>
          Password
          <input
            autoComplete={isSigningUp ? "new-password" : "current-password"}
            minLength={8}
            onChange={(event) => setPassword(event.target.value)}
            required
            type="password"
            value={password}
          />
        </label>
        <button
          className="community-button community-button-primary"
          disabled={busy}
        >
          {busy ? "Please wait…" : isSigningUp ? "Create account" : "Sign in"}
        </button>
      </form>
      <button
        className="community-text-button"
        onClick={() => {
          setIsSigningUp(!isSigningUp);
          setError("");
          setNotice("");
        }}
      >
        {isSigningUp
          ? "Already have an account? Sign in"
          : "New to ExamDNA? Create an account"}
      </button>
    </section>
  );
}
