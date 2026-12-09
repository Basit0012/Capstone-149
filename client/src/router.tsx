import type { ReactNode } from 'react';
import { createBrowserRouter, Outlet, type RouteObject } from 'react-router';
import { RequireAuth } from './auth/guards';
import { AppShell } from './components/AppShell';
import { PublicLayout } from './components/PublicLayout';
import { AuditPage, ChatbotFeedbackPage, JobsPage } from './pages/admin/AdminPages';
import { UsersPage } from './pages/admin/UsersPage';
import { ApplicationDetailPage, ApplicationsPage } from './pages/ApplicationsPages';
import { CertificateDetailPage, CertificatesPage } from './pages/CertificatesPages';
import { DashboardPage } from './pages/DashboardPage';
import { InstrumentDetailPage, InstrumentFormPage, InstrumentsPage } from './pages/merchant/InstrumentsPages';
import { RemindersPage } from './pages/merchant/RemindersPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { ProfilePage } from './pages/ProfilePage';
import { ForgotPasswordPage, SetPasswordPage, SignInPage, SignUpPage } from './pages/public/AuthPages';
import { HomePage } from './pages/public/HomePage';
import { VerifyPage } from './pages/public/VerifyPage';
import { InspectionPage } from './pages/staff/InspectionPage';
import { LabAssignmentDetailPage, LabAssignmentsPage } from './pages/staff/LabPages';
import { ReviewPage } from './pages/staff/ReviewPage';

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
