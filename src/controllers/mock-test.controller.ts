import { Request, Response } from "express";
import { generateMockTest } from "../services/mock-test.service.js";


export const getMockTest = async (req: Request, res: Response) => {
  const { courseId, subject, pyqYears, difficulty } = req.body;
  let testAttempt = null;
  // Logic to fetch mock test based on the provided parameters

  const mockTest = await generateMockTest({
    courseId,
    subject,
    pyqYears,
    difficulty,
  });


  return res.status(200).json({
    success: true,
    data: mockTest,
    count: mockTest.length,
    attemptId: testAttempt ? testAttempt._id : null,
  });
};
