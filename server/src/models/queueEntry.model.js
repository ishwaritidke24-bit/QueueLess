import mongoose from 'mongoose';

const queueEntrySchema = new mongoose.Schema(
  {
    queue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Queue',
      required: [true, 'Queue reference is required'],
    },
    tokenNumber: {
      type: Number,
      required: [true, 'Token number is required'],
      min: [1, 'Token number must be positive'],
    },
    patient: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    guestDisplayName: {
      type: String,
      trim: true,
      default: null,
      maxlength: [100, 'Guest display name cannot exceed 100 characters'],
    },
    guestIdentityId: {
      type: String,
      default: null,
      select: false,
    },
    idempotencyKeyHash: {
      type: String,
      default: null,
      select: false,
    },
    idempotencyOwner: {
      type: String,
      default: null,
      select: false,
    },
    status: {
      type: String,
      enum: ['waiting', 'called', 'serving', 'completed', 'cancelled', 'no_show'],
      default: 'waiting',
      required: true,
    },
  },
  {
    timestamps: true,
    toJSON: {
      transform(_doc, ret) {
        delete ret.guestIdentityId;
        delete ret.idempotencyKeyHash;
        delete ret.idempotencyOwner;
        delete ret.__v;
        return ret;
      },
    },
  }
);

queueEntrySchema.pre('validate', function validateParticipant() {
  if (!this.patient && !this.guestDisplayName) {
    this.invalidate(
      'guestDisplayName',
      'Either a patient reference or a guest display name is required'
    );
  }
});

// Prevent duplicate token numbers within the same queue
queueEntrySchema.index({ queue: 1, tokenNumber: 1 }, { unique: true });
queueEntrySchema.index({ queue: 1, status: 1, tokenNumber: 1 });
queueEntrySchema.index({ patient: 1, createdAt: -1 });
queueEntrySchema.index(
  { queue: 1 },
  {
    unique: true,
    partialFilterExpression: { status: { $in: ['called', 'serving'] } },
  }
);
queueEntrySchema.index(
  { queue: 1, idempotencyKeyHash: 1 },
  {
    unique: true,
    partialFilterExpression: { idempotencyKeyHash: { $type: 'string' } },
  }
);

const QueueEntry = mongoose.model('QueueEntry', queueEntrySchema);

export default QueueEntry;
