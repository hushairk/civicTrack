const mongoose = require("mongoose");
const Complaint = require("../models/ComplaintModel");

const PRIORITY_SLA_DAYS = {
  Critical: 1,
  High: 2,
  Medium: 5,
  Low: 7,
};
const ALLOWED_DEPARTMENTS = [
  "Roads / Public Works",
  "Water Department",
  "Sanitation Department",
  "Drainage Department",
  "Electrical Department",
  "Traffic and Transport",
];
const getDepartmentFilter = (department) => {
  const normalizedDepartment = String(department || "").trim().toLowerCase();

  if (!normalizedDepartment) {
    return { department: { $in: [] } };
  }

  return {
    $expr: {
      $eq: [
        {
          $toLower: {
            $trim: { input: { $ifNull: ["$department", ""] } },
          },
        },
        normalizedDepartment,
      ],
    },
  };
};

const getDueDate = (complaint) => {
  if (complaint.dueAt) return new Date(complaint.dueAt);

  // Keep a useful deadline for legacy complaints that have not been assigned yet.
  const createdAt = new Date(complaint.createdAt);
  if (Number.isNaN(createdAt.getTime())) return null;

  const days = PRIORITY_SLA_DAYS[complaint.priority] || PRIORITY_SLA_DAYS.Medium;
  createdAt.setDate(createdAt.getDate() + days);
  return createdAt;
};

const addComplaintComputedFields = (complaint) => {
  const { confirmedBy = [], ...publicComplaint } = complaint;
  const dueAt = getDueDate(publicComplaint);
  const isOverdue =
    publicComplaint.status !== "Resolved" &&
    dueAt !== null &&
    dueAt.getTime() < Date.now();

  return {
    ...publicComplaint,
    dueAt,
    isOverdue,
    confirmationCount: confirmedBy.length,
  };
};

const createComplaint = async (req, res) => {
  try {
    const department = String(req.body.department || "").trim();

    if (!ALLOWED_DEPARTMENTS.includes(department)) {
      return res.status(400).json({
        message: "Choose a valid department before submitting your complaint.",
      });
    }

    const priority = req.body.priority || "Medium";
    const slaDays = PRIORITY_SLA_DAYS[priority] || PRIORITY_SLA_DAYS.Medium;
    const dueAt = new Date();
    dueAt.setDate(dueAt.getDate() + slaDays);

    const complaint = await Complaint.create({
      title: req.body.title,
      description: req.body.description,
      location: req.body.location,
      latitude: req.body.latitude,
      longitude: req.body.longitude,
      category: req.body.category,
      department,
      priority,
      status: "Assigned",
      dueAt,
      submittedBy: req.user._id,
      photo: req.file ? `/uploads/${req.file.filename}` : "",
    });

    res.status(201).json({
      message: "Complaint submitted successfully",
      complaint,
    });
  } catch (error) {
    res.status(400).json({
      message: "Could not submit complaint",
      error: error.message,
    });
  }
};

const getComplaints = async (req, res) => {
  try {
    const filter =
      req.user.role === "citizen"
        ? { submittedBy: req.user._id }
        : req.user.role === "department_staff"
          ? getDepartmentFilter(req.user.department)
          : {};
    const complaints = await Complaint.find(filter)
      .sort({ createdAt: -1 })
      .lean();

    const complaintsWithComputedFields = complaints.map(addComplaintComputedFields);

    res.status(200).json(complaintsWithComputedFields);
  } catch (error) {
    res.status(500).json({
      message: "Could not get complaints",
      error: error.message,
    });
  }
};

// Return unresolved complaints within a radius of the citizen's selected point.
// This student-friendly version calculates distance in JavaScript; it is suitable
// for a small college project dataset.
const getNearbyComplaints = async (req, res) => {
  try {
    const latitude = Number(req.query.latitude);
    const longitude = Number(req.query.longitude);
    const radius = Number(req.query.radius || 500);
    const category = req.query.category;

    if (
      !Number.isFinite(latitude) ||
      !Number.isFinite(longitude) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return res.status(400).json({
        message: "A valid latitude and longitude are required.",
      });
    }

    if (!Number.isFinite(radius) || radius < 1 || radius > 5000) {
      return res.status(400).json({
        message: "Radius must be between 1 and 5000 metres.",
      });
    }

    const filter = {
      status: { $in: ["Pending", "Assigned", "In Progress", "Blocked"] },
      latitude: { $exists: true, $ne: null },
      longitude: { $exists: true, $ne: null },
    };

    // Matching the selected category makes the alert more useful for spotting duplicates.
    if (category) filter.category = category;

    const complaints = await Complaint.find(filter)
      .select("title category location latitude longitude status photo createdAt confirmedBy submittedBy")
      .sort({ createdAt: -1 })
      .lean();

    const toRadians = (degrees) => (degrees * Math.PI) / 180;
    const distanceInMetres = (firstLat, firstLon, secondLat, secondLon) => {
      const earthRadius = 6371000;
      const latitudeDifference = toRadians(secondLat - firstLat);
      const longitudeDifference = toRadians(secondLon - firstLon);
      const haversine =
        Math.sin(latitudeDifference / 2) ** 2 +
        Math.cos(toRadians(firstLat)) *
          Math.cos(toRadians(secondLat)) *
          Math.sin(longitudeDifference / 2) ** 2;

      return earthRadius * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
    };

    const nearbyComplaints = complaints
      .map((complaint) => {
        const confirmedBy = complaint.confirmedBy || [];
        return {
          _id: complaint._id,
          title: complaint.title,
          category: complaint.category,
          location: complaint.location,
          photo: complaint.photo,
          status: complaint.status,
          createdAt: complaint.createdAt,
          distance: Math.round(
            distanceInMetres(latitude, longitude, complaint.latitude, complaint.longitude)
          ),
          confirmationCount: confirmedBy.length,
          hasConfirmed: confirmedBy.some(
            (userId) => String(userId) === String(req.user._id)
          ),
          isOwnComplaint:
            String(complaint.submittedBy) === String(req.user._id),
        };
      })
      .filter((complaint) => complaint.distance <= radius)
      .sort((first, second) => first.distance - second.distance)
      .slice(0, 10);

    return res.status(200).json({
      radius,
      count: nearbyComplaints.length,
      complaints: nearbyComplaints,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not find nearby complaints.",
      error: error.message,
    });
  }
};

