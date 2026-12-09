import { lazy, type ComponentType, type ReactNode } from 'react';
import { createBrowserRouter, Outlet, type RouteObject } from 'react-router';
import { RequireAuth } from './auth/guards';
import { AppShell } from './components/AppShell';
import { PublicLayout } from './components/PublicLayout';
import { NotFoundPage } from './pages/NotFoundPage';

// Each page module becomes its own chunk, fetched the first time a route
// renders it. The layouts wrap their <Outlet> in <Suspense>, so the header
// and navigation stay on screen while a page loads.
function page<M, K extends keyof M>(load: () => Promise<M>, name: K) {
  return lazy(async () => ({ default: (await load())[name] as ComponentType }));
}

const admin = () => import('./pages/admin/AdminPages');
const applications = () => import('./pages/ApplicationsPages');
const certificates = () => import('./pages/CertificatesPages');
const instruments = () => import('./pages/merchant/InstrumentsPages');
const auth = () => import('./pages/public/AuthPages');
const lab = () => import('./pages/staff/LabPages');

const AuditPage = page(admin, 'AuditPage');
const ChatbotFeedbackPage = page(admin, 'ChatbotFeedbackPage');
const JobsPage = page(admin, 'JobsPage');
const UsersPage = page(() => import('./pages/admin/UsersPage'), 'UsersPage');
const ApplicationsPage = page(applications, 'ApplicationsPage');
const ApplicationDetailPage = page(applications, 'ApplicationDetailPage');
const CertificatesPage = page(certificates, 'CertificatesPage');
const CertificateDetailPage = page(certificates, 'CertificateDetailPage');
const DashboardPage = page(() => import('./pages/DashboardPage'), 'DashboardPage');
const InstrumentsPage = page(instruments, 'InstrumentsPage');
const InstrumentFormPage = page(instruments, 'InstrumentFormPage');
const InstrumentDetailPage = page(instruments, 'InstrumentDetailPage');
const RemindersPage = page(() => import('./pages/merchant/RemindersPage'), 'RemindersPage');
const ProfilePage = page(() => import('./pages/ProfilePage'), 'ProfilePage');
const SignInPage = page(auth, 'SignInPage');
const SignUpPage = page(auth, 'SignUpPage');
const ForgotPasswordPage = page(auth, 'ForgotPasswordPage');
const SetPasswordPage = page(auth, 'SetPasswordPage');
const HomePage = page(() => import('./pages/public/HomePage'), 'HomePage');
const VerifyPage = page(() => import('./pages/public/VerifyPage'), 'VerifyPage');
const InspectionPage = page(() => import('./pages/staff/InspectionPage'), 'InspectionPage');
const LabAssignmentsPage = page(lab, 'LabAssignmentsPage');
const LabAssignmentDetailPage = page(lab, 'LabAssignmentDetailPage');
const ReviewPage = page(() => import('./pages/staff/ReviewPage'), 'ReviewPage');

const guard = (element: ReactNode, opts: Omit<Parameters<typeof RequireAuth>[0], 'children'> = {}) => (
  <RequireAuth {...opts}>{element}</RequireAuth>
);

export const routes: RouteObject[] = [
  {
    element: <PublicLayout />,
    children: [
      { index: true, element: <HomePage /> },
      { path: 'verify', element: <VerifyPage /> },
      { path: 'verify/:certificateNumber', element: <VerifyPage /> },
      { path: 'sign-in', element: <SignInPage /> },
      { path: 'sign-up', element: <SignUpPage /> },
      { path: 'forgot-password', element: <ForgotPasswordPage /> },
      { path: 'auth/set-password', element: <SetPasswordPage /> },
    ],
  },
  {
    element: guard(<AppShell />),
    children: [
      { path: 'dashboard', element: <DashboardPage /> },
      { path: 'profile', element: <ProfilePage /> },
      { path: 'instruments', element: guard(<InstrumentsPage />, { roles: ['merchant', 'admin', 'officer', 'lab'] }) },
      { path: 'instruments/new', element: guard(<InstrumentFormPage />, { roles: ['merchant'] }) },
      { path: 'instruments/:id', element: <InstrumentDetailPage /> },
      { path: 'instruments/:id/edit', element: guard(<InstrumentFormPage />, { roles: ['merchant'] }) },
      { path: 'applications', element: guard(<ApplicationsPage />, { roles: ['merchant', 'admin', 'officer'] }) },
      { path: 'applications/:id', element: <ApplicationDetailPage /> },
      { path: 'applications/:id/inspection', element: guard(<InspectionPage />, { roles: ['admin', 'officer', 'lab'] }) },
      { path: 'applications/:id/review', element: guard(<ReviewPage />, { approver: true }) },
      { path: 'certificates', element: guard(<CertificatesPage />, { roles: ['merchant', 'admin', 'officer'] }) },
      { path: 'certificates/:id', element: <CertificateDetailPage /> },
      { path: 'reminders', element: guard(<RemindersPage />, { roles: ['merchant', 'admin'] }) },
      { path: 'lab-assignments', element: guard(<LabAssignmentsPage />, { roles: ['lab', 'admin'] }) },
      { path: 'lab-assignments/:id', element: guard(<LabAssignmentDetailPage />, { roles: ['lab', 'admin'] }) },
      {
        path: 'admin',
        element: guard(<Outlet />, { roles: ['admin'] }),
        children: [
          { path: 'users', element: <UsersPage /> },
          { path: 'audit', element: <AuditPage /> },
          { path: 'jobs', element: <JobsPage /> },
          { path: 'chatbot-feedback', element: <ChatbotFeedbackPage /> },
        ],
      },
    ],
  },
  { element: <PublicLayout />, children: [{ path: '*', element: <NotFoundPage /> }] },
];

export const createRouter = () => createBrowserRouter(routes);
