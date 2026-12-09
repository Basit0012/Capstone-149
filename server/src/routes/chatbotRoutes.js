import { Router } from 'express';
import {
  askChatbot,
  getChatbotSuggestions,
} from '../controllers/chatbotController.js';

const router = Router();

router.get('/suggestions', getChatbotSuggestions);
router.post('/ask', askChatbot);

export default router;
