import rateLimit from "express-rate-limit";

export function createRateLimits(demo) {
  const limiter = (max, windowMs = 15 * 60 * 1000, keyGenerator) =>
    rateLimit({
      windowMs,
      max,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      ...(keyGenerator ? { keyGenerator } : {}),
      message: { error: "Too many requests. Please try again later." },
    });
  return {
    adminLoginLimit: limiter(6),
    customerLoginLimit: limiter(12),
    customerRegisterLimit: limiter(5),
    verificationLimit: limiter(10),
    orderIpLimit: limiter(demo ? 50 : 5),
    orderAccountLimit: limiter(
      demo ? 50 : 5,
      15 * 60 * 1000,
      (req) => req.checkoutAccount._id,
    ),
  };
}
