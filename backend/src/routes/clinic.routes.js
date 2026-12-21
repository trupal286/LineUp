import { Router } from 'express'
import {
  callNextPatient,
  createClinicSlot,
  finishCurrentPatient,
  getClinicDashboard,
  issueWalkInToken,
  listClinicSlots,
  markNoShow,
  updateClinicSettings,
  updateClinicSlot,
} from '../controllers/clinic.controller.js'
import {
  requireAuth,
  requireClinicStaff,
} from '../middleware/auth.middleware.js'

const router = Router()

router.use(requireAuth, requireClinicStaff)

router.get('/dashboard', getClinicDashboard)
router.post('/queue/call-next', callNextPatient)
router.post('/queue/no-show', markNoShow)
router.post('/queue/finish', finishCurrentPatient)
router.post('/walk-in', issueWalkInToken)
router.patch('/settings', updateClinicSettings)
router.get('/slots', listClinicSlots)
router.post('/slots', createClinicSlot)
router.patch('/slots/:id', updateClinicSlot)

export default router
