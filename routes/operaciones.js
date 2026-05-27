const express = require('express');
const router  = express.Router();
const sb      = require('../db');

// ── BUSES ─────────────────────────────────────────────────────────────────
router.get('/buses', async (req, res) => {
  const { data, error } = await sb
    .from('bus')
    .select('*, linea(nombre), parqueo(nombre)')
    .order('placa');
  if (error) return res.status(500).json({ error: error.message });

  const result = data.map(b => ({
    ...b,
    porcentaje_ocupacion: Math.round((b.pasajeros_actuales / b.capacidad) * 100),
    estado: getEstadoBus(b.pasajeros_actuales, b.capacidad),
  }));
  res.json(result);
});

router.get('/buses/:id', async (req, res) => {
  const { data, error } = await sb
    .from('bus')
    .select('*, linea(nombre), parqueo(nombre)')
    .eq('id_bus', req.params.id)
    .single();
  if (error) return res.status(404).json({ error: 'Bus no encontrado' });
  res.json(data);
});

router.post('/buses', async (req, res) => {
  const { placa, capacidad, pasajeros_actuales, id_linea, id_parqueo } = req.body;
  if (!placa || !id_parqueo)
    return res.status(400).json({ error: 'Placa y parqueo son requeridos' });

  // Validar regla mínimo/máximo de buses por línea
  if (id_linea) {
    const validacion = await validarBusesPorLinea(id_linea, null);
    if (!validacion.ok) return res.status(400).json({ error: validacion.mensaje });
  }

  const { data, error } = await sb
    .from('bus')
    .insert({ placa, capacidad: capacidad ?? 80, pasajeros_actuales: pasajeros_actuales ?? 0, id_linea, id_parqueo })
    .select().single();
  if (error) return res.status(500).json({ error: error.message });

  // Verificar alerta de baja ocupación
  await verificarAlertaBus(data);

  res.status(201).json(data);
});

router.put('/buses/:id', async (req, res) => {
  const { placa, capacidad, pasajeros_actuales, id_linea, id_parqueo } = req.body;

  // Parqueo requerido siempre
  if (!id_parqueo)
    return res.status(400).json({ error: 'Un bus siempre debe tener un parqueo asignado' });

  // Validar regla mínimo/máximo si cambia de línea
  if (id_linea) {
    const validacion = await validarBusesPorLinea(id_linea, parseInt(req.params.id));
    if (!validacion.ok) return res.status(400).json({ error: validacion.mensaje });
  }

  const { data, error } = await sb
    .from('bus')
    .update({ placa, capacidad, pasajeros_actuales, id_linea, id_parqueo })
    .eq('id_bus', req.params.id)
    .select().single();
  if (error) return res.status(500).json({ error: error.message });

  // Verificar alerta de baja ocupación
  await verificarAlertaBus(data);

  res.json(data);
});

router.delete('/buses/:id', async (req, res) => {
  const { error } = await sb.from('bus').delete().eq('id_bus', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ message: 'Bus eliminado correctamente' });
});

// Validar regla mínimo/máximo buses por línea (punto 5 del enunciado)
async function validarBusesPorLinea(idLinea, idBusExcluir) {
  const { data: estaciones } = await sb
    .from('linea_estacion')
    .select('id_estacion')
    .eq('id_linea', idLinea);

  const numEstaciones = estaciones?.length ?? 0;
  if (numEstaciones === 0) return { ok: true };

  let q = sb.from('bus').select('id_bus').eq('id_linea', idLinea);
  const { data: buses } = await q;
  let numBuses = buses?.length ?? 0;

  // Si estamos agregando uno nuevo, sumar 1
  if (!idBusExcluir) numBuses += 1;

  const minimo = numEstaciones;
  const maximo = numEstaciones * 2;

  if (numBuses > maximo)
    return { ok: false, mensaje: `La linea no puede tener mas de ${maximo} buses (max = 2x estaciones = ${numEstaciones} estaciones).` };

  return { ok: true };
}

async function verificarAlertaBus(bus) {
  if (bus.pasajeros_actuales > 0 && bus.pasajeros_actuales < bus.capacidad * 0.25) {
    // Verificar que no exista ya una alerta reciente no atendida para este bus
    const { data: existente } = await sb
      .from('alerta')
      .select('id_alerta')
      .eq('id_bus', bus.id_bus)
      .eq('tipo', 'baja_ocupacion')
      .eq('atendida', false)
      .limit(1);

    if (!existente?.length) {
      await sb.from('alerta').insert({
        tipo: 'baja_ocupacion',
        descripcion: `Bus ${bus.placa} tiene menos del 25% de ocupacion (${bus.pasajeros_actuales}/${bus.capacidad}). Debe esperar 5 minutos adicionales en cada estacion.`,
        id_bus: bus.id_bus,
        atendida: false,
      });
    }
  }
}

function getEstadoBus(pasajeros, capacidad) {
  const pct = (pasajeros / capacidad) * 100;
  if (pct < 25)  return 'BAJA OCUPACION';
  if (pct > 90)  return 'CASI LLENO';
  return 'NORMAL';
}

