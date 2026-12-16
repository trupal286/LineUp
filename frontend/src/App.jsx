import { Navigate, Route, Routes } from 'react-router-dom'
import ProtectedRoute from './components/ProtectedRoute'
import BookAppointmentPage from './pages/BookAppointmentPage'
import ClinicDashboardPage from './pages/ClinicDashboardPage'
import LoginPage from './pages/LoginPage'
import MyTokenPage from './pages/MyTokenPage'
import PatientFormPage from './pages/PatientFormPage'
import PatientsPage from './pages/PatientsPage'
import SignupPage from './pages/SignupPage'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />

      <Route element={<ProtectedRoute />}>
        <Route path="/my-token" element={<MyTokenPage />} />
        <Route path="/patients" element={<PatientsPage />} />
        <Route path="/patients/new" element={<PatientFormPage />} />
        <Route path="/patients/:id/edit" element={<PatientFormPage />} />
        <Route path="/book" element={<BookAppointmentPage />} />
        <Route path="/clinic" element={<ClinicDashboardPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}

