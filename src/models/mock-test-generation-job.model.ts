import mongoose from "mongoose";

const mockTestGenerationJobSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      required: true,
      index: true,
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      required: true,
    },
    status: {
      type: String,
      enum: ["queued", "running", "completed", "failed"],
      default: "queued",
      index: true,
    },
    progress: {
      type: Number,
      default: 0,
      min: 0,
      max: 100,
    },
    stage: String,
    requestId: String,
    leaseToken: String,
    leaseUntil: Date,
    runCount: { type: Number, default: 0 },
    questionIds: {
      type: [mongoose.Schema.Types.ObjectId],
      default: undefined,
    },
    mockTestId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "MockTest",
    },
    attemptId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "TestAttempt",
    },
    error: {
      type: String,
    },
    expiresAt: {
      type: Date,
    },
  },
  { timestamps: true },
);

mockTestGenerationJobSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
mockTestGenerationJobSchema.index({ userId: 1, requestId: 1 }, { unique: true, partialFilterExpression: { requestId: { $type: "string" } } });
mockTestGenerationJobSchema.index({ status: 1, leaseUntil: 1 });

export default mongoose.model("MockTestGenerationJob", mockTestGenerationJobSchema);
