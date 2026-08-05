import redisClient from '../utils/redis.mjs';
import dbClient from '../utils/db.mjs';

class AppController {
  static getStatus(req, res) {
    res.status(200).json({
      redis: redisClient.isAlive(),
      db: dbClient.isAlive(),
    });
  }

  static async getStats(req, res) {
    try {
      const users = await dbClient.nbUsers();
      const files = await dbClient.nbFiles();
      res.status(200).json({ users, files });
    } catch (err) {
      res.status(500).json({ error: err.message || err.toString() });
    }
  }
}

export default AppController;
