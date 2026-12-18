import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import AppShell from './components/AppShell.jsx';
import { LoadingBlock } from './components/ui.jsx';
import { AuthProvider, homeFor, useAuth } from './context/AuthContext.jsx';
import { PatientProvider, usePatient } from './context/PatientContext.jsx';
import { SocketProvider } from './context/SocketContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';

const Landing = lazy(() => import('./pages/public/Landing.jsx'));
const Login = lazy(() => import('./pages/public/Login.jsx'));
const Register = lazy(() => import('./pages/public/Register.jsx'));
const Privacy = lazy(() => import('./pages/public/Legal.jsx').then((m) => ({ default: m.Privacy })));
const Terms = lazy(() => import('./pages/public/Legal.jsx').then((m) => ({ default: m.Terms })));
const PilotReport = lazy(() => import('./pages/admin/PilotReport.jsx'));

const PatientHome = lazy(() => import('./pages/patient/Home.jsx'));
const Assistant = lazy(() => import('./pages/care/Assistant.jsx'));
const Book = lazy(() => import('./pages/care/Book.jsx'));
const Bookings = lazy(() => import('./pages/care/Bookings.jsx'));
const BookingDetail = lazy(() => import('./pages/care/BookingDetail.jsx'));
const Medicines = lazy(() => import('./pages/care/Medicines.jsx'));
const Health = lazy(() => import('./pages/care/Health.jsx'));
const Records = lazy(() => import('./pages/care/Records.jsx'));
const Store = lazy(() => import('./pages/care/Store.jsx'));
const Plans = lazy(() => import('./pages/care/Plans.jsx'));
const Profile = lazy(() => import('./pages/care/Profile.jsx'));
const AlertDetail = lazy(() => import('./pages/care/AlertDetail.jsx'));
const VideoCall = lazy(() => import('./pages/care/VideoCall.jsx'));
const RoomMonitor = lazy(() => import('./pages/care/RoomMonitor.jsx'));
const FamilyDashboard = lazy(() => import('./pages/family/FamilyDashboard.jsx'));
const MonthlyReport = lazy(() => import('./pages/family/MonthlyReport.jsx'));
const LinkPatient = lazy(() => import('./pages/family/LinkPatient.jsx'));

const ProToday = lazy(() => import('./pages/pro/ProToday.jsx'));
const VisitWorkflow = lazy(() => import('./pages/pro/VisitWorkflow.jsx'));
const ProPatients = lazy(() => import('./pages/pro/ProPatients.jsx'));
const ProPatient = lazy(() => import('./pages/pro/ProPatient.jsx'));
const Earnings = lazy(() => import('./pages/pro/Earnings.jsx'));
const ProAlerts = lazy(() => import('./pages/pro/ProAlerts.jsx'));

const AdminOverview = lazy(() => import('./pages/admin/Overview.jsx'));
const AdminInsights = lazy(() => import('./pages/admin/Insights.jsx'));
const AdminEmergencies = lazy(() => import('./pages/admin/Emergencies.jsx'));
const AdminBookings = lazy(() => import('./pages/admin/AdminBookings.jsx'));
const AdminPeople = lazy(() => import('./pages/admin/People.jsx'));
const AdminOrders = lazy(() => import('./pages/admin/Orders.jsx'));
const AdminEnquiries = lazy(() => import('./pages/admin/Enquiries.jsx'));
const AdminSystem = lazy(() => import('./pages/admin/System.jsx'));
const AdminPartners = lazy(() => import('./pages/admin/Partners.jsx'));
const AdminIcu = lazy(() => import('./pages/admin/HomeIcu.jsx'));
const partnerPage = (name) => lazy(() => import('./pages/partner/Partner.jsx').then((m) => ({ default: m[name] })));
const PartnerHome = partnerPage('PartnerHome');
const LabVisits = partnerPage('LabVisits');
const PartnerOrders = partnerPage('PartnerOrders');
const CorporateMembers = partnerPage('CorporateMembers');
const Policyholders = partnerPage('Policyholders');
const NotFound = lazy(() => import('./pages/NotFound.jsx'));

function Loading() {
  return (
    <div style={{ padding: 32 }}>
      <LoadingBlock />
    </div>
  );
}

function RequireAuth({ roles, children }) {
  const { user, ready } = useAuth();
  const location = useLocation();
  if (!ready) return <Loading />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user)} replace />;
  return children;
}

/** Family members must link a patient before patient-scoped pages make sense. */
function NeedsPatient({ children }) {
  const { user } = useAuth();
  const { patientId, loaded } = usePatient();
  if (user.role !== 'family') return children;
  if (!loaded) return <LoadingBlock />;
  if (!patientId) return <Navigate to="/family/link" replace />;
  return children;
}

function PublicOnly({ children }) {
  const { user, ready } = useAuth();
  if (!ready) return <Loading />;
  if (user) return <Navigate to={homeFor(user)} replace />;
  return children;
}

