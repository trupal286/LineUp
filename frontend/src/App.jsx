import { Navigate, Route, Routes } from 'react-router-dom'
import MyTokenPage from './pages/MyTokenPage'

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<MyTokenPage />} />
      <Route path="/my-token" element={<MyTokenPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

