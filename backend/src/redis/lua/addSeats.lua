-- An organizer added seats during a live sale (D65): grow the counter, but only if it exists.
-- If it doesn't, the next hold rebuilds it from MongoDB, which already has the new total.
-- (A plain INCRBY would create a counter holding just the added seats.)
--
-- KEYS[1] event:{eventId}:seats   ARGV seatsToAdd
-- Returns the new count, or nil if there was no counter

if redis.call('EXISTS', KEYS[1]) == 1 then
  return redis.call('INCRBY', KEYS[1], ARGV[1])
end
return false
