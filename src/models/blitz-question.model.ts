import mongoose from "mongoose";

const requiredText = { type: String, trim: true, required: true } as const;
const questionSchema = new mongoose.Schema({
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: "Course", required: true },
  subject: requiredText,
  topicId: { type: String, trim: true },
  difficulty: { type: String, enum: ["easy", "medium", "hard"], required: true },
  prompt: { ...requiredText, maxlength: 500 },
  options: {
    type: [{ ...requiredText, maxlength: 200 }],
    required: true,
    validate: (values: string[]) => values.length === 4
      && new Set(values.map(value => value.toLowerCase())).size === values.length,
  },
  correctOption: {
    type: Number, required: true, select: false,
    validate(this: { options?: string[] }, index: number) {
      return Number.isInteger(index) && index >= 0 && index < (this.options?.length ?? 0);
    },
  },
  explanation: requiredText,
  provenance: requiredText,
  fingerprint: requiredText,
  version: { type: Number, default: 1, min: 1, validate: Number.isInteger },
  status: { type: String, enum: ["draft", "verified", "withdrawn"], default: "draft", required: true },
  reviewedAt: { type: Date, required: function () { return this.status === "verified"; } },
  reviewedBy: { type: String, trim: true, required: function () { return this.status === "verified"; } },
}, { timestamps: true, collection: "blitzquestions" });

questionSchema.index({ courseId: 1, status: 1, subject: 1 });
questionSchema.index({ courseId: 1, fingerprint: 1 }, { unique: true });

export default mongoose.model("BlitzQuestion", questionSchema);
