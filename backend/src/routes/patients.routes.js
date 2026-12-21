import { Router } from 'express'
import {
  createPatient,
  deletePatient,
  getPatientById,
  listPatients,
  updatePatient,
} from '../controllers/patients.controller.js'
import { requireAuth } from '../middleware/auth.middleware.js'

const router = Router()

router.use(requireAuth)

router.get('/', listPatients)
router.get('/:id', getPatientById)
router.post('/', createPatient)
router.put('/:id', updatePatient)
router.delete('/:id', deletePatient)

export default router