// ── PILOTOS ───────────────────────────────────────────────────────────────
router.get('/pilotos', async (req, res) => {
  const { data, error } = await sb.from('piloto').select('*').order('apellido');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.post('/pilotos', async (req, res) => {
  const { nombre, apellido, licencia, telefono, direccion, nivel_educativo, historial_educativo } = req.body;
  if (!nombre || !apellido || !licencia)
    return res.status(400).json({ error: 'Nombre, apellido y licencia son requeridos' });

  const { data, error } = await sb
    .from('piloto')
    .insert({ nombre, apellido, licencia, telefono, direccion, nivel_educativo, historial_educativo })
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

router.put('/pilotos/:id', async (req, res) => {
  const { nombre, apellido, licencia, telefono, direccion, nivel_educativo, historial_educativo } = req.body;
  const { data, error } = await sb
    .from('piloto')
    .update({ nombre, apellido, licencia, telefono, direccion, nivel_educativo, historial_educativo })
    .eq('id_piloto', req.params.id)
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.delete('/pilotos/:id', async (req, res) => {
  const { error } = await sb.from('piloto').delete().eq('id_piloto', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ message: 'Piloto eliminado correctamente' });
});

// ── ALERTAS ───────────────────────────────────────────────────────────────
router.get('/alertas', async (req, res) => {
  const { atendida, tipo } = req.query;
  let q = sb.from('alerta').select('*, estacion(nombre), bus(placa)').order('fecha_hora', { ascending: false });
  if (atendida !== undefined) q = q.eq('atendida', atendida === 'true');
  if (tipo) q = q.eq('tipo', tipo);
  const { data, error } = await q;
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.post('/alertas', async (req, res) => {
  const { tipo, descripcion, id_estacion, id_bus } = req.body;
  if (!tipo || !descripcion)
    return res.status(400).json({ error: 'Tipo y descripcion son requeridos' });

  const { data, error } = await sb
    .from('alerta')
    .insert({ tipo, descripcion, id_estacion: id_estacion || null, id_bus: id_bus || null, atendida: false })
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

router.put('/alertas/:id/atender', async (req, res) => {
  const { data, error } = await sb
    .from('alerta')
    .update({ atendida: true })
    .eq('id_alerta', req.params.id)
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// ── AUTENTICACION ─────────────────────────────────────────────────────────
router.post('/auth/login', async (req, res) => {
  const { correo, password } = req.body;
  if (!correo || !password)
    return res.status(400).json({ error: 'Correo y contrasena son requeridos' });

  const { data, error } = await sb
    .from('usuario')
    .select('*')
    .eq('correo', correo)
    .eq('password', password)
    .single();

  if (error || !data)
    return res.status(401).json({ error: 'Correo o contrasena incorrectos' });

  res.json({
    id: data.id_usuario,
    nombre: data.nombre,
    correo: data.correo,
    rol: data.rol,
    id_estacion: data.id_estacion,
  });
});

// ── REPORTES ──────────────────────────────────────────────────────────────

// Reporte 1: Estaciones por línea con distancia total
router.get('/reportes/estaciones-por-linea/:id', async (req, res) => {
  const { data, error } = await sb
    .from('linea_estacion')
    .select('orden, distancia_anterior, estacion(id_estacion, nombre, capacidad_normal, pasajeros_actuales, municipalidad(nombre))')
    .eq('id_linea', req.params.id)
    .order('orden');

  if (error) return res.status(500).json({ error: error.message });

  const totalKm = data?.reduce((s, x) => s + (x.distancia_anterior ?? 0), 0).toFixed(2);
  res.json({
    total_km: parseFloat(totalKm),
    estaciones: data,
  });
});

// Reporte 2: Buses asignados a una línea
router.get('/reportes/buses-por-linea/:id', async (req, res) => {
  const { data, error } = await sb
    .from('bus')
    .select('*, parqueo(nombre)')
    .eq('id_linea', req.params.id)
    .order('placa');

  if (error) return res.status(500).json({ error: error.message });

  const result = data?.map(b => ({
    ...b,
    porcentaje_ocupacion: Math.round((b.pasajeros_actuales / b.capacidad) * 100),
    estado: getEstadoBus(b.pasajeros_actuales, b.capacidad),
  }));

  res.json({
    total_buses: data?.length ?? 0,
    buses: result,
  });
});

// Reporte 3: Resumen de alertas
router.get('/reportes/alertas', async (req, res) => {
  const { tipo } = req.query;
  let q = sb.from('alerta').select('*, estacion(nombre), bus(placa)').order('fecha_hora', { ascending: false });
  if (tipo) q = q.eq('tipo', tipo);
  const { data, error } = await q;
  if (error) return res.status(500).json({ error: error.message });

  const atendidas  = data?.filter(a => a.atendida).length ?? 0;
  const pendientes = data?.filter(a => !a.atendida).length ?? 0;

  res.json({
    resumen: { total: data?.length ?? 0, atendidas, pendientes },
    alertas: data,
  });
});

// Reporte 4: Accesos por línea
router.get('/reportes/accesos-por-linea/:id', async (req, res) => {
  const { data: le } = await sb
    .from('linea_estacion')
    .select('id_estacion, orden, estacion(nombre)')
    .eq('id_linea', req.params.id)
    .order('orden');

  if (!le?.length) return res.json({ accesos: [] });

  const ids = le.map(x => x.id_estacion);
  const { data: accesos, error } = await sb
    .from('acceso')
    .select('*, estacion(nombre), guardia(nombre, apellido, telefono)')
    .in('id_estacion', ids);

  if (error) return res.status(500).json({ error: error.message });

  res.json({
    total_accesos: accesos?.length ?? 0,
    accesos,
  });
});

module.exports = router;
