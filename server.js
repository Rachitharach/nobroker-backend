const express = require("express");
const mongoose = require("mongoose");
const cors = require("cors");
require("dotenv").config();

const authRoutes = require("./routes/authRoutes");
const propertyRoutes = require("./routes/propertyRoutes");
const postPropertyRoutes = require("./routes/postPropertyRoutes");
const paymentRoutes = require("./routes/paymentRoutes");
const adminRoutes = require("./routes/adminRoutes");
const meetingRoutes = require("./routes/meetingRoutes")
const { stripeWebhook } = require("./controllers/paymentController");
const chatRoutes = require("./routes/chatRoutes");

const app = express();

const allowedOrigins = [
    "http://localhost:5173",
    "http://13.206.62.97"
];

app.use(cors({
    origin: function (origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true);
        } else {
            callback(new Error("Not allowed by CORS"));
        }
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"]
}));

// Stripe webhook - register BEFORE express.json()
app.post(
    "/api/payment/stripe-webhook",
    express.raw({ type: "application/json" }),
    stripeWebhook
);

// Normal JSON middleware
app.use(express.json());

// Test route
app.get("/", (req, res) => {
    res.send("NoBroker Auth Backend is running");
});

// Authentication routes
app.use("/api/auth", authRoutes);

// Property routes
app.use("/api/properties", propertyRoutes);

// Post property routes
app.use("/api/post-properties", postPropertyRoutes);

// Payment routes
app.use("/api/payment", paymentRoutes);

// Admin routes
app.use("/api/admin", adminRoutes);

// Meeting routes
app.use("/api/meetings", meetingRoutes);

//chatai
app.use("/api/chat", chatRoutes);
// app.post(
//     "/api/payment/stripe-webhook",
//     express.raw({ type: "application/json" }),
//     stripeWebhook
// );

// // Middleware
// app.use(express.json());

// Connect to MongoDB and start server
mongoose
    .connect(process.env.MONGO_URL, {
        serverSelectionTimeoutMS: 15000
    })
    .then(() => {
        console.log("MongoDB Atlas connected successfully");

        console.log("CONNECTED HOST:", mongoose.connection.host);
        console.log("CONNECTED DATABASE:", mongoose.connection.name);

       app.listen(process.env.PORT || 5000, "0.0.0.0", () => {
            console.log(
                `Server running on port ${process.env.PORT || 5000}`
            );
        });
    })
    .catch((error) => {
        console.error("MongoDB connection failed:");
        console.error(error);
    });