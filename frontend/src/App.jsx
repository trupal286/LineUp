import { Navigate, Route, Routes } from 'react-router-dom'
import ProtectedRoute from './components/ProtectedRoute'
import BookAppointmentPage from './pages/BookAppointmentPage'
import CheckInPage from './pages/CheckInPage'
import ClinicDashboardPage from './pages/ClinicDashboardPage'
import LoginPage from './pages/LoginPage'
import MyTokenPage from './pages/MyTokenPage'
import PatientFormPage from './pages/PatientFormPage'
import PatientsPage from './pages/PatientsPage'
import SignupPage from './pages/SignupPage'

const STAFF_ROLES = ['admin', 'receptionist', 'doctor']
const PATIENT_ROLES = ['patient']

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />

      <Route element={<ProtectedRoute allowedRoles={PATIENT_ROLES} />}>
        <Route path="/my-token" element={<MyTokenPage />} />
        <Route path="/check-in" element={<CheckInPage />} />
        <Route path="/patients" element={<PatientsPage />} />
        <Route path="/patients/new" element={<PatientFormPage />} />
        <Route path="/patients/:id/edit" element={<PatientFormPage />} />
        <Route path="/book" element={<BookAppointmentPage />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={STAFF_ROLES} />}>
        <Route path="/clinic" element={<ClinicDashboardPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}
