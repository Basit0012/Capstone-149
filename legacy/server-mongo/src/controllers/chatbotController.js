import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { User } from '../models/User.js';
import {
  generateChatResponse,
  getChatContextSuggestions,
} from '../services/chatbotService.js';

async function resolveOptionalUser(req) {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
    const token = authHeader.slice(7).trim();
    if (!token) return null;
    const payload = jwt.verify(token, config.jwtSecret);
    const user = await User.findById(payload.sub).select('-passwordHash').lean();
    if (!user) return null;
    return {
      id: user._id.toString(),
      role: user.role,
      name: user.name,
      jurisdiction: user.jurisdiction,
    };
  } catch {
    return null;
  }
}

export async function askChatbot(req, res, next) {
  try {
    const { message } = req.body || {};
    if (!message || typeof message !== 'string' || !message.trim()) {
      return res.status(400).json({ error: 'message is required' });
    }
    if (message.length > 1000) {
      return res.status(400).json({ error: 'message exceeds 1000 characters' });
    }

    const user = await resolveOptionalUser(req);
    const result = await generateChatResponse({
      message: message.trim(),
      user,
    });
    return res.json(result);
  } catch (err) {
    next(err);
  }
}

export async function getChatbotSuggestions(req, res, next) {
  try {
    const user = await resolveOptionalUser(req);
    const result = await getChatContextSuggestions(user);
    return res.json(result);
  } catch (err) {
    next(err);
  }
}
