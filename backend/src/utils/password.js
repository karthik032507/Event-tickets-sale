import bcrypt from "bcryptjs";

// Cost 10 = 2^10 hashing rounds (~70 ms). Slow on purpose: a stolen hash is expensive to brute-force (D37).
const BCRYPT_COST = 10;

export const hashPassword = (password) => bcrypt.hash(password, BCRYPT_COST); // salt is generated and stored inside the hash
export const verifyPassword = (password, hash) => bcrypt.compare(password, hash);

// Used when the email doesn't exist, so a "no such user" login takes as long as a "wrong password" one.
export const DUMMY_HASH = bcrypt.hashSync("dummy-password-for-equal-timing", BCRYPT_COST);
