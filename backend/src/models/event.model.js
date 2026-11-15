import mongoose from "mongoose";

// Browse filters on the home page. Also decides the colours of the generated poster art.
export const CATEGORIES = ["music", "comedy", "sports", "festival", "theatre", "other"];

const eventSchema = new mongoose.Schema(
  {
    title: { type: String, required: true, trim: true, maxlength: 150 },
    category: { type: String, enum: CATEGORIES, default: "other" },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    venue: { type: String, required: true, trim: true, maxlength: 200 },
    eventDate: { type: Date, required: true },
    saleStartsAt: { type: Date, required: true },
    totalSeats: { type: Number, required: true, min: 1 },
    // Confirmed sales only (D6). Changed with $inc when a booking is paid (Phase 5), never by the client.
    soldSeats: { type: Number, default: 0, min: 0 },
    // Whole rupees as an integer (D43): no floating-point money errors.
    price: { type: Number, required: true, min: 0 },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  },
  {
    timestamps: true,
    toJSON: {
      transform(doc, ret) {
        delete ret.__v;
        return ret;
      },
    },
  }
);

// Public list: filter + sort by date without scanning every event.
eventSchema.index({ eventDate: 1 });
// "My events" dashboard: find one organizer's events fast.
eventSchema.index({ createdBy: 1 });

export const Event = mongoose.model("Event", eventSchema);
