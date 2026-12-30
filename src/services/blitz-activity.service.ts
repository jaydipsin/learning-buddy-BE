import type { ClientSession } from "mongoose";
import BlitzSeat from "../models/blitz-seat.model.js";
import BlitzMatch from "../models/blitz-match.model.js";
import { ApiError } from "../utils/ApiError.js";

// Call only after writing the user's shared timed-activity lock in this transaction.
// A delayed worker must not extend an expired reservation.
export async function requireNoBlitzActivity(userId: string, session: ClientSession) {
  const seat = await BlitzSeat.findById(userId).select("status expiresAt matchId").session(session).lean();
  if (!seat || seat.status === "closed") return;
  if (seat.status === "waiting") {
    if (seat.expiresAt == null || seat.expiresAt > Date.now()) throw new ApiError("Cancel your Blitz queue entry before preparing a test.", 409);
    return;
  }
  const game = await BlitzMatch.findById(seat.matchId).select("phase deadline endsAt").session(session).lean();
  if (!game) throw new ApiError("Unable to verify the assigned Blitz match", 409);
  if (!["finished", "canceled", "abandoned"].includes(game.phase) && (game.endsAt ?? game.deadline) > Date.now()) {
    throw new ApiError("Resume or leave your Blitz match before preparing a test.", 409);
  }
}
