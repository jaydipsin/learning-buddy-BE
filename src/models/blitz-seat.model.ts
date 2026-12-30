import mongoose from "mongoose";

const objectId = mongoose.Schema.Types.ObjectId;
const seatSchema = new mongoose.Schema({
  _id: { type: objectId, ref: "User", required: true },
  courseId: { type: objectId, ref: "Course", required: true },
  durationSeconds: { type: Number, min: 1, required: true },
  socketId: { type: String, select: false },
  status: { type: String, enum: ["waiting", "assigned", "closed"], required: true },
  joinedAt: { type: Number, required: true },
  matchPoints: { type: Number, min: 0, max: 10, default: 5 },
  // Connected searches wait until canceled. Only disconnected searches expire.
  expiresAt: Number,
  // A closed seat retains the last match pointer for reconnect, until the next join.
  matchId: { type: objectId, ref: "BlitzMatch" },
  version: { type: Number, default: 1 },
  notifyPending: { type: Boolean, default: false },
}, { collection: "blitzseats" });

seatSchema.index({ status: 1, courseId: 1, durationSeconds: 1, joinedAt: 1, _id: 1 });
seatSchema.index({ status: 1, expiresAt: 1 });
seatSchema.index({ notifyPending: 1 }, { partialFilterExpression: { notifyPending: true } });

export default mongoose.model("BlitzSeat", seatSchema);
