import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { AuthProvider } from "./auth/AuthContext.jsx";
import { Layout, RequireAuth } from "./components/Layout.jsx";
import EventsPage from "./pages/EventsPage.jsx";
import EventPage from "./pages/EventPage.jsx";
import { LoginPage, RegisterPage } from "./pages/AuthPages.jsx";
import CheckoutPage from "./pages/CheckoutPage.jsx";
import MyBookingsPage from "./pages/MyBookingsPage.jsx";
import OrganizerPage from "./pages/organizer/OrganizerPage.jsx";
import EventFormPage from "./pages/organizer/EventFormPage.jsx";
import EventBookingsPage from "./pages/organizer/EventBookingsPage.jsx";
import "./index.css";

// D82: TanStack Query keeps server data (events, bookings) cached per key, with loading and
// error states, and refetches when asked. Component state (useState) is only for UI state.
const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 10_000,
      // Don't retry what will fail again (404, 403, 429...); do retry network hiccups and 5xx.
      retry: (count, err) => count < 2 && !(err?.status >= 400 && err?.status < 500),
    },
  },
});

const organizer = ["organizer", "admin"];

function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-24 text-center">
      <p className="font-display text-8xl font-bold text-gradient">404</p>
      <h1 className="mt-4 text-2xl font-bold">This page left the venue</h1>
      <p className="mt-2 text-zinc-400">The link may be broken or the event removed.</p>
      <Link to="/" className="mt-6 inline-flex h-11 items-center rounded-xl bg-brand px-5 font-semibold text-white">Back to events</Link>
    </div>
  );
}

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<EventsPage />} />
              <Route path="events/:id" element={<EventPage />} />
              <Route path="login" element={<LoginPage />} />
              <Route path="register" element={<RegisterPage />} />
              <Route path="checkout/:holdId" element={<RequireAuth><CheckoutPage /></RequireAuth>} />
              <Route path="tickets" element={<RequireAuth><MyBookingsPage /></RequireAuth>} />
              <Route path="bookings" element={<Navigate to="/tickets" replace />} />
              <Route path="organizer" element={<RequireAuth roles={organizer}><OrganizerPage /></RequireAuth>} />
              <Route path="organizer/new" element={<RequireAuth roles={organizer}><EventFormPage /></RequireAuth>} />
              <Route path="organizer/events/:id/edit" element={<RequireAuth roles={organizer}><EventFormPage /></RequireAuth>} />
              <Route path="organizer/events/:id/bookings" element={<RequireAuth roles={organizer}><EventBookingsPage /></RequireAuth>} />
              <Route path="*" element={<NotFound />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  </StrictMode>,
);
