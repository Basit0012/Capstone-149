// Listing 2: Role guard middleware (HTTP 403 on role mismatch)
export const authorizeRoles = (...allowed) => (req, res, next) => {
  if (!req.user || !allowed.includes(req.user.role)) {
    return res.status(403).json({ error: 'Access denied' });
  }
  next();
};
