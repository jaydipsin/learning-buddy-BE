import { MockTestTimer } from "../models/mock-test.model.js";
import TestAttempt from "../models/test-attempt.model.js";

export const initMockTestTimerWorker = () => {
  const pipeline = [{ $match: { operationType: "delete" } }];

  //   Initialize the streaming to read the changes from stram
  const changeStram = MockTestTimer.watch(pipeline, {
    fullDocumentBeforeChange: "required",
  });

  changeStram.on("change", async (change) => {
    const expiredTimer = change.fullDocumentBeforeChange;
    if (expiredTimer && expiredTimer.attemptId) {
      try {
        // Update the corresponding test attempt status to "expired"
        const updatedTestAttempt = await TestAttempt.findByIdAndUpdate(
          { _id: expiredTimer.attemptId, status: "in-progress" },
          {
            $set: { status: "expired", submittedAt: new Date() },
          },
        );

        if (updatedTestAttempt) {
          console.log(
            `Test attempt with ID ${expiredTimer.attemptId} has been marked as expired.`,
          );
        }
      } catch (error) {
        console.error("Error deleting expired test attempt:", error);
      }
    }
  });
};
