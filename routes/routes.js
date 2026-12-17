const express = require("express");
const {
  getComplaints,
  getNearbyComplaints,
  confirmComplaint,
  createComplaint,
  getComplaintById,
  assignComplaint,
  updateComplaintStatus,
} = require("../controllers/complaintController");

const {
  register,
  login,
  googleLogin,
  getMe,
  updateMyProfile,
  getAccounts,
  approveDepartmentStaff,
  getDepartmentStaffDocument,
} = require("../controllers/authController");

const { protect, allowRoles } = require("../middleware/authMiddleware");
const uploadMiddleware = require("../middleware/uploadMiddleware");
const departmentDocumentUpload = require("../middleware/departmentDocumentUpload");
const {
  remindDepartmentAboutOverdueComplaint,
  getDepartmentNotifications,
  markDepartmentNotificationRead,
} = require("../controllers/departmentNotificationController");

const router = express.Router();

router.post("/auth/signup", departmentDocumentUpload, register);
router.post("/auth/login", login);
router.post("/auth/google", googleLogin);
router.get("/auth/me", protect, getMe);
router.patch(
  "/auth/profile",
  protect,
  uploadMiddleware.single("avatar"),
  updateMyProfile,
);

router.get("/admin/accounts", protect, allowRoles("admin"), getAccounts);
router.patch(
  "/admin/accounts/:id/approve",
  protect,
  allowRoles("admin"),
  approveDepartmentStaff
);
router.get(
  "/admin/accounts/:id/department-document",
  protect,
  allowRoles("admin"),
  getDepartmentStaffDocument
);

// Complaint reads require a signed-in user.
// Assignment is admin-only; status updates are department-staff-only.
// Put /nearby before /:id so Express does not treat "nearby" as a complaint ID.
router.get(
  "/complaints/nearby",
  protect,
  allowRoles("citizen"),
  getNearbyComplaints
);
router.post(
  "/complaints/:id/confirm",
  protect,
  allowRoles("citizen"),
  confirmComplaint
);
router.get("/complaints", protect, getComplaints);
router.get("/complaints/:id", protect, getComplaintById);
router.post(
  "/complaints",
  protect,
  allowRoles("citizen"),
  uploadMiddleware.single("photo"),
  createComplaint
);
router.patch(
  "/complaints/:id/assign",
  protect,
  allowRoles("admin"),
  assignComplaint
);
router.post(
  "/complaints/:id/remind-department",
  protect,
  allowRoles("admin"),
  remindDepartmentAboutOverdueComplaint
);
router.get(
  "/department/notifications",
  protect,
  allowRoles("department_staff"),
  getDepartmentNotifications
);
router.patch(
  "/department/notifications/:notificationId/read",
  protect,
  allowRoles("department_staff"),
  markDepartmentNotificationRead
);
router.patch(
  "/complaints/:id/status",
  protect,
  allowRoles("department_staff"),
  uploadMiddleware.single("completionPhoto"),
  updateComplaintStatus
);

module.exports = router;


// const express = require("express");
// const {
//   getComplaints,
//   createComplaint,
//   getComplaintById,
//   assignComplaint,
//   updateComplaintStatus
// } = require("../controllers/complaintController");

// const uploadMiddleware = require("../middleware/uploadMiddleware");

// const router = express.Router();

// router.get("/complaints", getComplaints);
// router.post("/complaints", uploadMiddleware.single("photo"), createComplaint);
// router.get("/complaints/:id", getComplaintById);
// router.patch("/complaints/:id/assign", assignComplaint);
// router.patch(
//   "/complaints/:id/status",
//   uploadMiddleware.single("completionPhoto"),
//   updateComplaintStatus,
// );

// module.exports = router;
