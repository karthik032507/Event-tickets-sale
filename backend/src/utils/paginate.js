// Offset pagination (D45): one page of documents + the total count. Used by events and bookings.
export async function paginate(Model, filter, { sort, populate, page, limit }) {
  // Run both queries at the same time instead of one after the other.
  const [items, total] = await Promise.all([
    Model.find(filter)
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .populate(populate)
      .lean(), // plain JS objects: faster, we don't need Mongoose document methods
    Model.countDocuments(filter),
  ]);
  return { items, page, limit, total, totalPages: Math.ceil(total / limit) };
}
