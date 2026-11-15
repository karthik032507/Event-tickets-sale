import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router";
import { useAuth } from "../auth/AuthContext.jsx";
import { Button, Card, ErrorBox, Field } from "../components/ui.jsx";

function AuthForm({ title, fields, submitLabel, onSubmit, footer }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const goTo = location.state?.from ?? "/"; // back to the page that sent you to log in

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
    <Card className="mx-auto max-w-sm">
      <h1 className="text-2xl font-bold text-slate-900">{title}</h1>
      <form onSubmit={submit} className="mt-6 space-y-4">
        {fields.map((f) => <Field key={f.name} required {...f} />)}
        <ErrorBox error={error} />
        <Button className="w-full" disabled={busy}>{busy ? "Please wait..." : submitLabel}</Button>
      </form>
      <p className="mt-4 text-center text-sm text-slate-500">{footer}</p>
    </Card>
  );
}

export function LoginPage() {
  const { login } = useAuth();
  const location = useLocation();
  return (
    <AuthForm
      title="Log in"
      submitLabel="Log in"
      fields={[
        { name: "email", type: "email", label: "Email", autoComplete: "email" },
        { name: "password", type: "password", label: "Password", autoComplete: "current-password" },
      ]}
      onSubmit={({ email, password }) => login(email, password)}
      footer={<>New here? <Link to="/register" state={location.state} className="font-semibold text-brand-600">Create an account</Link></>}
    />
  );
}

export function RegisterPage() {
  const { register } = useAuth();
  const location = useLocation();
  return (
    <AuthForm
      title="Create an account"
      submitLabel="Sign up"
      fields={[
        { name: "name", label: "Name", autoComplete: "name" },
        { name: "email", type: "email", label: "Email", autoComplete: "email" },
        { name: "password", type: "password", label: "Password", autoComplete: "new-password", minLength: 8, hint: "At least 8 characters" },
      ]}
      onSubmit={({ name, email, password }) => register(name, email, password)}
      footer={<>Already have an account? <Link to="/login" state={location.state} className="font-semibold text-brand-600">Log in</Link></>}
    />
  );
}
