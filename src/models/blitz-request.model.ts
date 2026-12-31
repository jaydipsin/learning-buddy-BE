import mongoose from "mongoose";

// The built-in _id index serializes each (student, UUID). Keeping queue receipts
// across seat reuse prevents an old join or cancellation from starting a new cycle.
const requestSchema = new mongoose.Schema({
  _id: { type: String, required: true },
  command: { type: String, required: true },
  // Keep retries across reconnects and subsequent matches for one week.
  createdAt: { type: Date, default: Date.now, expires: 7 * 24 * 60 * 60 },
}, { collection: "blitzrequests", versionKey: false });

export default mongoose.model("BlitzRequest", requestSchema);
