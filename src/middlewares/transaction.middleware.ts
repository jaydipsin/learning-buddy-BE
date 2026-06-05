import Mongoose from "mongoose";

export const transactionMiddleware = async (req: any, res: any, next: any) => {
  const session = await Mongoose.startSession();
  session.startTransaction();

  try {
    req.dbSession = session;

    const orignalData = res.send;
    res.send = async function (data: any) {
      if (session.inTransaction()) {
        await session.commitTransaction();
        session.endSession();
      }
      orignalData.call(this, data);
    };

    console.log("Transaction started");
    console.log("Session ID:", session.id);
    console.log("Session in transaction:", session.inTransaction());
    console.log("Session is active:", orignalData);

    next();

  } catch (error) {
    await session.abortTransaction();
    session.endSession();
    return res.status(500).json({ message: "Transaction failed", error });
  }
};
