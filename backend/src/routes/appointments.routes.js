import { Router } from 'express'
import {
  cancelAppointment,
  createAppointment,
  listAppointments,
} from '../controllers/appointments.controller.js'
import { requireAuth } from '../middleware/auth.middleware.js'

const router = Router()

router.use(requireAuth)

router.get('/', listAppointments)
router.post('/', createAppointment)
router.patch('/:id/cancel', cancelAppointment)

export default router
