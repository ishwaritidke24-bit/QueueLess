import * as clinicService from '../services/clinic.service.js';

export async function discoverClinic(req, res, next) {
  try {
    const data = await clinicService.discoverClinicByCode(req.params.clinicCode);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function createClinic(req, res, next) {
  try {
    const data = await clinicService.createClinic(req.user.id, req.body);
    res.status(201).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function listClinics(req, res, next) {
  try {
    const data = await clinicService.listAdminClinics(req.user.id);
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function getClinic(req, res, next) {
  try {
    const data = await clinicService.getAdminClinic(
      req.params.clinicId,
      req.user.id
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function updateClinic(req, res, next) {
  try {
    const data = await clinicService.updateClinic(
      req.params.clinicId,
      req.user.id,
      req.body
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function updateClinicStatus(req, res, next) {
  try {
    const data = await clinicService.updateClinicStatus(
      req.params.clinicId,
      req.user.id,
      req.body.isActive
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function assignStaff(req, res, next) {
  try {
    const data = await clinicService.assignStaffToClinic(
      req.params.clinicId,
      req.user.id,
      req.body.email
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}

export async function removeStaff(req, res, next) {
  try {
    const data = await clinicService.removeStaffFromClinic(
      req.params.clinicId,
      req.user.id,
      req.params.staffId
    );
    res.status(200).json({ success: true, data });
  } catch (error) {
    next(error);
  }
}
