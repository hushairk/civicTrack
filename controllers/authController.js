const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const fs = require("fs");
const path = require("path");
const { OAuth2Client } = require("google-auth-library");
const User = require("../models/UserModel");
const departmentDocumentUpload = require("../middleware/departmentDocumentUpload");

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  role: user.role,
  department: user.department,
  isApproved: user.isApproved,
  avatarUrl: user.avatarUrl,
});

const createToken = (user) =>
  jwt.sign(
    { id: user._id, role: user.role },
    process.env.JWT_SECRET,
    { expiresIn: "7d" }
  );

const register = async (req, res) => {
  let documentSaved = false;

  try {
    const { name, email, phone, password, role, department } = req.body;
    const normalizedEmail = String(email || "").trim().toLowerCase();

    if (!name || !normalizedEmail || !password) {
      return res.status(400).json({
        message: "Name, email, and password are required.",
      });
    }

    if (String(password).length < 8) {
      return res.status(400).json({
        message: "Password must be at least 8 characters.",
      });
    }

    // Only allow public registration as a citizen or department staff member.
    const accountRole =
      role === "department" || role === "department_staff"
        ? "department_staff"
        : role === "citizen"
          ? "citizen"
          : "";

    if (!accountRole) {
      return res.status(400).json({ message: "Choose a valid account type." });
    }

    if (accountRole === "department_staff" && !req.file) {
      return res.status(400).json({
        message: "Upload a department ID or supporting document.",
      });
    }

    if (accountRole === "citizen" && req.file) {
      return res.status(400).json({
        message: "Department documents can only be uploaded for staff accounts.",
      });
    }

    if (accountRole === "department_staff" && !department) {
      return res.status(400).json({
        message: "Choose a department for your staff account.",
      });
    }

    const existingUser = await User.findOne({ email: normalizedEmail });

    if (existingUser) {
      return res.status(409).json({
        message: "An account with this email already exists.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);

    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      phone: phone || "",
      passwordHash,
      role: accountRole,
      department: accountRole === "department_staff" ? department : "",
      departmentDocument:
        accountRole === "department_staff"
          ? {
              filename: req.file.filename,
              originalName: path
                .basename(req.file.originalname.replace(/\\/g, "/"))
                .replace(/[^\w.-]/g, "_"),
              mimeType: req.file.mimetype,
            }
          : undefined,
      isApproved: accountRole === "citizen",
      authProvider: "local",
    });
    documentSaved = Boolean(req.file);

    if (accountRole === "department_staff") {
      return res.status(201).json({
        message: "Registration received. An admin must approve your staff account.",
        pendingApproval: true,
        user: publicUser(user),
      });
    }

    return res.status(201).json({
      message: "Account created successfully.",
      user: publicUser(user),
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not create account.",
      error: error.message,
    });
  } finally {
    if (req.file && !documentSaved) {
      try {
        await fs.promises.unlink(req.file.path);
      } catch (error) {
        if (error.code !== "ENOENT") {
          console.error("Could not remove unused department document:", error);
        }
      }
    }
  }
};

const login = async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const { password } = req.body;

    const user = await User.findOne({ email }).select("+passwordHash");

    if (!user || !user.passwordHash) {
      return res.status(401).json({
        message: "Email or password is incorrect.",
      });
    }

    const passwordMatches = await bcrypt.compare(password || "", user.passwordHash);

    if (!passwordMatches) {
      return res.status(401).json({
        message: "Email or password is incorrect.",
      });
    }

    if (user.role === "department_staff" && !user.isApproved) {
      return res.status(403).json({
        message: "Your department staff account is awaiting admin approval.",
      });
    }

    return res.status(200).json({
      message: "Signed in successfully.",
      token: createToken(user),
      user: publicUser(user),
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not sign in.",
      error: error.message,
    });
  }
};

