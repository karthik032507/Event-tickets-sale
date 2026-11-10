import mongoose from "mongoose";

export const ROLES = ["user", "organizer", "admin"];

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    // unique creates a unique index: no duplicate accounts, fast login lookup
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    // select: false -> not returned by queries unless asked for with .select("+passwordHash")
    passwordHash: { type: String, required: true, select: false },
    role: { type: String, enum: ROLES, default: "user" },
  },
  {
    timestamps: true,
    toJSON: {
      // Safety net: even a freshly created document (which still holds the hash) never leaks it.
      transform(doc, ret) {
        delete ret.passwordHash;
        delete ret.__v;
        return ret;
      },
    },
  }
);

export const User = mongoose.model("User", userSchema);
