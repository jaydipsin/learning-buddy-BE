import { Request, Response } from "express";
import { getMockTestGenerationJob } from "../services/mock-test.service.js";

const terminalStatuses = new Set(["completed", "failed"]);

export const streamMockTestGeneration = async (req: Request, res: Response) => {
  const jobId = String(req.params.jobId);
  const userId = String(req.user._id);
  await getMockTestGenerationJob(jobId, userId);

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders();

  let closed = false;
  let lastEvent = "";
  let pollingInterval: NodeJS.Timeout;
  let keepAlive: NodeJS.Timeout;

  const closeStream = () => {
    if (closed) {
      return;
    }

    closed = true;
    clearInterval(pollingInterval);
    clearInterval(keepAlive);
    res.end();
  };

  const sendJobUpdate = async () => {
    if (closed) {
      return;
    }

    try {
      const job = await getMockTestGenerationJob(jobId, userId);
      const event = JSON.stringify(job);

      if (event !== lastEvent) {
        res.write(`event: ${job.status}\ndata: ${event}\n\n`);
        lastEvent = event;
      }

      if (terminalStatuses.has(job.status)) {
        closeStream();
      }
    } catch (error) {
      closeStream();
      if (!res.headersSent) {
        throw error;
      }
    }
  };

  pollingInterval = setInterval(() => {
    void sendJobUpdate();
  }, 500);
  keepAlive = setInterval(() => {
    if (!closed) {
      res.write(": keep-alive\n\n");
    }
  }, 15000);

  req.on("close", closeStream);
  await sendJobUpdate();
};

export const getMockTestGenerationJobStatus = async (
  req: Request,
  res: Response,
) => {
  const job = await getMockTestGenerationJob(
    String(req.params.jobId),
    String(req.user._id),
  );
  return res.status(200).json({ success: true, data: job });
};
