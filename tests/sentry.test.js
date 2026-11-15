'use strict';

// Sentry se inicializa antes de cargar Express, como en server.js, pero sin enviar
// nada: beforeSend guarda los eventos en memoria para poder comprobarlos.
const Sentry = require('@sentry/node');

const events = [];
// En Jest, Sentry avisa de que no puede registrar algunos ganchos del cargador de módulos.
const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
Sentry.init({
  dsn: 'https://clave@sentry.invalid/1',
  sendDefaultPii: false,
  tracesSampleRate: 0,
  beforeSend(event) {
    events.push(event);
    return null;
  },
});
warn.mockRestore();

// Forzamos un error inesperado al listar ficheros (sin tocar la base de datos).
jest.mock('../src/services/files.service', () => ({
  list: jest.fn().mockRejectedValue(new Error('fallo simulado al listar')),
}));

const request = require('supertest');
const jwt = require('jsonwebtoken');
const createApp = require('../src/app');

afterAll(() => Sentry.close());

test('un error 5xx llega a Sentry con el reqId, la ruta y el id del usuario', async () => {
  const userId = '0f8e4a52-6a3b-4c1d-9e2f-3a4b5c6d7e8f';
  const token = jwt.sign({ sub: userId }, process.env.JWT_SECRET, { algorithm: 'HS256', expiresIn: '1h' });

  const res = await request(createApp()).get('/files').set('Authorization', `Bearer ${token}`).expect(500);
  await Sentry.flush(2000);

  const event = events.find((e) => e.exception?.values?.[0]?.value === 'fallo simulado al listar');
  expect(event).toBeDefined();
  expect(event.tags.reqId).toBe(res.headers['x-request-id']);
  expect(event.user.id).toBe(userId);
  expect(event.transaction).toBe('GET /files');
});
