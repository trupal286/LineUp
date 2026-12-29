import { Router } from 'express'
import {
  checkInToken,
  getMyToken,
  updateTokenPriority,
} from '../controllers/tokens.controller.js'
import {
  requireAuth,
  requireClinicStaff,
} from '../middleware/auth.middleware.js'

const router = Router()

router.use(requireAuth)

router.get('/my', getMyToken)
router.post('/:id/check-in', checkInToken)
router.patch('/:id/priority', requireClinicStaff, updateTokenPriority)

export default router
