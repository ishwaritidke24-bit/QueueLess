import mongoose from 'mongoose';

const serviceRecordSchema = new mongoose.Schema(
  {
    queueEntry: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'QueueEntry',
      required: [true, 'Queue entry reference is required'],
      unique: true,
    },
    startedAt: {
      type: Date,
      required: [true, 'Service start timestamp is required'],
    },
    completedAt: {
      type: Date,
      default: null,
    },
    durationSeconds: {
      type: Number,
      default: null,
      min: [0, 'Service duration cannot be negative'],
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

serviceRecordSchema.pre('save', function calculateDuration() {
  if (this.startedAt && this.completedAt) {
    const diffMs = this.completedAt.getTime() - this.startedAt.getTime();
    this.durationSeconds = Math.max(0, Math.round(diffMs / 1000));
  }
});

serviceRecordSchema.index({ completedAt: -1, durationSeconds: 1 });

const ServiceRecord = mongoose.model('ServiceRecord', serviceRecordSchema);

export default ServiceRecord;
