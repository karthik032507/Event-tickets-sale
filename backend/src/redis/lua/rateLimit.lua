-- Sliding window log (D67): one sorted set per client, member = request id, score = time in ms.
-- One atomic step: drop timestamps older than the window, count, and record this request if allowed.
-- Exact (no 2x burst at window edges like a fixed window) and at most `limit` entries per key.
--
-- KEYS[1] rl:{route}:{client}
-- ARGV    now (ms), windowMs, limit, requestId
--
-- Returns {allowed (1|0), remaining, retryAfterMs}

local now, window, limit = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])

redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])

if count >= limit then
  -- The oldest request still in the window decides when the next slot opens.
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  return {0, 0, tonumber(oldest[2]) + window - now}
end

redis.call('ZADD', KEYS[1], now, ARGV[4])
redis.call('PEXPIRE', KEYS[1], window) -- an idle client's key cleans itself up
return {1, limit - count - 1, 0}
