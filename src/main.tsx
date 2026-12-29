import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import "./styles.css";
import "./extended.css";
import "./members.css";
import "./community.css";
import "./college-ranking.css";
import { AuthProvider } from "./state/auth";
import { Layout, Leaderboard, Pill, Protected } from "./components/ui";
import { About, Callback, Contact, Landing, Login, Onboarding } from "./pages/public";
import {
  Contributions,
  Dashboard,
  Notifications,
  Profile,
  SettingsPage,
} from "./pages/member";
import {
  AdminCampusPage,
  AdminOverview,
  AdminShell,
  Communities,
  Reports,
  Scoring,
  UsersPage,
} from "./pages/admin";
import { Achievements, CollegeRankings, Members, Repositories, Universities, UniversityProfile } from "./pages/league";
import { Community } from "./pages/community";
import { BountiesPage, DiscoverPage, PricingPage, TalentPage } from "./pages/ecosystem";
import {
  CampusFacultyDashboard,
  CampusHubPage,
  CampusInvitesPage,
  CampusPrintableReport,
  CampusStudentDashboard,
  JoinLeaguePage,
} from "./pages/campus";

function NotFound() {
  return (
    <section className="not-found">
      <div>
        <Pill>404</Pill>
        <h1>This branch doesn’t exist.</h1>
        <p>The page you’re looking for has moved or never made it past review.</p>
        <Link className="button dark" to="/">
          Back to home <ArrowRight size={16} />
        </Link>
      </div>
    </section>
  );
}

function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<Landing />} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/login" element={<Login />} />
        <Route path="/auth/callback" element={<Callback />} />
        <Route path="/discover" element={<DiscoverPage />} />
        <Route path="/bounties" element={<BountiesPage />} />
        <Route path="/talent" element={<TalentPage />} />
        <Route path="/pricing" element={<PricingPage />} />
        <Route path="/leaderboard" element={<Leaderboard />} />
        <Route path="/u/:username" element={<Profile />} />
        <Route path="/join/:code" element={<JoinLeaguePage />} />
        <Route element={<Protected />}>
          <Route path="/campus" element={<CampusHubPage />} />
          <Route path="/campus/invites" element={<CampusInvitesPage />} />
          <Route path="/campus/leagues/:leagueId/invites" element={<CampusInvitesPage />} />
          <Route path="/campus/leagues/:leagueId/dashboard" element={<CampusFacultyDashboard />} />
          <Route path="/campus/leagues/:leagueId/report" element={<CampusPrintableReport />} />
          <Route path="/campus/leagues/:leagueId/me" element={<CampusStudentDashboard />} />
          <Route path="/onboarding" element={<Onboarding />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/universities" element={<Universities />} />
          <Route path="/university/jecrc" element={<UniversityProfile />} />
          <Route path="/university/jecrc/members" element={<Members />} />
          <Route path="/university/jecrc/rankings" element={<CollegeRankings />} />
          <Route path="/contributions" element={<Contributions />} />
          <Route path="/profile" element={<Profile editable />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/repositories" element={<Repositories />} />
          <Route path="/achievements" element={<Achievements />} />
          <Route path="/community" element={<Community />} />
        </Route>
      </Route>
      <Route element={<Protected admin />}>
        <Route element={<AdminShell />}>
          <Route path="/admin" element={<AdminOverview />} />
          <Route path="/admin/campus" element={<AdminCampusPage />} />
          <Route path="/admin/communities" element={<Communities />} />
          <Route path="/admin/users" element={<UsersPage />} />
          <Route path="/admin/scoring" element={<Scoring />} />
          <Route path="/admin/reports" element={<Reports />} />
        </Route>
      </Route>
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}

function ErrorBoundary({ children }: { children: React.ReactNode }) {
  const [error, setError] = useState(false);
  React.useEffect(() => {
    const handler = () => setError(true);
    window.addEventListener("error", handler);
    return () => window.removeEventListener("error", handler);
  }, []);
  return error ? <NotFound /> : <>{children}</>;
}

const client = new QueryClient({
  defaultOptions: { queries: { staleTime: 60000, retry: 1 } },
});

createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <AuthProvider>
            <App />
          </AuthProvider>
        </BrowserRouter>
      </QueryClientProvider>
    </ErrorBoundary>
  </React.StrictMode>,
);
