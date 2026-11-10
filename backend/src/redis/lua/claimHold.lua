-- Pay, step 1 (D59): move the hold from "held" to "paying".
-- The payment request and the expiry sweeper race for the same hold; this script decides who wins.
--
-- KEYS[1] hold:{holdId}   KEYS[2] holds:expiring
-- ARGV    holdId, userId, now (ms), paymentDeadline (ms)
--
-- Returns {"OK", eventId, quantity, unitPrice} | {"NOT_FOUND"} | {"PAYING"} | {"EXPIRED"}

local hold = redis.call('HMGET', KEYS[1], 'userId', 'status', 'expiresAt', 'eventId', 'quantity', 'unitPrice')
if hold[1] ~= ARGV[2] then return {'NOT_FOUND'} end -- no such hold, or someone else's
if hold[2] == 'paying' then return {'PAYING'} end
if tonumber(hold[3]) <= tonumber(ARGV[3]) then return {'EXPIRED'} end

redis.call('HSET', KEYS[1], 'status', 'paying')
-- Stays in the expiry set, with a later deadline: if this server crashes mid-payment,
-- the sweeper still finds the hold and sorts it out (see jobs/holdSweeper.js).
redis.call('ZADD', KEYS[2], ARGV[4], ARGV[1])
return {'OK', hold[4], hold[5], hold[6]}
