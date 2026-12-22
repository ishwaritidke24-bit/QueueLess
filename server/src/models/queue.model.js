import mongoose from 'mongoose';

const queueSchema = new mongoose.Schema(
  {
    clinic: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Clinic',
      required: [true, 'Clinic reference is required'],
    },
    queueDate: {
      type: Date,
      required: [true, 'Queue date is required'],
    },
    status: {
      type: String,
      enum: ['active', 'paused', 'closed'],
      default: 'active',
      required: true,
    },
    averageServiceDuration: {
      type: Number,
      default: 10,
      min: [1, 'Average service duration must be at least 1 minute'],
    },
    config: {
      maxCapacity: {
        type: Number,
        default: 100,
        min: [1, 'Max capacity must be at least 1'],
      },
      allowGuestJoin: {
        type: Boolean,
        default: true,
      },
      tokenPrefix: {
        type: String,
        default: '',
        trim: true,
        maxlength: [10, 'Token prefix cannot exceed 10 characters'],
      },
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

queueSchema.index({ clinic: 1, queueDate: 1 }, { unique: true });
queueSchema.index({ status: 1, queueDate: 1 });

const Queue = mongoose.model('Queue', queueSchema);

export default Queue;