const confirmComplaint = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid complaint ID." });
    }

    const openStatuses = ["Pending", "Assigned", "In Progress", "Blocked"];
    const complaint = await Complaint.findById(id);

    if (!complaint) {
      return res.status(404).json({ message: "Complaint not found." });
    }

    if (!openStatuses.includes(complaint.status)) {
      return res.status(400).json({
        message: "Only open complaints can be confirmed.",
      });
    }

    if (String(complaint.submittedBy) === String(req.user._id)) {
      return res.status(403).json({
        message: "You cannot confirm your own complaint.",
      });
    }

    // $addToSet prevents the same citizen from being counted more than once.
    const updatedComplaint = await Complaint.findByIdAndUpdate(
      id,
      { $addToSet: { confirmedBy: req.user._id } },
      { new: true }
    ).select("confirmedBy status");

    return res.status(200).json({
      message: "Thanks for confirming this issue.",
      confirmationCount: updatedComplaint.confirmedBy.length,
      hasConfirmed: true,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not confirm this complaint.",
      error: error.message,
    });
  }
};

const getComplaintById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid complaint ID." });
    }

    const filter =
      req.user.role === "citizen"
        ? { _id: id, submittedBy: req.user._id }
        : req.user.role === "department_staff"
          ? { _id: id, ...getDepartmentFilter(req.user.department) }
          : { _id: id };
    const complaint = await Complaint.findOne(filter).lean();

    if (!complaint) {
      return res.status(404).json({ message: "Complaint not found." });
    }

    res.status(200).json(addComplaintComputedFields(complaint));
  } catch (error) {
    res.status(500).json({
      message: "Could not get complaint.",
      error: error.message,
    });
  }
};

const assignComplaint = async (req, res) => {
  try {
    const { id } = req.params;
    const { department } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid complaint ID.",
      });
    }

    if (!ALLOWED_DEPARTMENTS.includes(department)) {
      return res.status(400).json({
        message: "Choose a valid department.",
      });
    }

    const currentComplaint = await Complaint.findById(id);

    if (!currentComplaint) {
      return res.status(404).json({
        message: "Complaint not found.",
      });
    }

    const slaDays =
      PRIORITY_SLA_DAYS[currentComplaint.priority] || PRIORITY_SLA_DAYS.Medium;
    const dueAt = new Date();
    dueAt.setDate(dueAt.getDate() + slaDays);

    const complaint = await Complaint.findByIdAndUpdate(
      id,
      {
        department,
        status: "Assigned",
        blockReason: "",
        dueAt,
      },
      {
        new: true,
        runValidators: true,
      }
    );

    res.status(200).json({
      message: "Complaint assigned successfully.",
      complaint: addComplaintComputedFields(complaint.toObject()),
    });
  } catch (error) {
    res.status(500).json({
      message: "Could not assign complaint.",
      error: error.message,
    });
  }
};

const updateComplaintStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const allowedStatuses = ["In Progress", "Blocked", "Resolved"];
    const blockReason = String(req.body.blockReason || "").trim();

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({
        message: "Invalid complaint ID.",
      });
    }

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({
        message: "Invalid complaint status",
      });
    }

    if (status === "Resolved" && !req.file) {
      return res.status(400).json({
        message: "Upload a completed work photo before resolving this complaint.",
      });
    }

    if (status === "Blocked" && !blockReason) {
      return res.status(400).json({
        message: "Choose a reason before marking the complaint as blocked.",
      });
    }

    if (blockReason.length > 200) {
      return res.status(400).json({
        message: "The blocked reason must be 200 characters or fewer.",
      });
    }

    const updates = {
      status,
      blockReason: status === "Blocked" ? blockReason : "",
    };
    if (req.file) {
      updates.completionPhoto = `/uploads/${req.file.filename}`;
    }

    // The staff role check is also in routes.js. This query additionally
    // ensures staff can only update complaints assigned to their own department.
    const complaint = await Complaint.findOneAndUpdate(
      { _id: id, ...getDepartmentFilter(req.user.department) },
      updates,
      { new: true, runValidators: true }
    );

    if (!complaint) {
      return res.status(404).json({
        message: "Complaint not found for your department.",
      });
    }

    return res.status(200).json({
      message: "Complaint status updated successfully",
      complaint,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not update complaint status",
      error: error.message,
    });
  }
};

module.exports = {
  createComplaint,
  getComplaints,
  getNearbyComplaints,
  confirmComplaint,
  getComplaintById,
  assignComplaint,
  updateComplaintStatus,
};