const CARE = ['patient', 'family'];

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <SocketProvider>
          <PatientProvider>
            <Suspense fallback={<Loading />}>
              <Routes>
                <Route path="/" element={<Landing />} />
                <Route path="/login" element={<PublicOnly><Login /></PublicOnly>} />
                <Route path="/register" element={<PublicOnly><Register /></PublicOnly>} />
                <Route path="/privacy" element={<Privacy />} />
                <Route path="/terms" element={<Terms />} />

                <Route element={<RequireAuth><AppShell /></RequireAuth>}>
                  <Route path="/home" element={<RequireAuth roles={['patient']}><PatientHome /></RequireAuth>} />
                  <Route path="/family" element={<RequireAuth roles={['family']}><NeedsPatient><FamilyDashboard /></NeedsPatient></RequireAuth>} />
                  <Route path="/family/link" element={<RequireAuth roles={['family']}><LinkPatient /></RequireAuth>} />
                  <Route path="/report" element={<RequireAuth roles={CARE}><NeedsPatient><MonthlyReport /></NeedsPatient></RequireAuth>} />
                  <Route path="/assistant" element={<RequireAuth roles={CARE}><NeedsPatient><Assistant /></NeedsPatient></RequireAuth>} />
                  <Route path="/book" element={<RequireAuth roles={CARE}><NeedsPatient><Book /></NeedsPatient></RequireAuth>} />
                  <Route path="/bookings" element={<RequireAuth roles={CARE}><NeedsPatient><Bookings /></NeedsPatient></RequireAuth>} />
                  <Route path="/bookings/:id" element={<BookingDetail />} />
                  <Route path="/visit/:id/call" element={<VideoCall />} />
                  <Route path="/medicines" element={<RequireAuth roles={CARE}><NeedsPatient><Medicines /></NeedsPatient></RequireAuth>} />
                  <Route path="/health" element={<RequireAuth roles={CARE}><NeedsPatient><Health /></NeedsPatient></RequireAuth>} />
                  <Route path="/records" element={<RequireAuth roles={CARE}><NeedsPatient><Records /></NeedsPatient></RequireAuth>} />
                  <Route path="/store" element={<RequireAuth roles={CARE}><NeedsPatient><Store /></NeedsPatient></RequireAuth>} />
                  <Route path="/plans" element={<RequireAuth roles={CARE}><NeedsPatient><Plans /></NeedsPatient></RequireAuth>} />
                  <Route path="/monitor" element={<RequireAuth roles={CARE}><NeedsPatient><RoomMonitor /></NeedsPatient></RequireAuth>} />
                  <Route path="/alerts/:id" element={<AlertDetail />} />
                  <Route path="/profile" element={<Profile />} />

                  <Route path="/pro" element={<RequireAuth roles={['professional']}><ProToday /></RequireAuth>} />
                  <Route path="/pro/visits/:id" element={<RequireAuth roles={['professional']}><VisitWorkflow /></RequireAuth>} />
                  <Route path="/pro/patients" element={<RequireAuth roles={['professional']}><ProPatients /></RequireAuth>} />
                  <Route path="/pro/patients/:id" element={<RequireAuth roles={['professional']}><ProPatient /></RequireAuth>} />
                  <Route path="/pro/earnings" element={<RequireAuth roles={['professional']}><Earnings /></RequireAuth>} />
                  <Route path="/pro/alerts" element={<RequireAuth roles={['professional']}><ProAlerts /></RequireAuth>} />

                  <Route path="/admin" element={<RequireAuth roles={['admin']}><AdminOverview /></RequireAuth>} />
                  <Route path="/admin/insights" element={<RequireAuth roles={['admin']}><AdminInsights /></RequireAuth>} />
                  <Route path="/admin/alerts" element={<RequireAuth roles={['admin']}><AdminEmergencies /></RequireAuth>} />
                  <Route path="/admin/bookings" element={<RequireAuth roles={['admin']}><AdminBookings /></RequireAuth>} />
                  <Route path="/admin/people" element={<RequireAuth roles={['admin']}><AdminPeople /></RequireAuth>} />
                  <Route path="/admin/orders" element={<RequireAuth roles={['admin']}><AdminOrders /></RequireAuth>} />
                  <Route path="/admin/enquiries" element={<RequireAuth roles={['admin']}><AdminEnquiries /></RequireAuth>} />
                  <Route path="/admin/system" element={<RequireAuth roles={['admin']}><AdminSystem /></RequireAuth>} />
                  <Route path="/admin/partners" element={<RequireAuth roles={['admin']}><AdminPartners /></RequireAuth>} />
                  <Route path="/admin/icu" element={<RequireAuth roles={['admin']}><AdminIcu /></RequireAuth>} />
                  <Route path="/admin/pilot" element={<RequireAuth roles={['admin']}><PilotReport /></RequireAuth>} />

                  <Route path="/partner" element={<RequireAuth roles={['partner']}><PartnerHome /></RequireAuth>} />
                  <Route path="/partner/lab" element={<RequireAuth roles={['partner']}><LabVisits /></RequireAuth>} />
                  <Route path="/partner/orders" element={<RequireAuth roles={['partner']}><PartnerOrders /></RequireAuth>} />
                  <Route path="/partner/members" element={<RequireAuth roles={['partner']}><CorporateMembers /></RequireAuth>} />
                  <Route path="/partner/policyholders" element={<RequireAuth roles={['partner']}><Policyholders /></RequireAuth>} />
                  <Route path="*" element={<NotFound />} />
                </Route>
              </Routes>
            </Suspense>
          </PatientProvider>
        </SocketProvider>
      </AuthProvider>
    </ToastProvider>
  );
}
