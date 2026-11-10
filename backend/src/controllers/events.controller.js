import * as eventsService from "../services/events.service.js";

// X-Cache: HIT / MISS / BYPASS, visible in the browser's DevTools -> Network tab (D54).
export async function list(req, res) {
  const { data, cache } = await eventsService.listEvents(req.validatedQuery);
  res.set("X-Cache", cache).json(data);
}

export async function mine(req, res) {
  res.json(await eventsService.listMyEvents(req.user.id, req.validatedQuery));
}

export async function getOne(req, res) {
  const { data, cache } = await eventsService.getEvent(req.params.id);
  res.set("X-Cache", cache).json({ event: data });
}

export async function create(req, res) {
  res.status(201).json({ event: await eventsService.createEvent(req.user.id, req.body) });
}

export async function update(req, res) {
  res.json({ event: await eventsService.updateEvent(req.params.id, req.user, req.body) });
}

export async function remove(req, res) {
  await eventsService.deleteEvent(req.params.id, req.user);
  res.status(204).end();
}
