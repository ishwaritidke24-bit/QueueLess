import mongoose from 'mongoose';

const clinicSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Clinic name is required'],
      trim: true,
      maxlength: [150, 'Clinic name cannot exceed 150 characters'],
    },
    address: {
      type: String,
      required: [true, 'Clinic address is required'],
      trim: true,
      maxlength: [300, 'Clinic address cannot exceed 300 characters'],
    },
    clinicCode: {
      type: String,
      required: [true, 'Clinic code is required'],
      unique: true,
      uppercase: true,
      trim: true,
    },
    owner: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Clinic owner is required'],
      index: true,
    },
    staff: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
      },
    ],
    isActive: {
      type: Boolean,
      default: true,
      index: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

clinicSchema.methods.isOwnedBy = function isOwnedBy(userId) {
  if (!userId || !this.owner) {
    return false;
  }
  return this.owner.toString() === userId.toString();
};

clinicSchema.methods.canAccess = function canAccess(user) {
  if (!user || user.isGuest) {
    return false;
  }
  if (user.role === 'admin' && this.isOwnedBy(user.id || user._id)) {
    return true;
  }
  if (user.role === 'staff') {
    const uid = (user.id || user._id)?.toString();
    return (
      this.isOwnedBy(uid) ||
      this.staff.some((staffId) => staffId.toString() === uid)
    );
  }
  return false;
};

clinicSchema.index({ staff: 1 });

const Clinic = mongoose.model('Clinic', clinicSchema);

export default Clinic;
