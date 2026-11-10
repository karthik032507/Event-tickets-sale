-- Payment failed: back from "paying" to "held" with the ORIGINAL expiry, so the user can retry.
-- If that time has already passed, the sweeper releases the seats on its next run.
--
-- KEYS[1] hold:{holdId}   KEYS[2] holds:expiring
-- ARGV    holdId
--
-- Returns 1 if restored, 0 if the hold wasn't "paying"

local hold = redis.call('HMGET', KEYS[1], 'status', 'expiresAt')
if hold[1] ~= 'paying' then return 0 end

redis.call('HSET', KEYS[1], 'status', 'held')
redis.call('ZADD', KEYS[2], hold[2], ARGV[1])
return 1
