import { Router } from 'express';
import { z } from 'zod';
import { db } from '../db/index.js';
import { requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { removeSubscription, saveSubscription, sendPush, vapidKeys } from '../services/push.js';

/** Browser push: the portal subscribes each device that wants alerts. */
const router = Router();
router.use(requireAuth);

router.get('/config', async (req, res) => {
  const { publicKey } = await vapidKeys();
  const n = await db.one('SELECT count(*)::int AS n FROM push_subscriptions WHERE user_id = $1', [req.user.id]);
  res.json({ publicKey, devices: n.n });
});

const SubscriptionSchema = z.object({
  endpoint: z.url().max(1000).refine((u) => u.startsWith('https://'), 'Push endpoints must use HTTPS'),
  keys: z.object({ p256dh: z.string().min(20).max(200), auth: z.string().min(8).max(100) }),
});

router.post('/subscribe', validate(SubscriptionSchema), async (req, res) => {
  await saveSubscription(req.user.id, req.body, req.get('user-agent'));
  res.status(201).json({ ok: true });
});

router.post('/unsubscribe', validate(z.object({ endpoint: z.string().max(1000) })), async (req, res) => {
  await removeSubscription(req.user.id, req.body.endpoint);
  res.json({ ok: true });
});

router.post('/test', async (req, res) => {
  const delivered = await sendPush(req.user.id, {
    title: 'CareCall alerts are on',
    body: 'This device will now show emergency and care alerts.',
    link: '/profile',
  });
  res.json({ delivered });
});

export default router;
