import Clinic from '../models/clinic.model.js';
import Queue from '../models/queue.model.js';
import User from '../models/user.model.js';

function httpError(statusCode, message) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function serializeAdminClinic(clinic) {
  return {
    id: clinic._id.toString(),
    name: clinic.name,
    address: clinic.address,
    clinicCode: clinic.clinicCode,
    isActive: clinic.isActive,
    staff: Array.isArray(clinic.staff)
      ? clinic.staff.map((member) =>
          member && typeof member === 'object' && member.email
            ? {
                id: member._id.toString(),
                name: member.name,
                email: member.email,
                role: member.role,
              }
            : { id: String(member) }
        )
      : [],
    createdAt: clinic.createdAt,
    updatedAt: clinic.updatedAt,
  };
}

async function getOwnedClinicOrThrow(clinicId, adminUserId) {
  const clinic = await Clinic.findById(clinicId).populate(
    'staff',
    'name email role'
  );
  if (!clinic) {
    throw httpError(404, 'Clinic not found');
  }
  if (!clinic.isOwnedBy(adminUserId)) {
    throw httpError(403, 'You do not have permission to manage this clinic');
  }
  return clinic;
}

export async function discoverClinicByCode(clinicCode) {
  const clinic = await Clinic.findOne({ clinicCode }).select(
    '_id name address clinicCode isActive'
  );
  if (!clinic) {
    throw httpError(404, 'Clinic not found');
  }
  if (!clinic.isActive) {
    throw httpError(409, 'Clinic is currently inactive');
  }

  const activeQueue = await Queue.findOne({
    clinic: clinic._id,
    status: { $in: ['active', 'paused'] },
  })
    .sort({ queueDate: -1 })
    .select('_id queueDate status averageServiceDuration config');

  return {
    clinic: {
      id: clinic._id.toString(),
      name: clinic.name,
      address: clinic.address,
      clinicCode: clinic.clinicCode,
      isActive: clinic.isActive,
    },
    activeQueue: activeQueue
      ? {
          id: activeQueue._id.toString(),
          queueDate: activeQueue.queueDate,
          status: activeQueue.status,
          averageServiceDuration: activeQueue.averageServiceDuration,
          allowGuestJoin: activeQueue.config?.allowGuestJoin ?? true,
          tokenPrefix: activeQueue.config?.tokenPrefix ?? '',
        }
      : null,
  };
}

export async function createClinic(adminUserId, input) {
  const existing = await Clinic.findOne({ clinicCode: input.clinicCode });
  if (existing) {
    throw httpError(409, 'Clinic code is already in use');
  }

  const clinic = await Clinic.create({
    name: input.name,
    address: input.address,
    clinicCode: input.clinicCode,
    owner: adminUserId,
  });

  return serializeAdminClinic(clinic);
}

export async function listAdminClinics(adminUserId) {
  const clinics = await Clinic.find({ owner: adminUserId })
    .sort({ createdAt: -1 })
    .populate('staff', 'name email role');

  return clinics.map(serializeAdminClinic);
}

export async function getAdminClinic(clinicId, adminUserId) {
  const clinic = await getOwnedClinicOrThrow(clinicId, adminUserId);
  return serializeAdminClinic(clinic);
}

export async function updateClinic(clinicId, adminUserId, input) {
  const clinic = await getOwnedClinicOrThrow(clinicId, adminUserId);

  if (input.clinicCode && input.clinicCode !== clinic.clinicCode) {
    const conflict = await Clinic.findOne({
      clinicCode: input.clinicCode,
      _id: { $ne: clinic._id },
    });
    if (conflict) {
      throw httpError(409, 'Clinic code is already in use');
    }
  }

  if (input.name !== undefined) clinic.name = input.name;
  if (input.address !== undefined) clinic.address = input.address;
  if (input.clinicCode !== undefined) clinic.clinicCode = input.clinicCode;
  if (input.isActive !== undefined) clinic.isActive = input.isActive;

  await clinic.save();
  return serializeAdminClinic(clinic);
}

export async function updateClinicStatus(clinicId, adminUserId, isActive) {
  const clinic = await getOwnedClinicOrThrow(clinicId, adminUserId);
  clinic.isActive = isActive;
  await clinic.save();
  return serializeAdminClinic(clinic);
}

export async function assignStaffToClinic(clinicId, adminUserId, staffEmail) {
  const clinic = await getOwnedClinicOrThrow(clinicId, adminUserId);

  const staffUser = await User.findOne({ email: staffEmail }).select(
    '_id name email role'
  );
  if (!staffUser) {
    throw httpError(404, 'No user found with that email');
  }
  if (staffUser.role !== 'staff') {
    throw httpError(400, 'Only users with the staff role can be assigned');
  }

  const alreadyAssigned = clinic.staff.some(
    (member) => member._id.toString() === staffUser._id.toString()
  );
  if (alreadyAssigned) {
    throw httpError(409, 'Staff member is already assigned to this clinic');
  }

  clinic.staff.push(staffUser._id);
  await clinic.save();
  await clinic.populate('staff', 'name email role');

  return serializeAdminClinic(clinic);
}

export async function removeStaffFromClinic(clinicId, adminUserId, staffId) {
  const clinic = await getOwnedClinicOrThrow(clinicId, adminUserId);

  const beforeCount = clinic.staff.length;
  clinic.staff = clinic.staff.filter(
    (member) => member._id.toString() !== staffId
  );

  if (clinic.staff.length === beforeCount) {
    throw httpError(404, 'Staff member is not assigned to this clinic');
  }

  await clinic.save();
  await clinic.populate('staff', 'name email role');

  return serializeAdminClinic(clinic);
}
