import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client.js";
import { useAuth } from "../auth/AuthContext.jsx";
import { Poster } from "../components/Poster.jsx";
import { Button, ErrorBox, Field } from "../components/ui.jsx";

// Split screen: a wall of upcoming posters on the left, the form on the right.
function PosterWall() {
  const { data } = useQuery({ queryKey: ["events", "wall"], queryFn: () => api("/events?limit=6") });
  const events = data?.events ?? [];
  return (
    <div className="relative hidden overflow-hidden rounded-3xl bg-ink-900 lg:block">
      <div className="absolute inset-0 grid -rotate-6 scale-125 grid-cols-3 gap-4 p-4 opacity-80">
        {events.concat(events).slice(0, 9).map((e, i) => (
          <Poster key={`${e._id}-${i}`} event={e} className={`aspect-[4/5] rounded-2xl ${i % 2 ? "translate-y-10" : ""}`} />
        ))}
      </div>
      <div className="absolute inset-0 bg-gradient-to-t from-ink-950 via-ink-950/60 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-10">
        <h2 className="text-4xl leading-tight font-bold">The best nights out,<br /><span className="text-gradient">one tap away.</span></h2>
        <p className="mt-3 max-w-sm text-zinc-300">Concerts, comedy, sports and festivals. Fair booking when everyone wants in.</p>
      </div>
    </div>
  );
}

function AuthForm({ title, subtitle, fields, submitLabel, onSubmit, footer }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const goTo = location.state?.from ?? "/"; // back to the page that sent you here (e.g. the event you were booking)

  if (user) return <Navigate to={goTo} replace />;

  async function submit(e) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(Object.fromEntries(new FormData(e.currentTarget)));
      navigate(goTo, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid min-h-[calc(100vh-4rem)] max-w-6xl gap-10 px-4 py-8 lg:grid-cols-2">
      <PosterWall />
      <div className="flex items-center">
        <div className="mx-auto w-full max-w-sm animate-rise">
          <h1 className="text-3xl font-bold">{title}</h1>
          <p className="mt-2 text-zinc-400">{subtitle}</p>
          {location.state?.from?.startsWith("/events/") && (
            <p className="mt-4 rounded-xl bg-hot-500/10 px-4 py-3 text-sm text-hot-400 ring-1 ring-hot-500/20">Log in to book your tickets. We'll take you right back.</p>
          )}
          <form onSubmit={submit} className="mt-8 space-y-4">
            {fields.map((f) => <Field key={f.name} required {...f} />)}
            <ErrorBox error={error} />
            <Button className="w-full" size="lg" disabled={busy}>{busy ? "Please wait..." : submitLabel}</Button>
          </form>
          <p className="mt-6 text-center text-sm text-zinc-400">{footer}</p>
        </div>
      </div>
    </div>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const location = useLocation();
  return (
    <AuthForm
      title="Welcome back"
      subtitle="Log in to book tickets and see your e-tickets."
      submitLabel="Log in"
      fields={[
        { name: "email", type: "email", label: "Email", autoComplete: "email", placeholder: "you@example.com" },
        { name: "password", type: "password", label: "Password", autoComplete: "current-password", placeholder: "••••••••" },
      ]}
      onSubmit={({ email, password }) => login(email, password)}
      footer={<>New here? <Link to="/register" state={location.state} className="font-semibold text-hot-400 hover:underline">Create an account</Link></>}
    />
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const location = useLocation();
  return (
    <AuthForm
      title="Create your account"
      subtitle="It takes 20 seconds. Then grab your tickets."
      submitLabel="Create account"
      fields={[
        { name: "name", label: "Full name", autoComplete: "name", placeholder: "Priya Sharma" },
        { name: "email", type: "email", label: "Email", autoComplete: "email", placeholder: "you@example.com" },
        { name: "password", type: "password", label: "Password", autoComplete: "new-password", minLength: 8, hint: "At least 8 characters", placeholder: "••••••••" },
      ]}
      onSubmit={({ name, email, password }) => register(name, email, password)}
      footer={<>Already have an account? <Link to="/login" state={location.state} className="font-semibold text-hot-400 hover:underline">Log in</Link></>}
    />
  );
}
