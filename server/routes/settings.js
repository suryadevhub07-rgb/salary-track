const express = require('express');
const { z } = require('zod');
const Setting = require('../models/Setting');
const { requireAuth } = require('../middleware/auth');
const validate = require('../middleware/validate');
const asyncRoute = require('../utils/asyncRoute');

const router = express.Router();
router.use(requireAuth);

function publicSettings(setting) {
  return {
    currency: setting.currency || 'INR',
    appearance: setting.appearance || 'Light',
    notifications: setting.notifications,
  };
}

router.get(
  '/',
  asyncRoute(async (req, res) => {
    const setting = await Setting.findOneAndUpdate(
      { userId: req.userId },
      { $setOnInsert: { notifications: true, currency: 'INR', appearance: 'Light' } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    return res.json({ settings: publicSettings(setting) });
  }),
);

router.patch(
  '/',
  validate(z.object({
    body: z.object({
      notifications: z.boolean().optional(),
      currency: z.enum(['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD', 'CAD', 'AUD', 'JPY']).optional(),
      appearance: z.enum(['Light', 'Dark']).optional(),
    }).refine((body) => Object.keys(body).length > 0, 'Provide at least one setting to update.'),
    query: z.object({}),
    params: z.object({}),
  })),
  asyncRoute(async (req, res) => {
    const setting = await Setting.findOneAndUpdate(
      { userId: req.userId },
      { $set: req.validated.body },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );
    return res.json({ settings: publicSettings(setting) });
  }),
);

module.exports = router;
