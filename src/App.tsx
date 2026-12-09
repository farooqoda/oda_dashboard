import { useEffect, useRef } from 'react';
import { Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { readAuthLink } from './lib/authLink';
import { RequireAuth } from './components/RequireAuth';
import { TopBar } from './components/TopBar';
import { AuthProvider } from './data/AuthProvider';
import { LeadsProvider } from './data/LeadsProvider';
import { AnalyticsPage } from './pages/AnalyticsPage';
import { AutopilotPage } from './pages/AutopilotPage';
import { CommentsPage } from './pages/CommentsPage';
import { DashboardPage } from './pages/DashboardPage';
import { LeadsPage } from './pages/LeadsPage';
import { LoginPage } from './pages/LoginPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OutreachPage } from './pages/OutreachPage';
import { PromptsPage } from './pages/PromptsPage';
import { BulkLeadsPage } from './pages/BulkLeadsPage';
import { PostsPage } from './pages/PostsPage';
import { ResetPasswordPage } from './pages/ResetPasswordPage';
import { PublishPage } from './pages/PublishPage';
import { SettingsPage } from './pages/SettingsPage';
import { SignUpPage } from './pages/SignUpPage';
import { TeamPage } from './pages/TeamPage';
import { ManageTeamsPage } from './pages/ManageTeamsPage';
import { WebsiteChatPage } from './pages/WebsiteChatPage';
import { CustomersPage } from './pages/CustomersPage';
import { SendersPage } from './pages/SendersPage';
import { AgencyPage } from './pages/AgencyPage';
import { AgencyBoxPage } from './pages/AgencyBoxPage';
import { ClientReportPage } from './pages/ClientReportPage';
import { FeaturesAdminPage } from './pages/FeaturesAdminPage';
import { FeatureGate } from './components/FeatureGate';
import { ListsPage } from './pages/ListsPage';

function Shell() {
  return (
    <div className="min-h-screen">
      <TopBar />
      <div>
        <main className="mx-auto max-w-[1600px] px-4 pb-10 pt-6 sm:px-6 lg:px-8">
          <Routes>
            <Route path="/" element={<DashboardPage />} />
            <Route path="/leads" element={<FeatureGate feature="find_people"><LeadsPage /></FeatureGate>} />
            <Route path="/outreach" element={<FeatureGate feature="message_studio"><OutreachPage /></FeatureGate>} />
            <Route path="/posts" element={<FeatureGate feature="conversations"><PostsPage /></FeatureGate>} />
            <Route path="/autopilot" element={<FeatureGate feature="autopilot"><AutopilotPage /></FeatureGate>} />
            <Route path="/comments" element={<FeatureGate feature="comments"><CommentsPage /></FeatureGate>} />
            <Route path="/prompts" element={<FeatureGate feature="prompts"><PromptsPage /></FeatureGate>} />
            <Route path="/bulk-leads" element={<FeatureGate feature="people_search"><BulkLeadsPage /></FeatureGate>} />
            <Route path="/lists" element={<FeatureGate feature="lead_lists"><ListsPage /></FeatureGate>} />
            <Route path="/lists/:id" element={<FeatureGate feature="lead_lists"><ListsPage /></FeatureGate>} />
            <Route path="/publish" element={<FeatureGate feature="publish"><PublishPage /></FeatureGate>} />
            <Route path="/analytics" element={<FeatureGate feature="analytics"><AnalyticsPage /></FeatureGate>} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/team" element={<TeamPage />} />
            <Route path="/team/manage" element={<ManageTeamsPage />} />
            <Route path="/team/features" element={<FeaturesAdminPage />} />
            <Route path="/team/website-chat" element={<WebsiteChatPage />} />
            <Route path="/team/customers" element={<CustomersPage />} />
            <Route path="/team/senders" element={<SendersPage />} />
            <Route path="/agency" element={<FeatureGate feature="agency"><AgencyPage /></FeatureGate>} />
            <Route path="/agency/report/:clientId" element={<ClientReportPage />} />
            <Route path="/agency/box" element={<AgencyBoxPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}

/**
 * Emailed links can land on any address — Supabase falls back to the Site URL
 * whenever the requested one is not on its allow-list. Once, on first load,
 * send a reset link to the new-password form and a failed link to sign-in
 * with an explanation, instead of letting the normal gate swallow it.
 */
function EmailLinkRedirect() {
  const navigate = useNavigate();
  const location = useLocation();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    if (location.pathname === '/reset-password') return; // that page handles its own link
    const link = readAuthLink();
    if (link.isRecovery) navigate('/reset-password', { replace: true });
    else if (link.errorCode) navigate('/login', { replace: true, state: { linkError: link.errorCode } });
  }, [location.pathname, navigate]);
  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <EmailLinkRedirect />
      <Routes>
        {/* Public. These are the only routes reachable without a session.
            /reset-password is here, not behind RequireAuth, on purpose: the
            recovery link itself signs the browser in, and routing it through
            the normal gate would resolve that as an ordinary sign-in and
            drop an already-linked user straight onto the dashboard instead
            of showing the new-password form — see ResetPasswordPage.tsx. */}
        <Route path="/login" element={<LoginPage />} />
        <Route path="/signup" element={<SignUpPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />

        {/* Everything else. LeadsProvider mounts inside the gate, so no query
            is ever issued before the user is authenticated. */}
        <Route
          path="*"
          element={
            <RequireAuth>
              <LeadsProvider>
                <Shell />
              </LeadsProvider>
            </RequireAuth>
          }
        />
      </Routes>
    </AuthProvider>
  );
}
