import { getPatientQueueHistory } from '../services/patient.service.js';

export async function getMyQueueHistory(req, res, next) {
  try {
    const data = await getPatientQueueHistory(req.user.id, req.validatedQuery);
    res.status(200).json({
      success: true,
      data,
    });
  } catch (error) {
    next(error);
  }
}
