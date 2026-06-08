import { Request, Response } from "express";
import { generateMockTest } from "../services/mock-test.service.js";

export const getMockTest = async (req: Request, res: Response) => {
  const { courseId, subject, pyqYear, difficulty, forPublic } = req.body;
  // Logic to fetch mock test based on the provided parameters

  const mockTest = await generateMockTest(
    courseId,
    subject,
    pyqYear,
    difficulty,
    forPublic,
  );

  return res.status(200).json({
    success: true,
    data: mockTest,
    count: mockTest.length,
  });
};
