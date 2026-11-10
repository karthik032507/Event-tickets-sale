import * as bookingsService from "../services/bookings.service.js";

export async function mine(req, res) {
  res.json(await bookingsService.listMyBookings(req.user.id, req.validatedQuery));
}

export async function forEvent(req, res) {
  res.json(await bookingsService.listEventBookings(req.params.id, req.user, req.validatedQuery));
}
