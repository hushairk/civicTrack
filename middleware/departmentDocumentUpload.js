const fs = require("fs");
const path = require("path");
const { randomUUID } = require("crypto");
const multer = require("multer");

const departmentDocumentDirectory = path.join(
  __dirname,
  "../private_uploads/department-documents"
);
fs.mkdirSync(departmentDocumentDirectory, { recursive: true });

const allowedTypes = new Map([
  [".pdf", ["application/pdf"]],
  [".jpg", ["image/jpeg"]],
  [".jpeg", ["image/jpeg"]],
  [".png", ["image/png"]],
  [".doc", ["application/msword"]],
  [
    ".docx",
    ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  ],
]);

const upload = multer({
  storage: multer.diskStorage({
    destination: departmentDocumentDirectory,
    filename: (req, file, callback) => {
      const extension = path.extname(file.originalname).toLowerCase();
      callback(null, `${Date.now()}-${randomUUID()}${extension}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (req, file, callback) => {
    const extension = path.extname(file.originalname).toLowerCase();
    const mimeTypes = allowedTypes.get(extension);

    if (!mimeTypes?.includes(file.mimetype)) {
      callback(new Error("Upload a PDF, JPG, PNG, DOC, or DOCX document."));
      return;
    }

    callback(null, true);
  },
});

const handleDepartmentDocumentUpload = (req, res, next) => {
  upload.single("departmentDocument")(req, res, (error) => {
    if (!error) {
      next();
      return;
    }

    const message =
      error instanceof multer.MulterError && error.code === "LIMIT_FILE_SIZE"
        ? "Department document must be 5 MB or smaller."
        : error.message;
    res.status(400).json({ message });
  });
};

handleDepartmentDocumentUpload.departmentDocumentDirectory =
  departmentDocumentDirectory;

module.exports = handleDepartmentDocumentUpload;
