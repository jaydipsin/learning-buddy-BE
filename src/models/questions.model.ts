import mongoose from "mongoose";

const questionSchema = new mongoose.Schema(
  {
    source_pdf: String,
    total_questions: Number,
    images_folder: String,
    questions: [
      {
        type: {
          type: String,
          enum: [
            "single_correct",
            "multiple_correct",
            "match_the_following",
            "passage_based",
          ],
          required: true,
        },

        text: {
          type: String,
          required: true,
        },

        has_diagram: {
          type: Boolean,
          default: false,
        },

        diagram_ref: String,

        diagram_description: String,

        options: [
          {
            label: String,
            text: String,
            isCorrect: Boolean,
          },
        ],

        match_lists: mongoose.Schema.Types.Mixed,

        passage_text: String,

        sub_questions: mongoose.Schema.Types.Mixed,

        source_page: String,

        topic: String,

        difficulty: {
          type: String,
          enum: ["easy", "medium", "hard"],
          default: "medium",
        },
      },
    ],
  },
  { timestamps: true },
);

export default mongoose.model("Questions", questionSchema);