const googleLogin = async (req, res) => {
  try {
    const { credential } = req.body;

    if (!credential || !process.env.GOOGLE_CLIENT_ID) {
      return res.status(400).json({
        message: "Google sign-in is not configured.",
      });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID,
    });

    const googleProfile = ticket.getPayload();

    if (!googleProfile?.email || !googleProfile.email_verified) {
      return res.status(401).json({
        message: "Google did not provide a verified email address.",
      });
    }

    const email = googleProfile.email.toLowerCase();
    let user = await User.findOne({
      $or: [{ googleId: googleProfile.sub }, { email }],
    });

    if (user && user.role === "department_staff" && !user.isApproved) {
      return res.status(403).json({
        message: "Your department staff account is awaiting admin approval.",
      });
    }

    if (user) {
      if (!user.googleId || user.avatarUrl !== googleProfile.picture) {
        user.googleId = googleProfile.sub;
        user.avatarUrl = googleProfile.picture || "";
        await user.save();
      }
    } else {
      // Google sign-up creates a citizen account. It cannot create an admin.
      user = await User.create({
        name: googleProfile.name || email,
        email,
        googleId: googleProfile.sub,
        avatarUrl: googleProfile.picture || "",
        role: "citizen",
        isApproved: true,
        authProvider: "google",
      });
    }

    return res.status(200).json({
      message: "Signed in with Google.",
      token: createToken(user),
      user: publicUser(user),
    });
  } catch (error) {
    return res.status(401).json({
      message: "Google sign-in failed. Check your Google Client ID and try again.",
      error: error.message,
    });
  }
};

const getMe = async (req, res) => {
  return res.status(200).json({ user: publicUser(req.user) });
};

const updateMyProfile = async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const phone = String(req.body.phone || "").trim();

    if (!name) {
      return res.status(400).json({ message: "Name is required." });
    }

    const updates = { name, phone };
    if (req.file) {
      updates.avatarUrl = `/uploads/${req.file.filename}`;
    }

    const user = await User.findByIdAndUpdate(
      req.user._id,
      updates,
      { new: true, runValidators: true },
    );

    if (!user) {
      return res.status(404).json({ message: "Account not found." });
    }

    return res.status(200).json({
      message: "Profile updated successfully.",
      user: publicUser(user),
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not update profile.",
      error: error.message,
    });
  }
};

const getAccounts = async (req, res) => {
  try {
    const accounts = await User.find()
      .select("-passwordHash -googleId")
      .sort({ createdAt: -1 });

    return res.status(200).json(accounts);
  } catch (error) {
    return res.status(500).json({
      message: "Could not load accounts.",
      error: error.message,
    });
  }
};

const approveDepartmentStaff = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);

    if (!user || user.role !== "department_staff") {
      return res.status(404).json({
        message: "Department staff account not found.",
      });
    }

    user.isApproved = true;
    await user.save();

    return res.status(200).json({
      message: "Department staff account approved.",
      user: publicUser(user),
    });
  } catch (error) {
    return res.status(500).json({
      message: "Could not approve account.",
      error: error.message,
    });
  }
};

const getDepartmentStaffDocument = async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select("role departmentDocument");

    if (
      !user ||
      user.role !== "department_staff" ||
      !user.departmentDocument?.filename
    ) {
      return res.status(404).json({
        message: "Department staff document not found.",
      });
    }

    const filename = path.basename(user.departmentDocument.filename);
    const filePath = path.join(
      departmentDocumentUpload.departmentDocumentDirectory,
      filename
    );

    try {
      await fs.promises.access(filePath, fs.constants.R_OK);
    } catch (error) {
      if (error.code === "ENOENT") {
        return res.status(404).json({
          message: "Department staff document is no longer available.",
        });
      }
      throw error;
    }

    return res.download(filePath, path.basename(user.departmentDocument.originalName));
  } catch (error) {
    return res.status(500).json({
      message: "Could not retrieve department staff document.",
      error: error.message,
    });
  }
};

module.exports = {
  register,
  login,
  googleLogin,
  getMe,
  updateMyProfile,
  getAccounts,
  approveDepartmentStaff,
  getDepartmentStaffDocument,
};