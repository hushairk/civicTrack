const mongoose = require("mongoose");
const Complaint = require("../models/ComplaintModel");
const DepartmentNotification = require("../models/DepartmentNotificationModel");

const PRIORITY_SLA_DAYS = {
  Critical: 1,
  High: 2,
  Medium: 5,
  Low: 7,
};

const getComplaintDueDate = (complaint) => {
  if (complaint.dueAt) return new Date(complaint.dueAt);

  const createdAt = new Date(complaint.createdAt);
  if (Number.isNaN(createdAt.getTime())) return null;

  createdAt.setDate(
    createdAt.getDate() +
      (PRIORITY_SLA_DAYS[complaint.priority] || PRIORITY_SLA_DAYS.Medium)
  );
  return createdAt;
};

const remindDepartmentAboutOverdueComplaint = async (req, res) => {
  try {
    const { id } = req.params;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: "Invalid complaint ID." });
    }

    const complaint = await Complaint.findById(id);
    if (!complaint) {
      return res.status(404).json({ message: "Complaint not found." });
    }

    if (!complaint.department) {
      return res.status(400).json({
        message: "Assign this complaint to a department before sending a reminder.",
      });
    }

    const dueAt = getComplaintDueDate(complaint);
    if (
      complaint.status === "Resolved" ||
      !dueAt ||
      dueAt.getTime() >= Date.now()
    ) {
      return res.status(400).json({
        message: "A reminder can only be sent for an overdue, unresolved complaint.",
      });
    }

    const notification = await DepartmentNotification.create({
      department: complaint.department,
      complaint: complaint._id,
      sentBy: req.user._id,
      message: `This complaint is overdue. Please review it and update its progress.`,
    });

    return res.status(201).json({
      message: `Reminder sent to ${complaint.department}.`,
      notification,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not send department reminder.",
      error: error.message,
    });
  }
};

const getDepartmentNotifications = async (req, res) => {
  try {
    if (!req.user.department) {
      return res.status(400).json({
        message: "Your account is not associated with a department.",
      });
    }

    const notifications = await DepartmentNotification.find({
      department: req.user.department,
    })
      .populate("complaint", "title status dueAt")
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return res.status(200).json(
      notifications.map((notification) => ({
        ...notification,
        isRead: (notification.readBy || []).some(
          (userId) => String(userId) === String(req.user._id)
        ),
      }))
    );
  } catch (error) {
    return res.status(500).json({
      message: "Could not load department notifications.",
      error: error.message,
    });
  }
};

const markDepartmentNotificationRead = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.notificationId)) {
      return res.status(400).json({ message: "Invalid notification ID." });
    }

    const notification = await DepartmentNotification.findOneAndUpdate(
      {
        _id: req.params.notificationId,
        department: req.user.department,
      },
      { $addToSet: { readBy: req.user._id } },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ message: "Department notification not found." });
    }

    return res.status(200).json({
      message: "Reminder marked as read.",
      notificationId: notification._id,
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not update department notification.",
      error: error.message,
    });
  }
};

module.exports = {
  remindDepartmentAboutOverdueComplaint,
  getDepartmentNotifications,
  markDepartmentNotificationRead,
};
