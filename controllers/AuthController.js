import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';
import dbClient from '../utils/db.mjs';
import redisClient from '../utils/redis.mjs';

class AuthController {
  static async getConnect(req, res) {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Basic ')) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const base64Credentials = authHeader.substring(6);
    const decodedCredentials = Buffer.from(base64Credentials, 'base64').toString('utf-8');
    const colonIndex = decodedCredentials.indexOf(':');
    if (colonIndex === -1) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const email = decodedCredentials.substring(0, colonIndex);
    const password = decodedCredentials.substring(colonIndex + 1);

    try {
      const hashedPassword = crypto.createHash('sha1').update(password).digest('hex');
      const user = await dbClient.db.collection('users').findOne({ email, password: hashedPassword });
      if (!user) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      const token = uuidv4();
      const key = `auth_${token}`;
      // Store in Redis for 24 hours (24 * 3600 = 86400 seconds)
      await redisClient.set(key, user._id.toString(), 24 * 60 * 60);

      return res.status(200).json({ token });
    } catch (err) {
      return res.status(500).json({ error: err.message || err.toString() });
    }
  }

  static async getDisconnect(req, res) {
    const token = req.headers['x-token'];
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const key = `auth_${token}`;
    try {
      const userId = await redisClient.get(key);
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      await redisClient.del(key);
      return res.status(204).send();
    } catch (err) {
      return res.status(500).json({ error: err.message || err.toString() });
    }
  }
}

export default AuthController;
