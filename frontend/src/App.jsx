import { Navigate, Route, Routes } from 'react-router-dom'
import ClinicDashboardPage from './pages/ClinicDashboardPage'
import LoginPage from './pages/LoginPage'
import MyTokenPage from './pages/MyTokenPage'
import SignupPage from './pages/SignupPage'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/login" replace />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/signup" element={<SignupPage />} />
      <Route path="/my-token" element={<MyTokenPage />} />
      <Route path="/clinic" element={<ClinicDashboardPage />} />
      <Route path="*" element={<Navigate to="/login" replace />} />
    </Routes>
  )
}

