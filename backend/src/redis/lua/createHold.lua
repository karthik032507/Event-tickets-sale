-- Reserve seats atomically (D56). Redis runs this whole script as ONE step:
-- no other request can read or change these keys halfway through,
-- so two buyers can never both get the last seat.
--
-- KEYS[1] event:{eventId}:seats          seat counter
-- KEYS[2] user:{userId}:hold:{eventId}   the user's active hold for this event (D57)
-- KEYS[3] hold:{holdId}                  the new hold
-- KEYS[4] holds:expiring                 sorted set: holdId -> expiry time (ms)
-- ARGV    holdId, userId, eventId, quantity, unitPrice, expiresAt (ms), holdMs
--
-- Returns {"OK", seatsLeft} | {"HOLD_EXISTS", holdId} | {"NO_COUNTER"} | {"NOT_ENOUGH_SEATS", seatsLeft}

local existing = redis.call('GET', KEYS[2])
if existing then return {'HOLD_EXISTS', existing} end

local seats = redis.call('GET', KEYS[1])
if not seats then return {'NO_COUNTER'} end -- Node rebuilds it from MongoDB and calls again (D63)
if tonumber(seats) < tonumber(ARGV[4]) then return {'NOT_ENOUGH_SEATS', tonumber(seats)} end

local seatsLeft = redis.call('DECRBY', KEYS[1], ARGV[4])
redis.call('HSET', KEYS[3], 'userId', ARGV[2], 'eventId', ARGV[3], 'quantity', ARGV[4],
  'unitPrice', ARGV[5], 'expiresAt', ARGV[6], 'status', 'held')
redis.call('SET', KEYS[2], ARGV[1], 'PX', ARGV[7]) -- disappears when the hold's time is up
redis.call('ZADD', KEYS[4], ARGV[6], ARGV[1])
return {'OK', seatsLeft}
