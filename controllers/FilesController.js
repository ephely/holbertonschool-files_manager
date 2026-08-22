import { v4 as uuidv4 } from 'uuid';
import fs from 'fs';
import path from 'path';
import mime from 'mime-types';
import mongodb from 'mongodb';
import dbClient from '../utils/db.mjs';
import redisClient from '../utils/redis.mjs';

const VALID_TYPES = ['folder', 'file', 'image'];

class FilesController {
  static async retrieveUser(req, res) {
    const token = req.headers['x-token'];
    if (!token) {
      res.status(401).json({ error: 'Unauthorized' });
      return null;
    }

    const key = `auth_${token}`;
    try {
      const userId = await redisClient.get(key);
      if (!userId) {
        res.status(401).json({ error: 'Unauthorized' });
        return null;
      }

      const user = await dbClient.db.collection('users').findOne({
        _id: new mongodb.ObjectId(userId),
      });
      if (!user) {
        res.status(401).json({ error: 'Unauthorized' });
        return null;
      }

      return userId;
    } catch (err) {
      res.status(500).json({ error: err.message || err.toString() });
      return null;
    }
  }

  static async getUserIdFromToken(req) {
    const token = req.headers['x-token'];
    if (!token) {
      return null;
    }

    const key = `auth_${token}`;
    try {
      const userId = await redisClient.get(key);
      if (!userId) {
        return null;
      }

      const user = await dbClient.db.collection('users').findOne({
        _id: new mongodb.ObjectId(userId),
      });
      if (!user) {
        return null;
      }

      return userId;
    } catch (err) {
      return null;
    }
  }

  static formatFileDocument(file) {
    return {
      id: file._id.toString(),
      userId: file.userId.toString(),
      name: file.name,
      type: file.type,
      isPublic: file.isPublic,
      parentId: file.parentId === '0' ? 0 : file.parentId.toString(),
    };
  }

  static parseParentId(parentId) {
    if (parentId === undefined || parentId === null) {
      return '0';
    }
    if (parentId === 0 || parentId === '0') {
      return '0';
    }
    try {
      return new mongodb.ObjectId(parentId);
    } catch (err) {
      return null;
    }
  }

  static async getShow(req, res) {
    const userId = await FilesController.retrieveUser(req, res);
    if (!userId) {
      return null;
    }

    try {
      const file = await dbClient.db.collection('files').findOne({
        _id: new mongodb.ObjectId(req.params.id),
        userId: new mongodb.ObjectId(userId),
      });
      if (!file) {
        return res.status(404).json({ error: 'Not found' });
      }

      return res.status(200).json(FilesController.formatFileDocument(file));
    } catch (err) {
      return res.status(404).json({ error: 'Not found' });
    }
  }

  static async updateIsPublic(req, res, isPublic) {
    const userId = await FilesController.retrieveUser(req, res);
    if (!userId) {
      return null;
    }

    try {
      const result = await dbClient.db.collection('files').findOneAndUpdate(
        {
          _id: new mongodb.ObjectId(req.params.id),
          userId: new mongodb.ObjectId(userId),
        },
        { $set: { isPublic } },
        { returnOriginal: false },
      );

      if (!result.value) {
        return res.status(404).json({ error: 'Not found' });
      }

      return res.status(200).json(FilesController.formatFileDocument(result.value));
    } catch (err) {
      return res.status(404).json({ error: 'Not found' });
    }
  }

  static async putPublish(req, res) {
    return FilesController.updateIsPublic(req, res, true);
  }

  static async putUnpublish(req, res) {
    return FilesController.updateIsPublic(req, res, false);
  }

  static async getFile(req, res) {
    try {
      const file = await dbClient.db.collection('files').findOne({
        _id: new mongodb.ObjectId(req.params.id),
      });
      if (!file) {
        return res.status(404).json({ error: 'Not found' });
      }

      if (!file.isPublic) {
        const userId = await FilesController.getUserIdFromToken(req);
        if (!userId || userId !== file.userId.toString()) {
          return res.status(404).json({ error: 'Not found' });
        }
      }

      if (file.type === 'folder') {
        return res.status(400).json({ error: "A folder doesn't have content" });
      }

      if (!file.localPath || !fs.existsSync(file.localPath)) {
        return res.status(404).json({ error: 'Not found' });
      }

      const mimeType = mime.contentType(file.name) || 'text/plain; charset=utf-8';
      const fileContent = fs.readFileSync(file.localPath);

      res.setHeader('Content-Type', mimeType);
      return res.status(200).send(fileContent);
    } catch (err) {
      return res.status(404).json({ error: 'Not found' });
    }
  }

  static async getIndex(req, res) {
    const userId = await FilesController.retrieveUser(req, res);
    if (!userId) {
      return null;
    }

    const parentId = FilesController.parseParentId(req.query.parentId);
    if (parentId === null) {
      return res.status(200).json([]);
    }

    const page = req.query.page ? parseInt(req.query.page, 10) : 0;

    try {
      const files = await dbClient.db.collection('files').aggregate([
        {
          $match: {
            userId: new mongodb.ObjectId(userId),
            parentId,
          },
        },
        { $skip: page * 20 },
        { $limit: 20 },
      ]).toArray();

      return res.status(200).json(
        files.map((file) => FilesController.formatFileDocument(file)),
      );
    } catch (err) {
      return res.status(500).json({ error: err.message || err.toString() });
    }
  }

  static async postUpload(req, res) {
    const userId = await FilesController.retrieveUser(req, res);
    if (!userId) {
      return null;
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
