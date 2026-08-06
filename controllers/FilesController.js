import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import mongodb from 'mongodb';
import dbClient from '../utils/db.mjs';
import redisClient from '../utils/redis.mjs';

const VALID_TYPES = ['folder', 'file', 'image'];

class FilesController {
  static async postUpload(req, res) {
    const token = req.headers['x-token'];
    if (!token) {
      return res.status(401).json({ error: 'Unauthorized' });
    }

    const key = `auth_${token}`;
    let userId;
    try {
      userId = await redisClient.get(key);
      if (!userId) {
        return res.status(401).json({ error: 'Unauthorized' });
      }

      const user = await dbClient.db.collection('users').findOne({
        _id: new mongodb.ObjectId(userId),
      });
      if (!user) {
        return res.status(401).json({ error: 'Unauthorized' });
      }
    } catch (err) {
      return res.status(500).json({ error: err.message || err.toString() });
    }

    const { name, type, data } = req.body;
    let { parentId, isPublic } = req.body;

    if (!name) {
      return res.status(400).json({ error: 'Missing name' });
    }

    if (!type || !VALID_TYPES.includes(type)) {
      return res.status(400).json({ error: 'Missing type' });
    }

    if (type !== 'folder' && !data) {
      return res.status(400).json({ error: 'Missing data' });
    }

    if (parentId === undefined || parentId === null) {
      parentId = 0;
    }

    if (parentId && parentId !== 0 && parentId !== '0') {
      try {
        const parent = await dbClient.db.collection('files').findOne({
          _id: new mongodb.ObjectId(parentId),
        });
        if (!parent) {
          return res.status(400).json({ error: 'Parent not found' });
        }
        if (parent.type !== 'folder') {
          return res.status(400).json({ error: 'Parent is not a folder' });
        }
      } catch (err) {
        return res.status(400).json({ error: 'Parent not found' });
      }
    }

    if (isPublic === undefined) {
      isPublic = false;
    }

    const fileDoc = {
      userId: new mongodb.ObjectId(userId),
      name,
      type,
      isPublic,
      parentId: (parentId === 0 || parentId === '0')
        ? '0'
        : new mongodb.ObjectId(parentId),
    };

    const responseParentId = (parentId === 0 || parentId === '0')
      ? 0
      : parentId.toString();

    if (type === 'folder') {
      try {
        const result = await dbClient.db.collection('files').insertOne(fileDoc);
        return res.status(201).json({
          id: result.insertedId.toString(),
          userId,
          name,
          type,
          isPublic,
          parentId: responseParentId,
        });
      } catch (err) {
        return res.status(500).json({ error: err.message || err.toString() });
      }
    }

    const folderPath = process.env.FOLDER_PATH || '/tmp/files_manager';
    if (!fs.existsSync(folderPath)) {
      fs.mkdirSync(folderPath, { recursive: true });
    }

    const fileName = uuidv4();
    const localPath = path.resolve(folderPath, fileName);
    const fileContent = Buffer.from(data, 'base64');

    try {
      fs.writeFileSync(localPath, fileContent);
      fileDoc.localPath = localPath;

      const result = await dbClient.db.collection('files').insertOne(fileDoc);
      return res.status(201).json({
        id: result.insertedId.toString(),
        userId,
        name,
        type,
        isPublic,
        parentId: responseParentId,
      });
    } catch (err) {
      return res.status(500).json({ error: err.message || err.toString() });
    }
  }
}

export default FilesController;
