const express = require('express');
const router  = express.Router();
const sb      = require('../db');

// Audit helper — registra operaciones criticas (RNF-08)
async function audit(idUsuario, accion, tabla, idRegistro, detalle) {
  try {
    await sb.from('log_auditoria').insert({
      id_usuario: idUsuario ?? null, accion, tabla,
      id_registro: String(idRegistro ?? ''),
      detalle: detalle ? JSON.stringify(detalle) : null,
      fecha: new Date().toISOString(),
    });
  } catch (_) {}
}

// ── MUNICIPALIDADES ───────────────────────────────────────────────────────
router.get('/municipalidades', async (req, res) => {
  const { data, error } = await sb.from('municipalidad').select('*').order('nombre');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// ── LINEAS ────────────────────────────────────────────────────────────────
router.get('/lineas', async (req, res) => {
  const { data, error } = await sb
    .from('linea')
    .select('*, municipalidad(nombre)')
    .order('nombre');
  if (error) return res.status(500).json({ error: error.message });

  // Agregar conteo de estaciones y buses
  const { data: le } = await sb.from('linea_estacion').select('id_linea');
  const { data: buses } = await sb.from('bus').select('id_linea');

  const result = data.map(l => ({
    ...l,
    num_estaciones: le?.filter(x => x.id_linea === l.id_linea).length ?? 0,
    num_buses: buses?.filter(x => x.id_linea === l.id_linea).length ?? 0,
  }));

  res.json(result);
});

router.get('/lineas/:id', async (req, res) => {
  const { data, error } = await sb
    .from('linea')
    .select('*, municipalidad(nombre)')
    .eq('id_linea', req.params.id)
    .single();
  if (error) return res.status(404).json({ error: 'Linea no encontrada' });
  res.json(data);
});

router.post('/lineas', async (req, res) => {
  const { nombre, id_municipalidad } = req.body;
  if (!nombre || !id_municipalidad)
    return res.status(400).json({ error: 'Nombre y municipalidad son requeridos' });

  const { data, error } = await sb.from('linea').insert({ nombre, id_municipalidad }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

router.put('/lineas/:id', async (req, res) => {
  const { nombre, id_municipalidad } = req.body;
  const { data, error } = await sb
    .from('linea')
    .update({ nombre, id_municipalidad })
    .eq('id_linea', req.params.id)
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.delete('/lineas/:id', async (req, res) => {
  const { error } = await sb.from('linea').delete().eq('id_linea', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ message: 'Linea eliminada correctamente' });
});

// Accesos de una línea (punto 8 del enunciado)
router.get('/lineas/:id/accesos', async (req, res) => {
  const { data: le } = await sb
    .from('linea_estacion')
    .select('id_estacion, orden')
    .eq('id_linea', req.params.id)
    .order('orden');

  if (!le?.length) return res.json([]);

  const ids = le.map(x => x.id_estacion);
  const { data: accesos, error } = await sb
    .from('acceso')
    .select('*, estacion(nombre), guardia(nombre, apellido)')
    .in('id_estacion', ids);

  if (error) return res.status(500).json({ error: error.message });
  res.json(accesos);
});

// Estaciones de una línea en orden
router.get('/lineas/:id/estaciones', async (req, res) => {
  const { data, error } = await sb
    .from('linea_estacion')
    .select('orden, distancia_anterior, estacion(*, municipalidad(nombre))')
    .eq('id_linea', req.params.id)
    .order('orden');
  if (error) return res.status(500).json({ error: error.message });

  const totalKm = data?.reduce((s, x) => s + (x.distancia_anterior ?? 0), 0).toFixed(2);
  res.json({ estaciones: data, total_km: parseFloat(totalKm) });
});

// Agregar estacion a una linea con orden y distancia (RF-06 / RF-07)
router.post('/lineas/:id/estaciones', async (req, res) => {
  const { id_estacion, orden, distancia_anterior } = req.body;
  if (!id_estacion) return res.status(400).json({ error: 'id_estacion es requerido' });

  // Verificar que no exista ya en esta linea
  const { data: existe } = await sb.from('linea_estacion')
    .select('id_linea').eq('id_linea', req.params.id).eq('id_estacion', id_estacion).single();
  if (existe) return res.status(400).json({ error: 'Esta estacion ya pertenece a la linea' });

  const { data, error } = await sb.from('linea_estacion')
    .insert({ id_linea: req.params.id, id_estacion, orden: orden ?? 1, distancia_anterior: distancia_anterior ?? 0 })
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

// Actualizar orden y distancia de una estacion en la linea (RF-07)
router.put('/lineas/:id/estaciones/:idEst', async (req, res) => {
  const { orden, distancia_anterior } = req.body;
  const { data, error } = await sb.from('linea_estacion')
    .update({ orden, distancia_anterior })
    .eq('id_linea', req.params.id).eq('id_estacion', req.params.idEst)
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Quitar estacion de una linea (RF-06)
router.delete('/lineas/:id/estaciones/:idEst', async (req, res) => {
  const { error } = await sb.from('linea_estacion')
    .delete().eq('id_linea', req.params.id).eq('id_estacion', req.params.idEst);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ message: 'Estacion removida de la linea' });
});

// ── ESTACIONES ────────────────────────────────────────────────────────────
router.get('/estaciones', async (req, res) => {
  const { data, error } = await sb
    .from('estacion')
    .select('*, municipalidad(nombre)')
    .order('nombre');
  if (error) return res.status(500).json({ error: error.message });

  const result = data.map(e => ({
    ...e,
    porcentaje_ocupacion: Math.round((e.pasajeros_actuales / e.capacidad_normal) * 100),
    estado: getEstadoEstacion(e.pasajeros_actuales, e.capacidad_normal),
  }));
  res.json(result);
});

router.get('/estaciones/:id', async (req, res) => {
  const { data, error } = await sb
    .from('estacion')
    .select('*, municipalidad(nombre)')
    .eq('id_estacion', req.params.id)
    .single();
  if (error) return res.status(404).json({ error: 'Estacion no encontrada' });
  res.json({
    ...data,
    porcentaje_ocupacion: Math.round((data.pasajeros_actuales / data.capacidad_normal) * 100),
    estado: getEstadoEstacion(data.pasajeros_actuales, data.capacidad_normal),
  });
});

router.post('/estaciones', async (req, res) => {
  const { nombre, id_municipalidad, capacidad_normal, pasajeros_actuales } = req.body;
  if (!nombre || !id_municipalidad)
    return res.status(400).json({ error: 'Nombre y municipalidad son requeridos' });

  const { data, error } = await sb
    .from('estacion')
    .insert({ nombre, id_municipalidad, capacidad_normal: capacidad_normal ?? 100, pasajeros_actuales: pasajeros_actuales ?? 0 })
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

router.put('/estaciones/:id', async (req, res) => {
  const { nombre, id_municipalidad, capacidad_normal, pasajeros_actuales } = req.body;
  // Solo incluir los campos que llegaron (para que el operador pueda hacer update parcial)
  const campos = {};
  if (nombre            !== undefined) campos.nombre            = nombre;
  if (id_municipalidad  !== undefined) campos.id_municipalidad  = id_municipalidad;
  if (capacidad_normal  !== undefined) campos.capacidad_normal  = capacidad_normal;
  if (pasajeros_actuales!== undefined) campos.pasajeros_actuales= pasajeros_actuales;
  const { data, error } = await sb
    .from('estacion')
    .update(campos)
    .eq('id_estacion', req.params.id)
    .select().single();
  if (error) return res.status(500).json({ error: error.message });

  // Verificar si se debe generar alerta de sobrecupo
  if (data.pasajeros_actuales > data.capacidad_normal * 1.5) {
    await sb.from('alerta').insert({
      tipo: 'sobrecupo',
      descripcion: `Estacion ${data.nombre} supero el 150% de su capacidad (${pasajeros_actuales}/${capacidad_normal} pasajeros).`,
      id_estacion: data.id_estacion,
      atendida: false,
    });
  }

  res.json(data);
});

router.delete('/estaciones/:id', async (req, res) => {
  const { error } = await sb.from('estacion').delete().eq('id_estacion', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ message: 'Estacion eliminada correctamente' });
});

// Accesos de una estación
router.get('/estaciones/:id/accesos', async (req, res) => {
  const { data, error } = await sb
    .from('acceso')
    .select('*, guardia(nombre, apellido, telefono)')
    .eq('id_estacion', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

function getEstadoEstacion(pasajeros, capacidad) {
  const pct = (pasajeros / capacidad) * 100;
  if (pct > 150) return 'SOBRECUPO';
  if (pct > 100) return 'LLENA';
  if (pct > 75)  return 'CASI LLENA';
  return 'NORMAL';
}

module.exports = router;

// ── PARQUEOS ──────────────────────────────────────────────────────────────
router.get('/parqueos', async (req, res) => {
  const { data, error } = await sb.from('parqueo').select('*').order('nombre');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.post('/parqueos', async (req, res) => {
  const { nombre, direccion } = req.body;
  if (!nombre) return res.status(400).json({ error: 'Nombre es requerido' });
  const { data, error } = await sb.from('parqueo').insert({ nombre, direccion }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

// ── GUARDIAS ──────────────────────────────────────────────────────────────
router.get('/guardias', async (req, res) => {
  const { data, error } = await sb.from('guardia').select('*').order('apellido');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.get('/guardias/:id', async (req, res) => {
  const { data, error } = await sb.from('guardia').select('*').eq('id_guardia', req.params.id).single();
  if (error) return res.status(404).json({ error: 'Guardia no encontrado' });
  res.json(data);
});

router.post('/guardias', async (req, res) => {
  const { nombre, apellido, telefono } = req.body;
  if (!nombre || !apellido) return res.status(400).json({ error: 'Nombre y apellido son requeridos' });
  const { data, error } = await sb.from('guardia').insert({ nombre, apellido, telefono }).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

router.put('/guardias/:id', async (req, res) => {
  const { nombre, apellido, telefono } = req.body;
  const { data, error } = await sb.from('guardia').update({ nombre, apellido, telefono }).eq('id_guardia', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.delete('/guardias/:id', async (req, res) => {
  const { error } = await sb.from('guardia').delete().eq('id_guardia', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ message: 'Guardia eliminado correctamente' });
});

// ── ACCESOS ───────────────────────────────────────────────────────────────
router.get('/accesos', async (req, res) => {
  const { data, error } = await sb
    .from('acceso')
    .select('*, estacion(nombre), guardia(nombre, apellido, telefono)')
    .order('id_acceso');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.get('/accesos/:id', async (req, res) => {
  const { data, error } = await sb
    .from('acceso')
    .select('*, estacion(nombre), guardia(nombre, apellido, telefono)')
    .eq('id_acceso', req.params.id)
    .single();
  if (error) return res.status(404).json({ error: 'Acceso no encontrado' });
  res.json(data);
});

router.post('/accesos', async (req, res) => {
  const { descripcion, id_estacion, id_guardia } = req.body;
  if (!descripcion || !id_estacion) return res.status(400).json({ error: 'Descripcion y estacion son requeridos' });
  const { data, error } = await sb
    .from('acceso')
    .insert({ descripcion, id_estacion, id_guardia: id_guardia || null })
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

router.put('/accesos/:id', async (req, res) => {
  const { descripcion, id_estacion, id_guardia } = req.body;
  const { data, error } = await sb
    .from('acceso')
    .update({ descripcion, id_estacion, id_guardia: id_guardia || null })
    .eq('id_acceso', req.params.id)
    .select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.delete('/accesos/:id', async (req, res) => {
  const { error } = await sb.from('acceso').delete().eq('id_acceso', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ message: 'Acceso eliminado correctamente' });
});

// ── PARQUEOS (PUT / DELETE) ───────────────────────────────────────────────
router.put('/parqueos/:id', async (req, res) => {
  const { nombre, direccion } = req.body;
  if (!nombre) return res.status(400).json({ error: 'Nombre es requerido' });
  const { data, error } = await sb.from('parqueo').update({ nombre, direccion }).eq('id_parqueo', req.params.id).select().single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.delete('/parqueos/:id', async (req, res) => {
  const { error } = await sb.from('parqueo').delete().eq('id_parqueo', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ message: 'Parqueo eliminado correctamente' });
});

// ── USUARIOS ──────────────────────────────────────────────────────────────
router.get('/usuarios', async (req, res) => {
  const { data, error } = await sb
    .from('usuario')
    .select('id_usuario, nombre, correo, rol, id_estacion, estacion(nombre)')
    .order('nombre');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.post('/usuarios', async (req, res) => {
  const { nombre, correo, password, rol, id_estacion } = req.body;
  if (!nombre || !correo || !password || !rol)
    return res.status(400).json({ error: 'Nombre, correo, contrasena y rol son requeridos' });
  // Verificar que el correo no exista
  const { data: existe } = await sb.from('usuario').select('id_usuario').eq('correo', correo).single();
  if (existe) return res.status(400).json({ error: 'Ya existe un usuario con ese correo' });
  // Hash de la contraseña antes de guardar (RNF-03)
  const passwordHash = await bcrypt.hash(password, SALT);
  const { data, error } = await sb.from('usuario')
    .insert({ nombre, correo, password: passwordHash, rol, id_estacion: rol === 'operador' ? (id_estacion || null) : null })
    .select('id_usuario, nombre, correo, rol, id_estacion, estacion(nombre)').single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

router.put('/usuarios/:id', async (req, res) => {
  const { nombre, correo, password, rol, id_estacion } = req.body;
  if (!nombre || !correo || !rol)
    return res.status(400).json({ error: 'Nombre, correo y rol son requeridos' });
  const campos = {
    nombre, correo, rol,
    id_estacion: rol === 'operador' ? (id_estacion || null) : null,
  };
  // Solo hashear y actualizar si se envió una nueva contraseña
  if (password && password.trim() !== '') {
    const bcrypt = require('bcryptjs');
    campos.password = await bcrypt.hash(password.trim(), 10);
  }
  const { data, error } = await sb.from('usuario')
    .update(campos).eq('id_usuario', req.params.id)
    .select('id_usuario, nombre, correo, rol, id_estacion, estacion(nombre)').single();
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.delete('/usuarios/:id', async (req, res) => {
  const { error } = await sb.from('usuario').delete().eq('id_usuario', req.params.id);
  if (error) return res.status(500).json({ error: error.message });
  res.json({ message: 'Usuario eliminado' });
});

// ── AUDITORIA (RNF-08) ────────────────────────────────────────────────────
// Registra una accion en la tabla log_auditoria
// Se llama desde los endpoints críticos
async function audit(idUsuario, accion, tabla, idRegistro, detalle = '') {
  try {
    await sb.from('log_auditoria').insert({
      id_usuario:   idUsuario ?? null,
      accion,
      tabla,
      id_registro:  String(idRegistro ?? ''),
      detalle:      detalle ? JSON.stringify(detalle) : null,
      fecha:        new Date().toISOString(),
    });
  } catch (_) { /* no bloquear si falla el log */ }
}
module.exports.audit = audit;

router.get('/auditoria', async (req, res) => {
  const { tabla, limit = 100 } = req.query;
  let q = sb
    .from('log_auditoria')
    .select('*, usuario(nombre, correo)')
    .order('fecha', { ascending: false })
    .limit(parseInt(limit));
  if (tabla) q = q.eq('tabla', tabla);
  const { data, error } = await q;
  if (error) return res.status(500).json({ error: error.message });
  res.json(data ?? []);
});
