import mongoose from 'mongoose';

const queueCounterSchema = new mongoose.Schema(
  {
    queue: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Queue',
      required: [true, 'Queue reference is required'],
      unique: true,
    },
    currentTokenNumber: {
      type: Number,
      default: 0,
      min: [0, 'Counter cannot be negative'],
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

const QueueCounter = mongoose.model('QueueCounter', queueCounterSchema);

export default QueueCounter;
