-- End a hold: delete it and, if asked, give its seats back. Used for:
--   user cancels                      expected "held",   seats back
--   time is up (sweeper)              expected "held",   seats back
--   payment saved in MongoDB          expected "paying", seats stay sold
--   stuck payment, no booking found   expected "paying", seats back
-- Status check + delete happen in one step, so each hold is ended exactly once,
-- even when 3 servers run the sweeper at the same moment.
--
-- KEYS[1] hold:{holdId}   KEYS[2] holds:expiring
-- ARGV    holdId, expectedStatus, returnSeats ("1" or "0")
--
-- Returns "OK" | "GONE" (no such hold) | the actual status, when it isn't the expected one

local hold = redis.call('HMGET', KEYS[1], 'status', 'userId', 'eventId', 'quantity')
local status, userId, eventId, quantity = hold[1], hold[2], hold[3], hold[4]

if not status then
  redis.call('ZREM', KEYS[2], ARGV[1]) -- tidy up a leftover entry
  return 'GONE'
end
if status ~= ARGV[2] then return status end

-- Keys built inside the script: fine on one Redis server (Redis Cluster would need them in KEYS).
if ARGV[3] == '1' then
  local seats = 'event:' .. eventId .. ':seats'
  -- No counter = the event was deleted meanwhile: nothing to give back to.
  if redis.call('EXISTS', seats) == 1 then redis.call('INCRBY', seats, quantity) end
end
local userHold = 'user:' .. userId .. ':hold:' .. eventId
-- Only if it still points to THIS hold: after expiry the user may already have a new one.
if redis.call('GET', userHold) == ARGV[1] then redis.call('DEL', userHold) end
redis.call('DEL', KEYS[1])
redis.call('ZREM', KEYS[2], ARGV[1])
return 'OK'
