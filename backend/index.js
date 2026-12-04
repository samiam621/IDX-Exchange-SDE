const express = require('express');
const healthRoute = require('./routes/health');
const propertiesRoute = require('./routes/properties');

const app = express();

// request log: "<time> GET /api/properties?city=Irvine 200 12.3ms"
// performance.now() gives sub-millisecond precision (Date.now() rounds to whole ms)
app.use((req, res, next) => {
    const startedAt = performance.now();
    const timestamp = new Date().toISOString();

    res.on('finish', () => {
        const duration = (performance.now() - startedAt).toFixed(1);
        console.info(`${timestamp} ${req.method} ${req.originalUrl} ${res.statusCode} ${duration}ms`);
    });

    next();
});

app.use('/api', healthRoute);
app.use('/api/properties', propertiesRoute);

// only listen when run directly (npm start); tests import the app and drive it with supertest
if (require.main === module) {
    app.listen(5000, () => console.info('Server running on port 5000'));
}

module.exports = app;
