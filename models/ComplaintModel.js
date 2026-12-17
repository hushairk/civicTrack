const mongoose = require("mongoose");

const complaintSchema = new mongoose.Schema(
  {
    submittedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "User",
      index: true,
    },

    // Each citizen can confirm a given complaint only once.
    confirmedBy: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
      },
    ],

    title: {
      type: String,
      required: true,
      trim: true,
    },

    description: {
      type: String,
      required: true,
      trim: true,
    },

    photo: {
      type: String,
      default: "",
    },

    completionPhoto: {
      type: String,
      default: "",
    },

    location: {
      type: String,
      required: true,
      trim: true,
    },

    latitude: {
      type: Number,
      min: -90,
      max: 90,
    },

    longitude: {
      type: Number,
      min: -180,
      max: 180,
    },

    category: {
      type: String,
      required: true,
      enum: [
        "Road Damage",
        "Garbage",
        "Water Leakage",
        "Drainage",
        "Streetlights",
        "Traffic and Transport",
        "Other",
      ],
    },

    priority: {
      type: String,
      enum: ["Low", "Medium", "High", "Critical"],
      default: "Medium",
    },

    dueAt: {
      type: Date,
      default: null,
    },

    status: {
      type: String,
      enum: ["Pending", "Assigned", "In Progress", "Blocked", "Resolved"],
      default: "Pending",
    },

    blockReason: {
      type: String,
      default: "",
      trim: true,
      maxlength: 200,
    },

    department: {
      type: String,
      enum: [
        "Roads / Public Works",
        "Water Department",
        "Sanitation Department",
        "Drainage Department",
        "Electrical Department",
        "Traffic and Transport",
      ],
      default: null,
    },
  },
  { timestamps: true }
);

module.exports = mongoose.model("Complaint", complaintSchema);
