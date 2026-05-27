require('dotenv').config();
const express  = require('express');
const cors     = require('cors');
const app      = express();
const PORT     = process.env.PORT || 3000;

// Middlewares
app.use(cors());
app.use(express.json());

// Health check
app.get('/', (req, res) => {
  res.json({
    sistema: 'Transmetro Guatemala — API REST',
    version: '2.0',
    empresa: 'BAGQ Solutions',
    estado: 'operativo',
    timestamp: new Date().toISOString(),
  });
});

// Rutas
app.use('/api', require('./routes/general'));
app.use('/api', require('./routes/operaciones'));

// 404
app.use((req, res) => {
  res.status(404).json({ error: `Endpoint no encontrado: ${req.method} ${req.path}` });
});

// Error handler
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Error interno del servidor' });
});

app.listen(PORT, () => {
  console.log(`Transmetro API corriendo en puerto ${PORT}`);
});
