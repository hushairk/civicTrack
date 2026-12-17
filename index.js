
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const multer = require("multer");
require("./config/db");

const router = require("./routes/routes");

const server = express();

server.use(cors());
server.use(express.json());

// Root route
server.get("/", (req, res) => {
  res.status(200).send("CivicTrack Backend is Running Successfully!");
});

// API routes
server.use(router);

// Static uploads
server.use("/uploads", express.static("./uploads"));

// Error handling
server.use((error, req, res, next) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  if (error instanceof multer.MulterError) {
    const message =
      error.code === "LIMIT_FILE_SIZE"
        ? "Uploaded image must be 5 MB or smaller."
        : error.message;
    res.status(400).json({ message });
    return;
  }

  if (error.status === 400) {
    res.status(400).json({ message: error.message });
    return;
  }

  next(error);
});

const PORT = process.env.PORT || 3001;

server.listen(PORT, () => {
  console.log("Server running and waiting for client");
});
