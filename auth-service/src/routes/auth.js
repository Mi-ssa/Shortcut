import bcrypt from 'bcryptjs';
import { pool } from '../db.js';
import { loginSchema, registerSchema } from '../schemas.js';

export default async function authRoutes(app) {
  app.post('/register', async (request, reply) => {
    const { email, password } = registerSchema.parse(request.body);
    const passwordHash = await bcrypt.hash(password, 10);

    const { rows } = await pool.query(
      `INSERT INTO users (email, password_hash)
       VALUES ($1, $2)
       RETURNING id, email, plan`,
      [email, passwordHash],
    );

    return reply.code(201).send(rows[0]);
  });

  app.post('/login', async (request, reply) => {
    const { email, password } = loginSchema.parse(request.body);
    const { rows } = await pool.query(
      'SELECT id, email, password_hash, plan FROM users WHERE email = $1',
      [email],
    );
    const user = rows[0];

    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return reply.code(401).send({
        error: 'unauthorized',
        message: 'Credenciales inválidas.',
      });
    }

    const token = app.jwt.sign({ sub: user.id, plan: user.plan });
    return reply.send({ token });
  });

  app.get('/me', { preHandler: app.authenticate }, async (request, reply) => {
    const { rows } = await pool.query(
      'SELECT id, email, plan FROM users WHERE id = $1',
      [request.user.sub],
    );

    if (!rows[0]) {
      return reply.code(401).send({
        error: 'unauthorized',
        message: 'Token inválido o usuario inexistente.',
      });
    }

    return rows[0];
  });
}
