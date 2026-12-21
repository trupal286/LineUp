import { Router } from 'express'
import {
  generateSlotsHandler,
  listSlots,
} from '../controllers/slots.controller.js'
import {
  requireAuth,
  requireClinicStaff,
} from '../middleware/auth.middleware.js'

const router = Router()

router.get('/', listSlots)
router.post('/generate', requireAuth, requireClinicStaff, generateSlotsHandler)

export default router
