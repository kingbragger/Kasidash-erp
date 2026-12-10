export function requestLogger(req, res, next) {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    const line = `${req.method} ${req.originalUrl} ${res.statusCode} - ${duration}ms`;
    if (res.statusCode >= 500) {
      console.error(line);
    } else if (process.env.NODE_ENV === 'development') {
      console.log(line);
    }
  });
  next();
}
